import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { drawTowerPlan } from "../../src/report/towerPlanSvg";
import { importSiteFromDxf } from "../../src/site/dxfImporter";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import {
    buildTieInLevels,
    evaluateTowerPlan,
    MAX_TIE_IN_LEVELS,
    MIN_TIE_IN_SPACING_M,
    resolveHeightUnderHookM,
} from "../../src/planning/towerPlan";
import type { CraneCatalogueEntry } from "../../src/tower/types";

const scene = importSiteFromDxf(readFileSync(path.resolve(import.meta.dirname, "../../data/sample-site/sample-site.dxf"), "utf-8"));
const catalogueResult = loadTowerCatalogue();
if (!catalogueResult.ok) throw new Error("Tower catalogue is invalid.");
const cranes = catalogueResult.catalogue.cranes;
const foundCrane = cranes.find((entry) => entry.id === "potain-mct-88");
const mct85 = cranes.find((entry) => entry.id === "potain-mct-85-f5");
const jaso = cranes.find((entry) => entry.craneType === "luffing-jib");
if (!foundCrane || !mct85 || !jaso) throw new Error("Required sample cranes are missing.");
const crane: CraneCatalogueEntry = foundCrane;

function sceneWithUnknownBuilding() {
    return {
        ...scene,
        buildings: {
            ...scene.buildings,
            mystery: {
                id: "mystery",
                label: "UNKNOWN TOWER",
                layer: "BUILDING_PROPOSED",
                kind: "proposed" as const,
                polygonM: [{ x: 44, y: 50 }, { x: 46, y: 50 }, { x: 46, y: 52 }, { x: 44, y: 52 }],
                heightM: null,
                heightSource: "unknown" as const,
                provenance: "UNKNOWN" as const,
                citation: "test",
            },
        },
    };
}

function plan(overrides: Partial<Parameters<typeof evaluateTowerPlan>[0]> = {}) {
    return evaluateTowerPlan({
        scene,
        crane,
        jibM: 30,
        positionM: { x: 45, y: 51 },
        loadT: 2.5,
        radiusM: 30,
        windKmh: null,
        powerLineClearanceM: 6,
        heightClearanceM: 5,
        tieInSpacingM: null,
        ...overrides,
    });
}

function check(result: ReturnType<typeof plan>, id: string) {
    const found = result.checks.find((item) => item.id === id);
    if (!found) throw new Error(`Missing plan check ${id}.`);
    return found;
}

