import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
    PLANNING_DISCLAIMER,
    type SceneChangeEvent,
    computeSceneBoundsM,
    createSceneStore,
    degToRad,
    distance2DM,
    distance3DM,
    formatMetres,
    radToDeg,
    rendererToSitePoint,
    resolveDxfUnits,
    resolveUnitOverride,
    siteToRendererPoint,
    toMetres,
} from "../src/scene";
import { importSiteFromDxf } from "../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);

describe("B2 — Scene, units, and SceneStore", () => {
    test("exports mandatory planning-aid disclaimer", () => {
        expect(PLANNING_DISCLAIMER).toBe("Planning aid, not a certified lift plan.");
    });

    test("S2 hand check: 40 m edge reads back as 40.000 m and round-trips through B1 Y-Up transform", () => {
        // HAND CHECK:
        // Edge from A = (25, 20, 0) m to B = (65, 20, 0) m.
        // Length = sqrt((65 - 25)^2 + 0 + 0) = 40.000 m.
        // With internal renderer scale k = 1000:
        //   appToThree(A) * 1000 = (25000, 0, -20000)
        //   appToThree(B) * 1000 = (65000, 0, -20000)
        // Round-trip back to metres yields exact (25, 20, 0) and (65, 20, 0), distance = 40.000 m.
        const a = { x: 25, y: 20, z: 0 };
        const b = { x: 65, y: 20, z: 0 };

        expect(formatMetres(distance2DM(a, b), 3)).toBe("40.000 m");

        for (const scale of [1, 1000]) {
            const aRend = siteToRendererPoint(a, scale);
            const bRend = siteToRendererPoint(b, scale);
            const aBack = rendererToSitePoint(aRend, scale);
            const bBack = rendererToSitePoint(bRend, scale);

            expect(aBack).toEqual(a);
            expect(bBack).toEqual(b);
            expect(formatMetres(distance3DM(aBack, bBack), 3)).toBe("40.000 m");
        }
    });

    test("converts DXF $INSUNITS to canonical metres and rejects invalid inputs", () => {
        // HAND CHECK:
        // 40,000 mm ($INSUNITS = 4) * 0.001 = 40.000 m
        // 4,000 cm ($INSUNITS = 5) * 0.01 = 40.000 m
        expect(resolveDxfUnits(6).name).toBe("m");
        expect(resolveDxfUnits(0).name).toBe("unitless");
        expect(resolveUnitOverride("mm").toMetres).toBe(0.001);
        expect(toMetres(40, 6)).toBe(40);
        expect(toMetres(40000, 4)).toBeCloseTo(40, 6);
        expect(toMetres(4000, 5)).toBeCloseTo(40, 6);
        expect(toMetres(100, 1)).toBeCloseTo(2.54, 6);

        expect(() => resolveDxfUnits(undefined)).toThrow(RangeError);
        expect(() => resolveDxfUnits(99)).toThrow(RangeError);
        expect(() => toMetres(Number.NaN, 6)).toThrow(RangeError);
        expect(() => siteToRendererPoint({ x: 0, y: 0, z: 0 }, 0)).toThrow(RangeError);
    });

    test("converts between degrees and radians", () => {
        // HAND CHECK: 90 deg = pi / 2 rad
        expect(degToRad(90)).toBeCloseTo(Math.PI / 2, 10);
        expect(radToDeg(Math.PI)).toBeCloseTo(180, 10);
    });

    test("SceneStore manages active scene, object selection, events, and safe unsubscribe", () => {
        const scene = importSiteFromDxf(sampleDxf, { name: "Sample Site" });
        const store = createSceneStore();

        const events: SceneChangeEvent[] = [];
        const unsubscribe = store.subscribe((ev) => {
            events.push(ev);
        });

        expect(store.getScene()).toBeNull();
        expect(store.getSelectedId()).toBeNull();

        store.setScene(scene);
        expect(store.getScene()).toEqual(scene);
        expect(events.at(-1)?.type).toBe("scene-loaded");

        store.selectObject("tower_a");
        expect(store.getSelectedId()).toBe("tower_a");
        expect(events.at(-1)).toEqual({ type: "selection-changed", scene, selectedId: "tower_a" });

        // Caller mutating their own source object must not mutate internal store state
        const mutableInput = structuredClone(scene) as unknown as {
            name: string;
            buildings: { tower_a: { heightM: number | null } };
        };
        const storeWithIsolatedCopy = createSceneStore(mutableInput as unknown as typeof scene);
        mutableInput.name = "Mutated outside";
        mutableInput.buildings.tower_a.heightM = 999;
        expect(storeWithIsolatedCopy.getScene()?.name).toBe("Sample Site");
        expect(storeWithIsolatedCopy.getScene()?.buildings.tower_a?.heightM).toBe(75);

        // External attempts to mutate returned snapshot or listener payload must fail and leave store intact
        expect(() => {
            (store.getScene() as unknown as { name: string }).name = "Mutated via getter";
        }).toThrow(TypeError);
        expect(() => {
            (events.at(-1)?.scene as unknown as { buildings: { tower_a: { heightM: number } } }).buildings.tower_a.heightM = 1;
        }).toThrow(TypeError);
        expect(store.getScene()?.name).toBe("Sample Site");
        expect(store.getScene()?.buildings.tower_a?.heightM).toBe(75);

        const countBeforeDuplicate = events.length;
        store.selectObject("tower_a");
        expect(events).toHaveLength(countBeforeDuplicate);

        expect(() => store.selectObject("nonexistent_id")).toThrow(RangeError);

        store.setScene(null);
        expect(store.getScene()).toBeNull();
        expect(store.getSelectedId()).toBeNull();
        expect(events.at(-1)?.type).toBe("scene-cleared");

        unsubscribe();
        store.setScene(scene);
        expect(events.at(-1)?.type).toBe("scene-cleared");
    });

    test("computeSceneBoundsM includes site boundary and tallest structure Z", () => {
        const scene = importSiteFromDxf(sampleDxf);
        const bounds = computeSceneBoundsM(scene);

        expect(bounds.min.x).toBe(0);
        expect(bounds.min.y).toBe(0);
        expect(bounds.min.z).toBe(0);
        expect(bounds.max.z).toBe(75);
    });
});
