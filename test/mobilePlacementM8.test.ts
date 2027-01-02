import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
    type MobilePlacementInput,
    createMobilePlacementStore,
} from "../src/mobile/placementState";
import { INDICATIVE_BOOM_PIVOT_OFFSET_M } from "../src/mobile/minDistance";
import { GMK5250L_1_CHART_CONFIGURATION } from "../src/mobile/capacity";
import { adaptSiteSceneToMobileObstacles } from "../src/mobile/siteObstacleAdapter";
import { PLANNING_DISCLAIMER, createSceneStore } from "../src/scene";
import { importSiteFromDxf } from "../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);

function shiftDxfX(dxfText: string, offsetXM: number): string {
    const lines = dxfText.split(/\r?\n/);
    const xCodes = new Set(["10", "11"]);
    for (let i = 0; i < lines.length - 1; i++) {
        const code = lines[i]?.trim();
        const raw = lines[i + 1]?.trim();
        if (!code || !raw || !xCodes.has(code)) continue;
        const val = Number.parseFloat(raw);
        if (!Number.isNaN(val)) {
            lines[i + 1] = (val + offsetXM).toFixed(4);
        }
    }
    return lines.join("\n");
}

function makeDefaultInput(overrides: Partial<MobilePlacementInput> = {}): MobilePlacementInput {
    return {
        craneCenterM: { x: 45, y: 60 },
        headingRad: 0,
        lengthSpreadM: 6,
        widthSpreadM: 6,
        eccentricityXM: 0,
        eccentricityYM: 0,
        totalWeightT: 40,
        padAreaM2: 2,
        allowableBearingTM2: 25,
        boomLengthM: 20,
        boomElevationDeg: 60,
        slewDeg: 0,
        boomRadiusM: 0.5,
        boomPivotHeightM: 2.5,
        buildingClearanceM: 2.0,
        powerLineClearanceM: 6.0,
        ...overrides,
    };
}