describe("tower planning composition", () => {
    test("asks for permission, never fails, over a neighbour that allows it", () => {
        const neighbour = scene.buildings.nb_east;
        if (neighbour?.oversailRule !== "oversail_by_permission") throw new Error("nb_east must allow oversail by permission.");
        // HAND CHECK: mast 20 m west of the footprint, level with its middle, so a 30 m jib is 10 m over.
        const xs = neighbour.polygonM.map((point) => point.x);
        const ys = neighbour.polygonM.map((point) => point.y);
        const result = plan({ positionM: { x: Math.min(...xs) - 20, y: (Math.min(...ys) + Math.max(...ys)) / 2 } });
        expect(check(result, "oversail:nb_east").status).toBe("REVIEW");
        expect(check(result, "oversail:nb_east").message).toContain("by 10.00 m; permission needed.");
    });

    test("checks the jib against the plot boundary", () => {
        const plot = { ...scene, boundary: { ...scene.boundary, closedPolygonM: [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 72 }, { x: 0, y: 72 }] } };
        // HAND CHECK: (40,36) is 36 m from the north and south edges, so a 30 m jib has 6 m to spare.
        const inside = check(plan({ scene: plot, positionM: { x: 40, y: 36 } }), "oversail:boundary");
        expect(inside.status).toBe("PASS");
        expect(inside.actualM).toBeCloseTo(6);
        expect(check(plan({ scene: plot, positionM: { x: 40, y: 30 } }), "oversail:boundary").status).toBe("PASS");
        const outside = check(plan({ scene: plot, positionM: { x: -5, y: 36 } }), "oversail:boundary");
        expect(outside.status).toBe("REVIEW");
        expect(outside.actualM).toBeUndefined();
    });

    test("evaluates the pick and sample oversail, power line and height hand cases", () => {
        // HAND CHECK: (45,51) to school nb_north edge y=78 is 27 m; radius 30 m overlaps 3 m.
        // Residential nb_east's nearest polygon point is ~51.788 m away, leaving ~21.788 m.
        // Power line x=-9 is 54 m away, leaving 24 m after the 30 m slew radius.
        // HAND CHECK (T9): Tower A top is 75 m (sample building height, not podium + tower). Required hook height = 75 m + 5 m INDICATIVE clearance = 80 m.
        // MCT 88 selected config: heightUnderHookM = 43.1 m (sourced, MCT 88 P12D table), freestandingHeightM not stated (do not infer). 43.1 < 80 => hook height FAIL.
        const result = plan();
        expect(result.pick.status).toBe("PASS");
        expect(check(result, "oversail:nb_north").status).toBe("FAIL");
        expect(check(result, "oversail:nb_north").actualM).toBeCloseTo(3);
        expect(check(result, "oversail:nb_north").message).toBe("Jib oversails NEIGHBOUR - SCHOOL  12.0 m  (NO OVERSAIL) by 3.00 m; no oversail permitted.");
        // HAND CHECK: the nearest plot edge to (45,51) is north, 72 - 51 = 21 m, so a 30 m jib is 9 m over.
        expect(check(result, "oversail:boundary").status).toBe("REVIEW");
        expect(check(result, "oversail:boundary").message).toContain("by 9.00 m");
        expect(check(result, "oversail:nb_east").status).toBe("PASS");
        expect(check(result, "oversail:nb_east").actualM).toBeCloseTo(21.788, 2);
        expect(check(result, "power-line:0").actualM).toBeCloseTo(24);
        expect(check(result, "power-line:0").status).toBe("PASS");
        expect(check(result, "power-line:0").message).toContain("INDICATIVE");
        const height = check(result, "height-clearance");
        expect(height.status).toBe("FAIL");
        expect(height.requiredM).toBeCloseTo(80);
        expect(height.actualM).toBeCloseTo(43.1);
        expect(height.provenance).toContain("INDICATIVE");
        expect(height.message).toContain("TOWER A");
        expect(height.message).toContain("75");
        expect(height.message).toContain("43.1");
        expect(height.message).not.toContain("84 m"); // must not add 9 m podium to 75 m Tower A height
    });

    test("reports 4 t at 30 m as a pick failure", () => {
        // HAND CHECK: MCT 88, 30 m jib, 30 m radius: 2.50 t (datasheet p. 4). 4 / 2.50 = 160%.
        const { pick } = plan({ loadT: 4 });
        expect(pick.status).toBe("FAIL");
        expect(pick.adjustedCapacityT).toBeCloseTo(2.5);
        expect(pick.utilisationPct).toBeCloseTo(160);
    });

    test("uses null user clearance as not checked and applies the supplied value", () => {
        expect(check(plan({ powerLineClearanceM: null }), "power-line:0").status).toBe("NOT_CHECKED");
        expect(check(plan({ powerLineClearanceM: 25 }), "power-line:0").status).toBe("FAIL");
    });

    test("treats exact touch as reaching and a just-outside circle as clear", () => {
        // HAND CHECK: the north school edge lies y=78; mast y=48 makes the 30 m circle touch it.
        // Moving the mast 0.01 m south puts the edge 30.01 m away, outside the circle.
        expect(check(plan({ positionM: { x: 45, y: 48 } }), "oversail:nb_north").status).toBe("FAIL");
        expect(check(plan({ positionM: { x: 45, y: 47.99 } }), "oversail:nb_north").status).toBe("PASS");
    });

    test("marks luffing crane slew checks not checked and pick unsupported", () => {
        const result = plan({ crane: jaso as CraneCatalogueEntry });
        expect(result.pick.status).toBe("UNSUPPORTED");
        expect(check(result, "oversail:nb_north").status).toBe("NOT_CHECKED");
        expect(check(result, "power-line:0").status).toBe("NOT_CHECKED");
    });

    test("reviews a mast outside the plot and never passes an unpublished jib", () => {
        expect(check(plan({ positionM: { x: -20, y: -20 } }), "mast-in-plot").status).toBe("REVIEW");
        const invalidJib = plan({ jibM: 31 });
        expect(check(invalidJib, "oversail:nb_north").status).toBe("NOT_CHECKED");
        expect(check(invalidJib, "power-line:0").status).toBe("NOT_CHECKED");
    });

    test("rejects non-finite mast coordinates and invalid user clearance", () => {
        expect(() => plan({ positionM: { x: Number.NaN, y: 1 } })).toThrow(RangeError);
        expect(() => plan({ powerLineClearanceM: 0 })).toThrow(RangeError);
        expect(() => plan({ heightClearanceM: 0 })).toThrow(RangeError);
        expect(() => plan({ tieInSpacingM: { valueM: 0, provenance: "INDICATIVE" } })).toThrow(RangeError);
        expect(() => plan({ tieInSpacingM: { valueM: 0.05, provenance: "INDICATIVE" } })).toThrow(RangeError);
    });

    test("treats a rounded touch of the road or a no-go zone as reaching it", () => {
        // HAND CHECK: road edge y=-2, so a mast at y=28 touches it with a 30 m jib.
        expect(check(plan({ positionM: { x: 45, y: 28 + 1e-12 } }), "road").status).toBe("REVIEW");
        const clear = check(plan({ positionM: { x: 45, y: 28.01 } }), "road");
        expect(clear.status).toBe("PASS");
        expect(clear.actualM).toBeCloseTo(0.01);
        expect(check(plan({ positionM: { x: 45, y: 20 } }), "road").actualM).toBe(0);
        // Well centre (7,64), radius 4: touch at 34 m, so the mast is at x=41.
        expect(check(plan({ positionM: { x: 41 + 1e-12, y: 64 } }), "no-go:well").status).toBe("REVIEW");
        expect(check(plan({ positionM: { x: 41.01, y: 64 } }), "no-go:well").status).toBe("PASS");
    });

    test("T9 height check passes when freestanding height meets required hook height", () => {
        // HAND CHECK: governing building 75 m + 5 m INDICATIVE clearance = 80 m required.
        // Mock crane: hook height 90 m, freestanding 85 m (both INDICATIVE test values). 85 >= 80 => PASS, no tie-in.
        const tallCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 85, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: tallCrane }), "height-clearance");
        expect(height.status).toBe("PASS");
        expect(height.requiredM).toBeCloseTo(80);
        expect(height.actualM).toBeCloseTo(90);
        expect(height.message).toContain("tie-in not required");
    });

    test("T9 reports tie-in required and lists tie-in levels when spacing is supported", () => {
        const tieInCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 50, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: tieInCrane, tieInSpacingM: { valueM: 20, provenance: "INDICATIVE test spacing rule" } }), "height-clearance");
        expect(height.status).toBe("REVIEW");
        expect(height.requiredM).toBeCloseTo(80);
        expect(height.message).toContain("tie-in required");
        expect(height.message).toContain("INDICATIVE test spacing rule");
        expect(height.message).toContain("strictly above the freestanding height and strictly below the required hook height");
        expect(height.tieInLevelsM).toEqual([60]);
    });

    test("T9 reports tie-in required but no fabricated levels when spacing is missing", () => {
        const tieInCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 50, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: tieInCrane, tieInSpacingM: null }), "height-clearance");
        expect(height.status).toBe("REVIEW");
        expect(height.message).toContain("tie-in required");
        expect(height.message).toContain("not calculated");
        expect(height.tieInLevelsM).toBeUndefined();
    });

    test("T9 missing-clearance behavior: definite FAIL when hook below building, else NOT_CHECKED", () => {
        // HAND CHECK (reviewer case): MCT 88 hook 43.1 m, Tower A 75 m, clearance omitted => definite FAIL.
        const missingClearance = check(plan({ heightClearanceM: null }), "height-clearance");
        expect(missingClearance.status).toBe("FAIL");
        expect(missingClearance.actualM).toBeCloseTo(43.1);
        expect(missingClearance.requiredM).toBeCloseTo(75);
        expect(missingClearance.message).toContain("TOWER A");
        expect(missingClearance.message).toContain("below");
        expect(missingClearance.message).toContain("clearance is not needed to determine this failure");

        // HAND CHECK: hook above building but clearance missing => cannot confirm pass.
        const tallCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 100, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const aboveButNoClearance = check(plan({ crane: tallCrane, heightClearanceM: null }), "height-clearance");
        expect(aboveButNoClearance.status).toBe("NOT_CHECKED");
        expect(aboveButNoClearance.message).toContain("clearance is not provided");
        expect(aboveButNoClearance.message).not.toContain("PASS");

        // HAND CHECK: mast placed far away so no building is within 30 m slew circle.
        expect(check(plan({ positionM: { x: 200, y: 200 } }), "height-clearance").status).toBe("NOT_CHECKED");

        // HAND CHECK: hook height not stated => cannot confirm pass/fail.
        const noHook = { ...crane, heightUnderHookM: { kind: "notStated", reason: "missing" } } as unknown as CraneCatalogueEntry;
        expect(check(plan({ crane: noHook }), "height-clearance").status).toBe("NOT_CHECKED");

        // HAND CHECK: hook height meets 80 m but freestanding not stated => cannot confirm tie-in.
        const noFree = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { kind: "notStated", reason: "missing" },
        } as unknown as CraneCatalogueEntry;
        const unknownFreestanding = check(plan({ crane: noFree }), "height-clearance");
        expect(unknownFreestanding.status).toBe("REVIEW");
        expect(unknownFreestanding.message).toContain("Freestanding height: not stated");
    });

    test("buildTieInLevels uses a strict range and enforces software safety limits", () => {
        expect(buildTieInLevels(80, 20, 0)).toEqual([20, 40, 60]);
        expect(buildTieInLevels(80, 20, 50)).toEqual([60]);
        expect(buildTieInLevels(80, 20, 80)).toEqual([]);
        expect(() => buildTieInLevels(80, 0, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, -1, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, Number.MIN_VALUE, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, 1e-8, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, 1e-5, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, MIN_TIE_IN_SPACING_M, 0)).toThrow(new RegExp(String(MAX_TIE_IN_LEVELS)));
    });

    test("buildTieInLevels accepts exactly MAX_TIE_IN_LEVELS levels", () => {
        // HAND CHECK: spacing 1 m, freestanding 0 m, required 101 m => levels 1..100 (100 levels), all strictly inside (0, 101).
        const levels = buildTieInLevels(101, 1, 0);
        expect(levels).toHaveLength(MAX_TIE_IN_LEVELS);
        expect(levels[0]).toBe(1);
        expect(levels[levels.length - 1]).toBe(100);
    });

    test("buildTieInLevels rejects spacing that would generate 101 levels", () => {
        // HAND CHECK: spacing 1 m, freestanding 0 m, required 102 m => levels 1..101 would be 101 levels.
        expect(() => buildTieInLevels(102, 1, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(102, 1, 0)).toThrow(new RegExp(`${MAX_TIE_IN_LEVELS}`));
    });

    test("buildTieInLevels rejects spacing of 0.000001 as below safety minimum", () => {
        expect(() => buildTieInLevels(80, 0.000001, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(80, 0.000001, 0)).toThrow(new RegExp(`${MIN_TIE_IN_SPACING_M}`));
    });

    test("buildTieInLevels levels are strictly above freestanding and strictly below required hook height", () => {
        const freestanding = 50;
        const required = 80;
        const levels = buildTieInLevels(required, 20, freestanding);
        expect(levels.length).toBeGreaterThan(0);
        for (const level of levels) {
            expect(level).toBeGreaterThan(freestanding);
            expect(level).toBeLessThan(required);
        }
        // boundary-equality case: no level at either bound
        expect(buildTieInLevels(80, 20, 60)).toEqual([]); // would be 60,80 but both excluded
    });

    test("T9 treats exact boundary equality as sufficient (not a fail)", () => {
        // HAND CHECK: required = 75 + 5 = 80 m. Hook 80 m is exactly equal => PASS boundary (not below).
        // Freestanding 80 m also exactly meets required => no tie-in.
        const exactCrane = {
            ...crane,
            heightUnderHookM: { value: 80, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 80, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: exactCrane }), "height-clearance");
        expect(height.status).toBe("PASS");
        expect(height.requiredM).toBeCloseTo(80);
        expect(height.actualM).toBeCloseTo(80);
    });

    test("T9 keeps a definite failure when a building inside the slew circle has unknown height", () => {
        const height = check(plan({ scene: sceneWithUnknownBuilding() }), "height-clearance");
        expect(height.status).toBe("FAIL");
        expect(height.message).toContain("UNKNOWN TOWER");
        expect(height.message).toContain("cannot remove this definite failure");
    });

    test("T9 blocks pass and review, but not failure, when an unknown-height building is present", () => {
        const tallCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 85, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: tallCrane, scene: sceneWithUnknownBuilding() }), "height-clearance");
        expect(height.status).toBe("NOT_CHECKED");
        expect(height.message).toContain("UNKNOWN TOWER");
        expect(height.message).toContain("cannot pass or be reviewed");
    });

    test("T9 uses the MCT 85 F5 hook height for the installed jib range", () => {
        const shortJib = check(plan({ crane: mct85, jibM: 40, loadT: 1, radiusM: 20 }), "height-clearance");
        expect(shortJib.actualM).toBeCloseTo(41.6);
        expect(shortJib.message).toContain("41.6 m for 20-40 m jibs");
        expect(shortJib.provenance).toContain("datasheetMastReactions");

        const longJib = check(plan({ crane: mct85, jibM: 50, loadT: 1, radiusM: 20 }), "height-clearance");
        expect(longJib.actualM).toBeCloseTo(40.1);
        expect(longJib.message).toContain("40.1 m for 45-52 m jibs");
        expect(longJib.message).not.toContain("Crane height under hook: 41.6 m");
        expect(longJib.provenance).toContain("45-52 m jibs");
    });
});

    test("T9 buildTieInLevels rejects reviewer extreme input safely (no hang)", () => {
        // HAND CHECK (reviewer case): required 1.1e308, freestanding 1e308, spacing 0.1
        // firstLevel/lastLevel overflow to Infinity in naive math; function must reject, not loop.
        expect(() => buildTieInLevels(1.1e308, 0.1, 1e308)).toThrow(RangeError);
    });

    test("T9 buildTieInLevels rejects non-finite/unsafe intermediate indices and counts", () => {
        expect(() => buildTieInLevels(Number.POSITIVE_INFINITY, 10, 0)).toThrow(RangeError);
        expect(() => buildTieInLevels(100, 0.1, Number.POSITIVE_INFINITY)).toThrow(RangeError);
        // produces an unsafe/non-integer-like overflow count path
        expect(() => buildTieInLevels(Number.MAX_SAFE_INTEGER, 0.1, 0)).toThrow(RangeError);
    });

    test("T9 height clearance fails when known hook is below known building even without clearance", () => {
        // HAND CHECK (reviewer case): MCT 88 hook 43.1 m, Tower A 75 m, clearance omitted => definite FAIL.
        const missingClearance = check(plan({ heightClearanceM: null }), "height-clearance");
        expect(missingClearance.status).toBe("FAIL");
        expect(missingClearance.actualM).toBeCloseTo(43.1);
        expect(missingClearance.requiredM).toBeCloseTo(75);
        expect(missingClearance.message).toContain("TOWER A");
        expect(missingClearance.message).toContain("below");

        const explicitNull = check(plan({ heightClearanceM: null, tieInSpacingM: null }), "height-clearance");
        expect(explicitNull.status).toBe("FAIL");
    });

    test("T9 height clearance is NOT_CHECKED when hook is above building but clearance is missing", () => {
        // HAND CHECK: hook 90 m >= building 75 m, but clearance missing means required hook height unknown => NOT_CHECKED.
        const tallCrane = {
            ...crane,
            heightUnderHookM: { value: 90, provenance: { kind: "indicative", basis: "test value" } },
            freestandingHeightM: { value: 100, provenance: { kind: "indicative", basis: "test value" } },
        } as CraneCatalogueEntry;
        const height = check(plan({ crane: tallCrane, heightClearanceM: null }), "height-clearance");
        expect(height.status).toBe("NOT_CHECKED");
        expect(height.message).toContain("clearance is not provided");
        expect(height.message).not.toContain("PASS");
    });

    test("T9 unknown hook height remains NOT_CHECKED even without clearance when no definite failure is known", () => {
        const noHook = { ...crane, heightUnderHookM: { kind: "notStated", reason: "missing" } } as unknown as CraneCatalogueEntry;
        const height = check(plan({ crane: noHook, heightClearanceM: null }), "height-clearance");
        expect(height.status).toBe("NOT_CHECKED");
    });

    test("T9 MCT 85 uses catalogue jib ranges and rejects unsupported jib config", () => {
        // HAND CHECK: MCT 85 P12D table (datasheetMastReactions) gives 41.6 m for 20-40 m, 40.1 m for 45-52 m.
        // Hook 41.6 m is below Tower A 75 m => definite FAIL even when clearance is missing.
        const short = check(plan({ crane: mct85, jibM: 20, loadT: 1, radiusM: 20, heightClearanceM: null }), "height-clearance");
        expect(short.actualM).toBeCloseTo(41.6);
        expect(short.status).toBe("FAIL");
        expect(short.message).toContain("below the governing building height");

        // Hook 40.1 m is also below Tower A 75 m.
        const long = check(plan({ crane: mct85, jibM: 52, loadT: 1, radiusM: 20, heightClearanceM: null }), "height-clearance");
        expect(long.actualM).toBeCloseTo(40.1);
        expect(long.status).toBe("FAIL");

        // Same ranges, but hook above building with clearance missing => NOT_CHECKED (not PASS).
        const lowBuildings = Object.fromEntries(
            Object.entries(scene.buildings).map(([key, building]) => [
                key,
                typeof building.heightM === "number" ? { ...building, heightM: 30 } : building,
            ]),
        ) as typeof scene.buildings;
        const lowBuildingScene = { ...scene, buildings: lowBuildings };
        const shortAboveBuilding = check(plan({ crane: mct85, jibM: 20, loadT: 1, radiusM: 20, heightClearanceM: null, scene: lowBuildingScene }), "height-clearance");
        expect(shortAboveBuilding.actualM).toBeCloseTo(41.6);
        expect(shortAboveBuilding.status).toBe("NOT_CHECKED");
        expect(shortAboveBuilding.message).toContain("clearance is not provided");

        // Unsupported/unpublished jib configuration: no default hook height is fabricated.
        const unsupported = evaluateTowerPlan({
            scene,
            crane: mct85,
            jibM: 42, // not a published MCT 85 jib configuration
            positionM: { x: 45, y: 51 },
            loadT: 1,
            radiusM: 20,
            windKmh: null,
            powerLineClearanceM: 6,
            heightClearanceM: 5,
            tieInSpacingM: null,
        });
        const h = unsupported.checks.find((c) => c.id === "height-clearance");
        expect(h).toBeDefined();
        expect(h?.status).toBe("NOT_CHECKED");
        expect(h?.message).not.toContain("41.6 m for 20-40 m jibs");

        // Published jib but missing from hook-height ranges => catalogue-driven resolution returns NOT_CHECKED.
        const missingRangeCrane = {
            ...mct85,
            heightUnderHookByJibM: [{ minJibM: 20, maxJibM: 40, heightUnderHookM: mct85.heightUnderHookByJibM![0]!.heightUnderHookM }],
        } as CraneCatalogueEntry;
        const missingRange = check(plan({ crane: missingRangeCrane, jibM: 50, loadT: 1, radiusM: 20, heightClearanceM: 5 }), "height-clearance");
        expect(missingRange.status).toBe("NOT_CHECKED");
        expect(missingRange.message).toContain("not stated for a 50 m jib");
    });

