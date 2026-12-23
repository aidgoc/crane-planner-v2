import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { createPlanningDocument, createUndoableSceneStore, deserializeDocument } from "../src/document";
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

    test("S4 and B3 validators agree on strict site-scene invariants (id mismatch, extra keys, disclaimer, empty citations, zero dims)", () => {
        const base = importSiteFromDxf(sampleDxf);

        const assertBothReject = (mutate: (clone: Record<string, unknown>) => void): void => {
            const mutated = structuredClone(base) as unknown as Record<string, unknown>;
            mutate(mutated);
            expect(validateSiteScene(mutated).ok).toBe(false);
            const doc = {
                schemaVersion: "1.0",
                disclaimer: PLANNING_DISCLAIMER,
                savedAt: "2026-12-18T00:00:00Z",
                scene: mutated,
            };
            expect(() => deserializeDocument(JSON.stringify(doc))).toThrow(RangeError);
        };

        assertBothReject((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a;
            if (b) b.id = "wrong_id";
        });
        assertBothReject((s) => {
            s.unknownTopLevel = 123;
        });
        assertBothReject((s) => {
            s.disclaimer = `${PLANNING_DISCLAIMER} (modified)`;
        });
        assertBothReject((s) => {
            const ng = (s.noGoZones as Array<Record<string, unknown>>)[0];
            if (ng) ng.citation = "   ";
        });
        assertBothReject((s) => {
            const pl = (s.powerLines as Array<Record<string, unknown>>)[0];
            if (pl) {
                pl.citation = "";
                pl.voltageKv = 0;
            }
        });
        assertBothReject((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a;
            if (b) b.heightM = 0;
        });
        assertBothReject((s) => {
            (s.boundary as Record<string, unknown>).widthM = 0;
        });

        // Also ensure valid scene passes both S4 and B3
        const validDoc = createPlanningDocument({ scene: base, savedAt: "2026-12-18T00:00:00Z" });
        expect(validDoc.scene?.name).toBe(base.name);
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

        // Self-intersecting bow-tie quad must be rejected
        const bowTie = [
            { x: 0, y: 0 },
            { x: 10, y: 10 },
            { x: 10, y: 0 },
            { x: 0, y: 10 },
        ];
        expect(() => createBuildingFeature({ id: "bowtie", label: "Bow", polygonM: bowTie, heightM: 10 })).toThrow(
            RangeError,
        );

        // SOURCED requires explicit non-empty citation, and blank citation is always rejected
        expect(() =>
            createBuildingFeature({
                id: "s1",
                label: "Sourced without cite",
                polygonM: tri,
                heightM: 10,
                provenance: "SOURCED",
            }),
        ).toThrow(RangeError);
        expect(() =>
            createBuildingFeature({
                id: "s2",
                label: "Blank cite",
                polygonM: tri,
                heightM: 10,
                citation: "   ",
            }),
        ).toThrow(RangeError);
        expect(
            createBuildingFeature({
                id: "s3",
                label: "Proper sourced",
                polygonM: tri,
                heightM: 10,
                provenance: "SOURCED",
                citation: "Drawing A-101 rev 2",
            }).building.citation,
        ).toBe("Drawing A-101 rev 2");
    });

    test("integrates cleanly with B3 UndoableSceneStore (undo returns strict false/true boolean)", () => {
        const scene = importSiteFromDxf(sampleDxf);
        const undoStore = createUndoableSceneStore(scene);
        const editor = createPolygonEditor(undoStore);

        expect(editor.undo()).toBe(false);
        expect(editor.redo()).toBe(false);

        const square = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 10, y: 10 },
            { x: 0, y: 10 },
        ];
        editor.addBuilding({ id: "b3_pad", label: "B3 Pad", polygonM: square, heightM: 8 });
        editor.moveVertex("b3_pad", 2, { x: 10, y: 15 });
        expect(editor.canUndo()).toBe(true);
        expect(editor.undo()).toBe(true);
        expect(undoStore.getScene()?.buildings.b3_pad?.polygonM[2]).toEqual({ x: 10, y: 10 });
        expect(editor.undo()).toBe(true);
        expect(undoStore.getScene()?.buildings.b3_pad).toBeUndefined();
        expect(editor.undo()).toBe(false);
        expect(editor.redo()).toBe(true);
        expect(undoStore.getScene()?.buildings.b3_pad).toBeDefined();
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

    test("JSON Schema file and TypeScript validator agree on valid example and edge-case probes", () => {
        const isoDateTimeRegex =
            /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

        const validateAgainstJsonSchema = (
            value: unknown,
            node: Record<string, unknown>,
            defs: Record<string, Record<string, unknown>>,
        ): boolean => {
            if (typeof node.$ref === "string" && node.$ref.startsWith("#/$defs/")) {
                const target = defs[node.$ref.slice("#/$defs/".length)];
                return target ? validateAgainstJsonSchema(value, target, defs) : false;
            }
            if ("const" in node && value !== node.const) return false;
            if (Array.isArray(node.enum) && !node.enum.includes(value)) return false;

            if (node.type !== undefined) {
                const types = Array.isArray(node.type) ? node.type : [node.type];
                const matches = types.some((t) => {
                    if (t === "null") return value === null;
                    if (t === "array") return Array.isArray(value);
                    if (t === "object") return typeof value === "object" && value !== null && !Array.isArray(value);
                    if (t === "integer") return typeof value === "number" && Number.isInteger(value);
                    if (t === "number") return typeof value === "number" && Number.isFinite(value);
                    if (t === "string") return typeof value === "string";
                    return false;
                });
                if (!matches) return false;
            }

            if (typeof value === "string") {
                if (typeof node.minLength === "number" && value.length < node.minLength) return false;
                if (typeof node.pattern === "string" && !new RegExp(node.pattern).test(value)) return false;
                if (node.format === "date-time" && (!isoDateTimeRegex.test(value) || Number.isNaN(Date.parse(value)))) {
                    return false;
                }
            }
            if (typeof value === "number") {
                if (typeof node.minimum === "number" && value < node.minimum) return false;
                if (typeof node.exclusiveMinimum === "number" && value <= node.exclusiveMinimum) return false;
            }
            if (Array.isArray(value)) {
                if (typeof node.minItems === "number" && value.length < node.minItems) return false;
                if (node.items && typeof node.items === "object") {
                    const itemSchema = node.items as Record<string, unknown>;
                    if (!value.every((item) => validateAgainstJsonSchema(item, itemSchema, defs))) return false;
                }
            }
            if (typeof value === "object" && value !== null && !Array.isArray(value)) {
                const rec = value as Record<string, unknown>;
                const props = (node.properties ?? {}) as Record<string, Record<string, unknown>>;
                if (Array.isArray(node.required)) {
                    for (const req of node.required as string[]) {
                        if (!(req in rec)) return false;
                    }
                }
                for (const [k, v] of Object.entries(rec)) {
                    if (props[k]) {
                        if (!validateAgainstJsonSchema(v, props[k], defs)) return false;
                    } else if (node.additionalProperties === false) {
                        return false;
                    }
                }
            }
            return true;
        };

        const defs = (schemaJson.$defs ?? {}) as unknown as Record<string, Record<string, unknown>>;
        const rootSchema = schemaJson as unknown as Record<string, unknown>;

        expect(validateAgainstJsonSchema(exampleJson, rootSchema, defs)).toBe(true);
        expect(validateTowerToMobileHandoff(exampleJson).ok).toBe(true);

        const negativeProbes: Array<(payload: Record<string, unknown>) => void> = [
            (p) => {
                ((p.tower_crane as Record<string, unknown>).mast_position_m as Record<string, unknown>).z = 0;
            },
            (p) => {
                ((p.lifts as Array<Record<string, unknown>>)[0]!.pick_xy_m as Record<string, unknown>).extra = 1;
            },
            (p) => {
                ((p.issues as Array<Record<string, unknown>>)[0]!).field = 123;
            },
            (p) => {
                (((p.lifts as Array<Record<string, unknown>>)[0]!).mass_source as Record<string, unknown>).note = 42;
            },
            (p) => {
                (p.coordinate_frame as Record<string, unknown>).origin_description = "";
            },
            (p) => {
                (p.coordinate_frame as Record<string, unknown>).origin_description = "   ";
            },
            (p) => {
                p.created_at = "2026";
            },
            (p) => {
                p.disclaimer = "wrong";
            },
            (p) => {
                (p.lifts as Array<Record<string, unknown>>)[0]!.rigging_mass_t = -1;
            },
            (p) => {
                (p.site as Record<string, unknown>).name = "   ";
            },
            (p) => {
                p.unexpected = true;
            },
        ];

        for (const mutate of negativeProbes) {
            const copy = structuredClone(exampleJson) as unknown as Record<string, unknown>;
            mutate(copy);
            expect(validateAgainstJsonSchema(copy, rootSchema, defs)).toBe(false);
            expect(validateTowerToMobileHandoff(copy).ok).toBe(false);
        }
    });
});