describe("M8: Mobile placement shared state wiring and obstacle adaptation", () => {
    test("hand check: symmetric 40 t M3 reactions = 10 t/pad and M5 boom collision on Tower A vs +100 m shifted Site B", () => {
        // HAND CHECK:
        // 1. Outriggers (M3): totalWeight = 40 t, ex = 0, ey = 0 -> each pad FL/FR/RL/RR = 40 / 4 = 10.0 t.
        // 2. Boom geometry (M5):
        //    craneCenter = (10, 31), slewDeg = 0 (East), pivotOffset = 0.8 m (sources doc),
        //    boomLength = 15 m, elevation = 0 deg (horizontal), boomRadius = 0.5 m.
        //    Boom axis runs x from 10.8 m to 25.8 m at y = 31 m, z = 2.5 m (flat-end cylinder per src/geometry/distance.ts).
        //    On Site A: Tower A spans x in [25, 65], y in [20, 42], z in [0, 75] -> boom enters Tower A -> collides = true -> FAIL.
        //    On Site B (+100 m X DXF shift): Tower A moves to [125, 165], y in [20, 42] -> flat end at x = 25.8 gives gap = 125 - 25.8 = 99.2 m -> PASS.
        const sceneA = importSiteFromDxf(sampleDxf, { name: "Site A" });
        const sceneB = importSiteFromDxf(shiftDxfX(sampleDxf, 100), { name: "Site B" });

        const sceneStore = createSceneStore(sceneA);
        const mobileStore = createMobilePlacementStore(
            sceneStore,
            makeDefaultInput({
                craneCenterM: { x: 10, y: 31 },
                slewDeg: 0,
                boomLengthM: 15,
                boomElevationDeg: 0,
            }),
        );

        const notifications: string[] = [];
        mobileStore.subscribe((snap) => {
            notifications.push(`${snap.siteName}:${snap.buildingClearances.find((b) => b.id === "tower_a")?.status}`);
        });

        const stateA = mobileStore.getState();
        expect(stateA.disclaimer).toBe(PLANNING_DISCLAIMER);
        expect(stateA.padReactions.reactions).toEqual({ FL: 10, FR: 10, RL: 10, RR: 10 });
        expect(stateA.boomReachFromPivotM).toBeCloseTo(INDICATIVE_BOOM_PIVOT_OFFSET_M + 15, 6);

        const towerAA = stateA.buildingClearances.find((b) => b.id === "tower_a");
        expect(towerAA?.collides).toBe(true);
        expect(towerAA?.status).toBe("FAIL");
        expect(stateA.overallStatus).toBe("FAIL");

        // Switch active scene in SceneStore -> MobilePlacementStore recomputes immediately (no stale state)
        sceneStore.setScene(sceneB);
        const stateB = mobileStore.getState();
        const towerAB = stateB.buildingClearances.find((b) => b.id === "tower_a");
        expect(towerAB?.collides).toBe(false);
        expect(towerAB?.distanceM).toBeCloseTo(99.2, 2);
        expect(towerAB?.status).toBe("PASS");
        expect(notifications.at(-1)).toBe("Site B:PASS");

        mobileStore.dispose();
    });

    test("moving crane onto road or no-go well immediately flags outrigger hazard FAIL", () => {
        const scene = importSiteFromDxf(sampleDxf);
        const sceneStore = createSceneStore(scene);
        const store = createMobilePlacementStore(sceneStore, makeDefaultInput({ craneCenterM: { x: 45, y: 60 } }));

        expect(store.getState().outriggerHazardStatus).toBe("PASS");

        // Move crane center to (7, 64) directly over the Heritage Well (center (7, 64), radius 4 m)
        const overWell = store.updateInput({ craneCenterM: { x: 7, y: 64 } });
        expect(overWell.outriggerHazardStatus).toBe("FAIL");
        expect(overWell.outriggerHazardNotes.some((n) => n.toLowerCase().includes("well"))).toBe(true);

        // Move crane onto south public road (y in [-20, -2])
        const overRoad = store.updateInput({ craneCenterM: { x: 45, y: -10 } });
        expect(overRoad.outriggerHazardStatus).toBe("FAIL");
        expect(overRoad.outriggerHazardNotes.some((n) => n.toLowerCase().includes("road"))).toBe(true);
    });

    test("keeps null-height buildings as NOT_CHECKED (never invents 10 m) and supports pluggable M1/M4 evaluators", () => {
        const dxfMissingHeight = sampleDxf.replace("TOWER A  G+24  75.0 m", "TOWER A  G+24");
        const scene = importSiteFromDxf(dxfMissingHeight);

        const obstacles = adaptSiteSceneToMobileObstacles(scene);
        expect(obstacles?.buildings.find((b) => b.id === "tower_a")?.boundingBoxM).toBeNull();

        const sceneStore = createSceneStore(scene);
        const store = createMobilePlacementStore(
            sceneStore,
            makeDefaultInput({ craneCenterM: { x: 25, y: 60 }, boomLengthM: 12, boomElevationDeg: 70, slewDeg: 180 }),
            {
                assessGroundBearing: () => ({ status: "PASS", detail: "Bearing OK" }),
                assessLiftCapacity: (_inp, reach) => ({
                    status: reach <= 30 ? "PASS" : "FAIL",
                    detail: `Reach ${reach.toFixed(1)} m`,
                }),
            },
        );

        const state = store.getState();
        const towerACheck = state.buildingClearances.find((b) => b.id === "tower_a");
        expect(towerACheck?.heightM).toBeNull();
        expect(towerACheck?.status).toBe("NOT_CHECKED");
        expect(state.groundBearing.status).toBe("PASS");
        expect(state.liftCapacity.status).toBe("PASS");
        // Cannot pass overall when a check is NOT_CHECKED
        expect(state.overallStatus).toBe("NOT_CHECKED");
    });

    test("disposed MobilePlacementStore stops reacting and rejects further updates", () => {
        const sceneStore = createSceneStore(importSiteFromDxf(sampleDxf));
        const store = createMobilePlacementStore(sceneStore, makeDefaultInput());

        let count = 0;
        store.subscribe(() => {
            count++;
        });
        store.dispose();

        sceneStore.setScene(null);
        expect(count).toBe(0);
        expect(() => store.updateInput({ totalWeightT: 50 })).toThrow(/disposed/i);
    });

    test("validates input before mutating state, freezes snapshots, flags road straddle, and wires M1/M4", () => {
        const sceneA = importSiteFromDxf(sampleDxf, { name: "Site A" });
        const sceneB = importSiteFromDxf(sampleDxf, { name: "Site B" });
        const sceneStore = createSceneStore(sceneA);

        const degFor15m = (Math.acos((15 - INDICATIVE_BOOM_PIVOT_OFFSET_M) / 23.6) * 180) / Math.PI;
        const store = createMobilePlacementStore(
            sceneStore,
            makeDefaultInput({
                craneCenterM: { x: 25, y: 60 },
                boomLengthM: 23.6,
                boomElevationDeg: degFor15m,
                loadT: 40,
                craneConfiguration: GMK5250L_1_CHART_CONFIGURATION,
                allowableBearingTM2: 25,
                padAreaM2: 2,
            }),
        );

        // Frozen immutable snapshot
        const snap = store.getState();
        expect(Object.isFrozen(snap)).toBe(true);
        // M4 wired automatically: 40 t / 4 pads = 10 t -> / 2 m^2 = 5 t/m^2 <= 25 t/m^2 => PASS
        expect(snap.groundBearing.status).toBe("PASS");

        // M1 exact GMK5250L-1 lookup: 23.6 m boom, reach = 15.0 m => 45.0 t (SOURCES.md p.17)
        const m1Snap = store.getState();
        expect(m1Snap.boomReachFromPivotM).toBeCloseTo(15.0, 5);
        expect(m1Snap.liftCapacity.status).toBe("PASS");
        const m1Fail = store.updateInput({ loadT: 46 });
        expect(m1Fail.liftCapacity.status).toBe("FAIL");

        // Invalid updateInput must throw BEFORE corrupting currentInput so later scene updates keep working
        expect(() => store.updateInput({ boomLengthM: -1 })).toThrow(RangeError);
        expect(() => store.updateInput({ pivotOffsetM: -50 })).toThrow(RangeError);
        expect(() => sceneStore.setScene(sceneB)).not.toThrow();
        expect(store.getState().siteName).toBe("Site B");
        expect(store.getState().input.boomLengthM).toBe(23.6);

        // Road corridor straddle test: y in [-20, -2], pads at y=-21 and y=-1 with spread 24?
        // Better: spread 6 m at y = -2.5 puts FL/FR inside road [-20, -2], whereas spread 40 m centered at y = -11 puts pads at -31 & +9 while footprint spans road!
        const straddleRoad = store.updateInput({
            craneCenterM: { x: 45, y: -11 },
            widthSpreadM: 40,
            lengthSpreadM: 40,
        });
        expect(straddleRoad.outriggerHazardStatus).toBe("FAIL");
        expect(straddleRoad.outriggerHazardNotes.some((n) => n.toLowerCase().includes("road"))).toBe(true);
    });

    test("requires a supplied M1 chart configuration before checking suspended load capacity", () => {
        const sceneStore = createSceneStore(importSiteFromDxf(sampleDxf));
        const degFor15m = (Math.acos((15 - INDICATIVE_BOOM_PIVOT_OFFSET_M) / 23.6) * 180) / Math.PI;
        const input = makeDefaultInput({ loadT: 40, boomLengthM: 23.6, boomElevationDeg: degFor15m });
        const unconfirmed = createMobilePlacementStore(sceneStore, input);
        expect(unconfirmed.getState().liftCapacity).toEqual({
            status: "NOT_CHECKED",
            detail: "Crane configuration not confirmed against the M1 chart.",
        });
        unconfirmed.dispose();

        const mismatched = createMobilePlacementStore(sceneStore, {
            ...input,
            craneConfiguration: { ...GMK5250L_1_CHART_CONFIGURATION, counterweightT: 60 },
        });
        expect(mismatched.getState().liftCapacity.status).toBe("NOT_CHECKED");
        mismatched.dispose();

        const matching = createMobilePlacementStore(sceneStore, {
            ...input,
            craneConfiguration: GMK5250L_1_CHART_CONFIGURATION,
        });
        expect(matching.getState().liftCapacity.status).toBe("PASS");
        expect(matching.updateInput({ loadT: 46 }).liftCapacity.status).toBe("FAIL");
        matching.dispose();
    });
});