const ISSUE33_MODEL_IDS_FOR_PLAN = ["potain-mc-85a", "potain-mci85-a-b"] as const;

function issueCraneForPlan(id: string): CraneCatalogueEntry {
    const found = cranes.find((entry) => entry.id === id);
    if (!found) throw new Error(`Missing crane ${id}.`);
    return found;
}

function pickFailure(result: ReturnType<typeof plan>) {
    if (!("issue" in result.pick)) {
        throw new Error("Expected a pick failure result.");
    }
    return result.pick;
}

describe("Issue #33 tower-plan effective jib and reeving", () => {
    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s uses the resolved 30 m jib for pick and height context and 33 m for slew checks when 33 m is requested",
        (id) => {
            const result = plan({
                crane: issueCraneForPlan(id),
                jibM: 33,
                radiusM: 30,
                loadT: 2.4,
            });

            expect(result.requestedJibM).toBe(33);
            expect(result.effectiveJibM).toBe(30);
            expect(result.reeving).toBe("4-fall");
            expect(result.pick.status).toBe("PASS");
            if ("message" in result.pick) throw new Error(result.pick.message);
            expect(result.pick.jibM).toBe(30);
            expect(result.pick.requestedJibM).toBe(33);
            expect(result.pick.effectiveJibM).toBe(30);
            expect(result.pick.reeving).toBe("4-fall");
            expect(result.pick.capacityT).toBe(2.4);
            expect(result.pick.chartRadiusM).toBe(30);
            expect(result.pick.method).toBe("EXACT");
            expect(result.pick.sourceId).toBe("loadChartIssueComment");
            expect(result.pick.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });

            // HAND CHECK: max(requested 33 m, effective 30 m) = 33 m slew geometry
            // oversails the 72 m plot boundary by 12 m, leaves 21 m to the power line
            // at x=-9 from mast x=45 (54 - 33), and overlaps nb_north (27 m away) by 6 m.
            expect(check(result, "oversail:boundary").message).toContain(
                "by 12.00 m",
            );
            expect(check(result, "oversail:boundary").message).not.toContain(
                "9.00 m",
            );
            expect(check(result, "power-line:0").actualM).toBeCloseTo(21);
            expect(check(result, "oversail:nb_north").actualM).toBeCloseTo(6);

            const height = check(result, "height-clearance");
            expect(height.status).toBe("NOT_CHECKED");
            expect(height.message).toContain("Crane height under hook: not stated");
            expect(height.provenance).not.toContain(
                "not evaluated: no effective published jib",
            );
        },
    );

    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s uses requested 34.9 m for slew checks while capacity remains on the 30 m row",
        (id) => {
            const result = plan({
                crane: issueCraneForPlan(id),
                jibM: 34.9,
                radiusM: 30,
                loadT: 2.4,
            });

            expect(result.requestedJibM).toBe(34.9);
            expect(result.effectiveJibM).toBe(30);
            expect(result.pick.status).toBe("PASS");
            if ("message" in result.pick) throw new Error(result.pick.message);
            expect(result.pick.jibM).toBe(30);
            expect(result.pick.requestedJibM).toBe(34.9);
            expect(result.pick.effectiveJibM).toBe(30);
            expect(result.pick.capacityT).toBe(2.4);
            expect(result.pick.chartRadiusM).toBe(30);

            // HAND CHECK: max(34.9, effective 30) = 34.9 m slew radius; the 72 m plot
            // edge is 21 m away (13.9 m over), the power line at x=-9 is 54 m away
            // (19.1 m clear), and nb_north is 27 m away (7.9 m overlap).
            expect(check(result, "oversail:boundary").message).toContain(
                "by 13.90 m",
            );
            expect(check(result, "power-line:0").actualM).toBeCloseTo(19.1);
            expect(check(result, "oversail:nb_north").actualM).toBeCloseTo(7.9);
        },
    );

    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s passes reeving through the plan and applies wind after 2-fall derivation once",
        (id) => {
            const result = plan({
                crane: issueCraneForPlan(id),
                jibM: 33,
                radiusM: 20,
                loadT: 2.0,
                windKmh: 20,
                reeving: "2-fall",
            });

            expect(result.requestedJibM).toBe(33);
            expect(result.effectiveJibM).toBe(30);
            expect(result.reeving).toBe("2-fall");
            expect(result.pick.status).toBe("PASS");
            if ("message" in result.pick) throw new Error(result.pick.message);
            expect(result.pick.requestedJibM).toBe(33);
            expect(result.pick.effectiveJibM).toBe(30);
            expect(result.pick.reeving).toBe("2-fall");
            expect(result.pick.capacityT).toBe(2.5);
            expect(result.pick.windFactor).toBe(0.8);
            expect(result.pick.adjustedCapacityT).toBeCloseTo(2.0, 12);
            expect(result.pick.sourceId).toBe("loadChartIssueComment");
            expect(result.pick.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });
            expect(result.pick.windAssumption.kind).toBe("SIMULATED");
            expect(result.pick.windAssumption.provenance).toBe("INDICATIVE");
        },
    );

    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s reports clear out-of-range jib failures and does not drive slew geometry",
        (id) => {
            const model = issueCraneForPlan(id);
            const below = plan({
                crane: model,
                jibM: 19,
                radiusM: 20,
                loadT: 1,
            });
            expect(below.requestedJibM).toBe(19);
            expect(below.effectiveJibM).toBeNull();
            expect(below.reeving).toBe("4-fall");
            const belowPick = pickFailure(below);
            expect(belowPick.status).toBe("OUT_OF_RANGE");
            expect(belowPick.issue).toBe("jib-outside-published-range");
            expect(belowPick.requestedJibM).toBe(19);
            expect(belowPick.effectiveJibM).toBeNull();
            expect(belowPick.reeving).toBe("4-fall");
            expect(belowPick.message).toContain(
                "below the minimum published jib length 20 m",
            );
            for (const checkId of [
                "oversail:boundary",
                "oversail:nb_north",
                "power-line:0",
                "road",
                "no-go:well",
                "height-clearance",
            ]) {
                const item = check(below, checkId);
                expect(item.status).toBe("NOT_CHECKED");
                expect(item.message).toContain(
                    "below the minimum published jib length 20 m",
                );
            }

            const above = plan({
                crane: model,
                jibM: 51,
                radiusM: 20,
                loadT: 1,
            });
            expect(above.requestedJibM).toBe(51);
            expect(above.effectiveJibM).toBeNull();
            expect(above.reeving).toBe("4-fall");
            const abovePick = pickFailure(above);
            expect(abovePick.status).toBe("OUT_OF_RANGE");
            expect(abovePick.issue).toBe("jib-outside-published-range");
            expect(abovePick.requestedJibM).toBe(51);
            expect(abovePick.effectiveJibM).toBeNull();
            expect(abovePick.message).toContain(
                "above the maximum published jib length 50 m",
            );
            expect(abovePick.message).toContain("not clamped");
            for (const checkId of [
                "oversail:boundary",
                "oversail:nb_north",
                "power-line:0",
                "road",
                "no-go:well",
                "height-clearance",
            ]) {
                const item = check(above, checkId);
                expect(item.status).toBe("NOT_CHECKED");
                expect(item.message).toContain(
                    "above the maximum published jib length 50 m",
                );
            }
        },
    );

    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s resolves the effective jib for height-under-hook ranges",
        (id) => {
            const model = issueCraneForPlan(id);
            const provenance = {
                kind: "source" as const,
                sourceId: "loadChartIssueComment",
            };
            const withHeight: CraneCatalogueEntry = {
                ...model,
                heightUnderHookByJibM: [
                    {
                        minJibM: 20,
                        maxJibM: 30,
                        heightUnderHookM: { value: 40, provenance },
                    },
                    {
                        minJibM: 35,
                        maxJibM: 40,
                        heightUnderHookM: { value: 35, provenance },
                    },
                ],
            };

            const rounded = check(
                plan({ crane: withHeight, jibM: 33, radiusM: 20, loadT: 1 }),
                "height-clearance",
            );
            expect(rounded.actualM).toBe(40);
            expect(rounded.message).toContain("40 m for 20-30 m jibs");
            expect(rounded.message).not.toContain("35 m for 35-40 m jibs");

            const exact = check(
                plan({ crane: withHeight, jibM: 35, radiusM: 20, loadT: 1 }),
                "height-clearance",
            );
            expect(exact.actualM).toBe(35);
            expect(exact.message).toContain("35 m for 35-40 m jibs");

            for (const unresolvedJibM of [19, 51]) {
                const unresolved = resolveHeightUnderHookM(
                    withHeight,
                    unresolvedJibM,
                );
                expect(unresolved.valueM).toBeNull();
                expect(unresolved.provenance).toContain(
                    `not evaluated: no published jib resolved for the requested ${unresolvedJibM} m jib`,
                );
                expect(unresolved.detail).toContain(
                    unresolvedJibM < 20
                        ? "below the minimum published jib length 20 m"
                        : "above the maximum published jib length 50 m",
                );
            }

            const resolvedRounded = resolveHeightUnderHookM(withHeight, 33);
            expect(resolvedRounded.valueM).toBe(40);
            expect(resolvedRounded.provenance).toContain("20-30 m jibs");
        },
    );

    test.each(ISSUE33_MODEL_IDS_FOR_PLAN)(
        "%s draws the requested jib for slew geometry and omits the crane for unresolved jibs",
        (id) => {
            const base = {
                scene,
                crane: issueCraneForPlan(id),
                positionM: { x: 45, y: 51 },
                loadT: 1,
                radiusM: 20,
                windKmh: null,
                powerLineClearanceM: 6,
                heightClearanceM: 5,
                tieInSpacingM: null,
            };

            const requested33 = drawTowerPlan({ ...base, jibM: 33 }, 45).svg;
            const effective30 = drawTowerPlan({ ...base, jibM: 30 }, 45).svg;
            const requested349 = drawTowerPlan({ ...base, jibM: 34.9 }, 45).svg;
            expect(requested33).not.toBe(effective30);
            expect(requested349).not.toBe(effective30);
            expect(requested349).not.toBe(requested33);
            for (const drawn of [requested33, effective30, requested349]) {
                expect(drawn).toContain('data-kind="slew"');
                expect(drawn).toContain('data-kind="jib"');
            }

            const exact35 = drawTowerPlan({ ...base, jibM: 35 }, 45).svg;
            expect(exact35).not.toBe(requested33);

            for (const jibM of [19, 51]) {
                const unresolved = drawTowerPlan({ ...base, jibM }, 45).svg;
                expect(unresolved).not.toContain('data-kind="slew"');
                expect(unresolved).not.toContain('data-kind="jib"');
                expect(unresolved).toContain('data-kind="mast"');
            }
        },
    );
});

