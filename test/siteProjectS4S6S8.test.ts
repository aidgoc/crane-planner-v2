import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import exampleJson from "../data/schema/examples/s8-tower-to-mobile.example.json";
import schemaJson from "../data/schema/s8-tower-to-mobile.schema.json";
import { PLANNING_DISCLAIMER, createSceneStore } from "../src/scene";
import {
    computePolygonAreaM2,
    createBuildingFeature,
    createPolygonEditor,
    importSiteFromDxf,
    insertPolygonVertex,
    loadSiteSceneJson,
    loadTowerToMobileHandoffJson,
    movePolygonVertex,
    removePolygonVertex,
    saveSiteSceneJson,
    validateSiteScene,
    validateTowerToMobileHandoff,
} from "../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);

describe("S4 — Site project JSON save / load round-trip", () => {
    test("save then load returns identical SiteScene data and preserves unknown heights as null", () => {
        const dxfWithUnknownHeight = sampleDxf.replace("TOWER B  G+14  45.0 m", "TOWER B  G+14");
        const original = importSiteFromDxf(dxfWithUnknownHeight, { name: "Round-Trip Site" });

        const json = saveSiteSceneJson(original);
        const loaded = loadSiteSceneJson(json);

        expect(loaded.ok).toBe(true);
        if (!loaded.ok) return;
        expect(loaded.value).toEqual(original);
        expect(loaded.value.buildings.tower_b?.heightM).toBeNull();
    });

    test("rejects missing disclaimer, invalid units, NaN, and JSON 1e999 overflow", () => {
        const scene = importSiteFromDxf(sampleDxf);
        const validJson = saveSiteSceneJson(scene);

        const noDisclaimer = { ...scene, disclaimer: "missing" };
        expect(validateSiteScene(noDisclaimer).ok).toBe(false);

        const badUnits = { ...scene, units: "mm" };
        expect(validateSiteScene(badUnits).ok).toBe(false);

        const overflowJson = validJson.replace(/"heightM": 75/, '"heightM": 1e999');
        expect(loadSiteSceneJson(overflowJson).ok).toBe(false);

        const negOverflowJson = validJson.replace(/"heightM": 75/, '"heightM": -1e999');
        expect(loadSiteSceneJson(negOverflowJson).ok).toBe(false);

        const nanScene = structuredClone(scene) as unknown as {
            buildings: { tower_a: { heightM: number } };
        };
        nanScene.buildings.tower_a.heightM = Number.NaN;
        expect(validateSiteScene(nanScene).ok).toBe(false);
    });
});

describe("S6 — Polygon editor (10 x 10 m = 100 m^2, vertex edit, and undo)", () => {
    test("hand check: 10 x 10 m polygon yields exact 100 m^2 and vertex edit + undo restore prior state", () => {
        // HAND CHECK:
        // Initial square: (10, 10) -> (20, 10) -> (20, 20) -> (10, 20): width = 10 m, height = 10 m -> area = 100 m^2.
        // Move vertex 2 from (20, 20) to (20, 26) -> trapezoid with left edge 10 m and right edge 16 m, base 10 m:
        //   Area = 10 * (10 + 16) / 2 = 130 m^2.
        // Undo restores original vertices and area = 100 m^2; redo restores area = 130 m^2.
        const scene = importSiteFromDxf(sampleDxf);
        const store = createSceneStore(scene);
        const editor = createPolygonEditor(store);

        const square10x10 = [
            { x: 10, y: 10 },
            { x: 20, y: 10 },
            { x: 20, y: 20 },
            { x: 10, y: 20 },
        ];
        const created = editor.addBuilding({
            id: "edit_pad_zone",
            label: "New Annex (12 m)",
            polygonM: square10x10,
            heightM: 12,
        });
        expect(created.areaM2).toBeCloseTo(100, 6);
        expect(store.getScene()?.buildings.edit_pad_zone).toBeDefined();

        const moved = editor.moveVertex("edit_pad_zone", 2, { x: 20, y: 26 });
        expect(moved.areaM2).toBeCloseTo(130, 6);

        const inserted = editor.insertVertex("edit_pad_zone", 1, { x: 22, y: 18 });
        expect(inserted.polygonM).toHaveLength(5);

        const removed = editor.removeVertex("edit_pad_zone", 2);
        expect(removed.polygonM).toHaveLength(4);
        expect(removed.areaM2).toBeCloseTo(130, 6);

        // Undo remove -> 5 vertices; undo insert -> 4 vertices (130 m^2); undo move -> 100 m^2
        expect(editor.undo()).toBe(true);
        expect(store.getScene()?.buildings.edit_pad_zone?.polygonM).toHaveLength(5);

        expect(editor.undo()).toBe(true);
        expect(editor.undo()).toBe(true);
        const restoredPoly = store.getScene()?.buildings.edit_pad_zone?.polygonM ?? [];
        expect(computePolygonAreaM2(restoredPoly)).toBeCloseTo(100, 6);

        // Redo restores vertex move (130 m^2)
        expect(editor.redo()).toBe(true);
        const redonePoly = store.getScene()?.buildings.edit_pad_zone?.polygonM ?? [];
        expect(computePolygonAreaM2(redonePoly)).toBeCloseTo(130, 6);
    });

    test("validates minimum vertex count, non-zero area, and valid height", () => {
        const tri = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
        ];
        expect(createBuildingFeature({ id: "t", label: "Tri", polygonM: tri, heightM: null }).areaM2).toBeCloseTo(
            50,
            6,
        );
        expect(() => removePolygonVertex(tri, 0)).toThrow(RangeError);
        expect(() => movePolygonVertex(tri, 0, { x: Number.NaN, y: 0 })).toThrow(RangeError);
        expect(() => insertPolygonVertex(tri, 99, { x: 5, y: 5 })).toThrow(RangeError);
    });
});

describe("S8 — Tower-to-mobile handoff schema and validated example", () => {
    test("data/schema/examples/s8-tower-to-mobile.example.json validates against S8 contract", () => {
        expect(schemaJson.$schema).toBe("https://json-schema.org/draft/2020-12/schema");
        expect(schemaJson.required).toEqual(
            expect.arrayContaining([
                "schema_version",
                "disclaimer",
                "units",
                "coordinate_frame",
                "tower_crane",
                "lifts",
                "issues",
            ]),
        );

        const result = validateTowerToMobileHandoff(exampleJson);
        expect(result.ok).toBe(true);
        if (!result.ok) return;

        expect(result.value.disclaimer).toBe(PLANNING_DISCLAIMER);
        expect(result.value.units).toEqual({ length: "m", mass: "t", angle: "deg" });
        expect(result.value.lifts[0]?.rigging_mass_t).toBeNull();
    });

    test("rejects missing disclaimer, negative rigging_mass_t, invented extra fields, and bad JSON", () => {
        const badDisclaimer = { ...exampleJson, disclaimer: "wrong" };
        expect(validateTowerToMobileHandoff(badDisclaimer).ok).toBe(false);

        const badRigging = structuredClone(exampleJson) as unknown as {
            lifts: Array<{ rigging_mass_t: number | null }>;
        };
        if (badRigging.lifts[0]) badRigging.lifts[0].rigging_mass_t = -0.5;
        expect(validateTowerToMobileHandoff(badRigging).ok).toBe(false);

        const unexpectedProp = { ...exampleJson, extraField: 123 };
        expect(validateTowerToMobileHandoff(unexpectedProp).ok).toBe(false);

        expect(loadTowerToMobileHandoffJson("{bad json").ok).toBe(false);
    });
});