describe("Issue #33 tower-plan regressions for existing models", () => {
    test("MCT 88 still rejects an unpublished 33 m jib and keeps its 30 m plan behavior", () => {
        const rounded = plan({ jibM: 33 });
        expect(rounded.requestedJibM).toBe(33);
        expect(rounded.effectiveJibM).toBeNull();
        expect(rounded.reeving).toBe("4-fall");
        const roundedPick = pickFailure(rounded);
        expect(roundedPick.status).toBe("INVALID");
        expect(roundedPick.issue).toBe("jib-outside-published-range");
        expect(roundedPick.message).toContain(
            "not an exact published load-chart configuration",
        );
        expect(check(rounded, "oversail:nb_north").status).toBe("NOT_CHECKED");

        const exact = plan();
        expect(exact.requestedJibM).toBe(30);
        expect(exact.effectiveJibM).toBe(30);
        expect(exact.pick.status).toBe("PASS");
        expect(check(exact, "oversail:nb_north").actualM).toBeCloseTo(3);
    });

    test("MCT 85 F5 still uses exact-jib validation and jib-range height under hook", () => {
        const accepted = plan({
            crane: mct85,
            jibM: 40,
            loadT: 1,
            radiusM: 20,
        });
        expect(accepted.requestedJibM).toBe(40);
        expect(accepted.effectiveJibM).toBe(40);
        expect(accepted.pick.status).toBe("PASS");
        const height = check(accepted, "height-clearance");
        expect(height.actualM).toBeCloseTo(41.6);
        expect(height.message).toContain("41.6 m for 20-40 m jibs");

        const rejected = plan({
            crane: mct85,
            jibM: 42,
            loadT: 1,
            radiusM: 20,
        });
        expect(rejected.requestedJibM).toBe(42);
        expect(rejected.effectiveJibM).toBeNull();
        expect(pickFailure(rejected).status).toBe("INVALID");
        expect(pickFailure(rejected).issue).toBe("jib-outside-published-range");
        expect(check(rejected, "height-clearance").status).toBe("NOT_CHECKED");
    });

    test.each([
        "jaso-j438pa-2r-td-213",
        "jaso-j438pa-2r-2r-213",
    ] as const)(
        "%s keeps exact-jib resolution and unsupported luffing behavior",
        (id) => {
            const model = issueCraneForPlan(id);
            const publishedJibM = model.loadChart[0]?.jibM.value;
            if (publishedJibM === undefined) {
                throw new Error(`Missing published jib for ${id}.`);
            }

            const exact = plan({ crane: model, jibM: publishedJibM });
            expect(exact.requestedJibM).toBe(publishedJibM);
            expect(exact.effectiveJibM).toBe(publishedJibM);
            expect(exact.reeving).toBe("4-fall");
            expect(pickFailure(exact).status).toBe("UNSUPPORTED");
            expect(pickFailure(exact).issue).toBe("unsupported-crane-type");
            expect(check(exact, "oversail:boundary").message).toContain(
                "not a trolley-jib",
            );

            const unpublished = plan({ crane: model, jibM: 64 });
            expect(unpublished.requestedJibM).toBe(64);
            expect(unpublished.effectiveJibM).toBeNull();
            expect(unpublished.pick.status).toBe("UNSUPPORTED");
        },
    );
});
