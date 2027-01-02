import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
    DOCUMENT_SCHEMA_VERSION,
    createPlanningDocument,
    createUndoHistory,
    createUndoableSceneStore,
    deserializeDocument,
    serializeDocument,
} from "../../src/document";
import { PLANNING_DISCLAIMER, type SceneChangeEvent, type SiteScene } from "../../src/scene";
import { computePolygonAreaM2, importSiteFromDxf } from "../../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../../data/sample-site/sample-site.dxf"),
    "utf-8",
);

describe("B3 — Document Save & Load (S4 round-trip)", () => {
    test("save then load returns identical SiteScene, provisional lift states, selectedId, and metadata", () => {
        const scene = importSiteFromDxf(sampleDxf, { name: "Sample Site" });
        const doc = createPlanningDocument({
            scene,
            savedAt: "2026-12-16T17:30:00.000Z",
            selectedId: "tower_a",
            towerLift: {
                provisional: true,
                craneId: "potain-mct-88",
                jibM: 30,
                positionM: { x: 45, y: 51 },
                loadT: 2,
                radiusM: 20,
                windKmh: null,
                powerLineClearanceM: 6.0,
            },
            mobileLift: {
                provisional: true,
                center: { x: 20, y: 15 },
                lengthSpread: 8,
                widthSpread: 7.8,
                headingRad: 0,
                totalWeight: 120,
                eccentricityX: 0.5,
                eccentricityY: 0,
                padAreaM2: 2.0,
                allowableBearingTM2: 25.0,
            },
            metadata: {
                project: "Cycle 5 Check-in 2",
                revision: 1,
                verified: true,
                notes: null,
            },
        });

        expect(doc.schemaVersion).toBe(DOCUMENT_SCHEMA_VERSION);
        expect(doc.disclaimer).toBe(PLANNING_DISCLAIMER);

        const json = serializeDocument(doc);
        const reloaded = deserializeDocument(json);

        expect(reloaded).toEqual(doc);
        expect(reloaded.scene).toEqual(scene);
        expect(reloaded.selectedId).toBe("tower_a");
    });

    test("round-trips optional tower reeving and keeps older projects backward compatible", () => {
        const scene = importSiteFromDxf(sampleDxf, { name: "Sample Site" });
        const withReeving = createPlanningDocument({
            scene,
            savedAt: "2026-12-16T17:30:00.000Z",
            towerLift: {
                craneId: "potain-mc-85a",
                jibM: 30,
                positionM: { x: 45, y: 51 },
                loadT: 2,
                radiusM: 20,
                windKmh: null,
                powerLineClearanceM: null,
                reeving: "2-fall",
            },
        });

        const reloaded = deserializeDocument(serializeDocument(withReeving));
        expect(reloaded.towerLift?.reeving).toBe("2-fall");

        const olderJson = JSON.stringify({
            schemaVersion: DOCUMENT_SCHEMA_VERSION,
            disclaimer: PLANNING_DISCLAIMER,
            savedAt: "2026-12-16T17:30:00.000Z",
            scene,
            towerLift: {
                craneId: "potain-mct-88",
                jibM: 30,
                positionM: { x: 45, y: 51 },
                loadT: 2,
                radiusM: 20,
                windKmh: null,
                powerLineClearanceM: null,
            },
        });
        const older = deserializeDocument(olderJson);
        expect(older.towerLift?.reeving).toBeUndefined();

        expect(() =>
            deserializeDocument(
                JSON.stringify({
                    ...JSON.parse(olderJson),
                    towerLift: {
                        craneId: "potain-mc-85a",
                        jibM: 30,
                        positionM: { x: 45, y: 51 },
                        loadT: 2,
                        radiusM: 20,
                        windKmh: null,
                        powerLineClearanceM: null,
                        reeving: "3-fall",
                    },
                }),
            ),
        ).toThrow(RangeError);
    });

    test("normalizes -0 and strips undefined optional properties so round-trip is identical under Object.is", () => {
        const doc = createPlanningDocument({
            scene: null,
            savedAt: "2026-12-16T17:30:00Z",
            towerLift: undefined,
            mobileLift: {
                center: { x: -0, y: 10 },
                lengthSpread: 8,
                widthSpread: 7.8,
                headingRad: -0,
                totalWeight: 100,
                eccentricityX: -0,
                eccentricityY: 0,
                padAreaM2: 2,
                allowableBearingTM2: 20,
            },
        });

        const reloaded = deserializeDocument(serializeDocument(doc));
        expect(Object.is(doc.mobileLift?.center.x, 0)).toBe(true);
        expect(Object.is(reloaded.mobileLift?.center.x, 0)).toBe(true);
        expect(Object.is(reloaded.mobileLift?.headingRad, 0)).toBe(true);
        expect(Object.hasOwn(doc, "towerLift")).toBe(false);
        expect(Object.hasOwn(reloaded, "towerLift")).toBe(false);
        expect(reloaded).toEqual(doc);
    });

    test("round-trips a document with null scene and returns frozen immutable objects", () => {
        const doc = createPlanningDocument({
            scene: null,
            savedAt: "2026-12-16T17:30:00.000Z",
        });

        const reloaded = deserializeDocument(serializeDocument(doc));
        expect(reloaded).toEqual(doc);
        expect(reloaded.scene).toBeNull();

        expect(() => {
            (reloaded as unknown as { savedAt: string }).savedAt = "tampered";
        }).toThrow(TypeError);
    });

    test("preserves __proto__ building and metadata keys as own properties across save and load", () => {
        const baseScene = importSiteFromDxf(sampleDxf, { name: "Proto Key Site" });
        const template = baseScene.buildings.tower_a!;
        const buildingsWithProto: Record<string, typeof template> = {
            tower_a: template,
        };
        Object.defineProperty(buildingsWithProto, "__proto__", {
            value: {
                ...template,
                id: "__proto__",
                label: "Hidden Obstacle",
            },
            enumerable: true,
            writable: true,
            configurable: true,
        });

        const metadataWithProto: Record<string, string> = {};
        Object.defineProperty(metadataWithProto, "__proto__", {
            value: "keep-me",
            enumerable: true,
            writable: true,
            configurable: true,
        });

        const sceneWithProto: SiteScene = {
            ...baseScene,
            buildings: buildingsWithProto,
        };
        const doc = createPlanningDocument({
            scene: sceneWithProto,
            savedAt: "2026-12-16T17:30:00.000Z",
            selectedId: "__proto__",
            metadata: metadataWithProto,
        });

        expect(Object.hasOwn(doc.scene!.buildings, "__proto__")).toBe(true);
        expect(Object.hasOwn(doc.metadata!, "__proto__")).toBe(true);

        const json = serializeDocument(doc);
        const reloaded = deserializeDocument(json);

        expect(Object.hasOwn(reloaded.scene!.buildings, "__proto__")).toBe(true);
        expect(
            Object.getOwnPropertyDescriptor(reloaded.scene!.buildings, "__proto__")?.value.label,
        ).toBe("Hidden Obstacle");
        expect(Object.hasOwn(reloaded.metadata!, "__proto__")).toBe(true);
        expect(Object.getOwnPropertyDescriptor(reloaded.metadata!, "__proto__")?.value).toBe(
            "keep-me",
        );
        expect(reloaded.selectedId).toBe("__proto__");

        // Re-serializing the reloaded document must also succeed without losing the key
        expect(() => serializeDocument(reloaded)).not.toThrow();
    });
});

describe("B3 — Strict SiteScene and PlanningDocument validation", () => {
    function makeBaseObject(): Record<string, unknown> {
        const doc = createPlanningDocument({
            scene: importSiteFromDxf(sampleDxf, { name: "Validation Site" }),
            savedAt: "2026-12-16T17:30:00.000Z",
        });
        return JSON.parse(serializeDocument(doc)) as Record<string, unknown>;
    }

    test("rejects malformed JSON, wrong document version/disclaimer, non-ISO savedAt, and extra document fields", () => {
        const base = makeBaseObject();

        expect(() => deserializeDocument("")).toThrow(RangeError);
        expect(() => deserializeDocument("{not valid json")).toThrow(RangeError);
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, schemaVersion: "99.0" })),
        ).toThrow(RangeError);
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, disclaimer: "Wrong text" })),
        ).toThrow(RangeError);
        expect(() => deserializeDocument(JSON.stringify({ ...base, savedAt: "2026" }))).toThrow(
            RangeError,
        );
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, savedAt: "12/16/2026" })),
        ).toThrow(RangeError);
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, savedAt: "not-a-date" })),
        ).toThrow(RangeError);
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, unexpectedField: true })),
        ).toThrow(RangeError);
    });

    test("rejects invalid SiteScene provenance, citation, enums, height, id mismatch, boundary elements, poleCentersM, and road.note", () => {
        const rejectScene = (mutate: (scene: Record<string, unknown>) => void): void => {
            const base = makeBaseObject();
            const scene = base.scene as Record<string, unknown>;
            mutate(scene);
            expect(() => deserializeDocument(JSON.stringify(base))).toThrow(RangeError);
        };

        // Units & extra scene keys
        rejectScene((s) => {
            s.units = "mm";
        });
        rejectScene((s) => {
            s.extraSceneKey = 123;
        });

        // Building provenance & citation
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            delete b.provenance;
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.provenance = "banana";
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            delete b.citation;
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.citation = "   ";
        });

        // Building enums, height >= 0, and id === key
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.kind = 42;
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            delete b.heightSource;
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.oversailRule = "anything_goes";
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.heightM = -5;
        });
        rejectScene((s) => {
            const b = (s.buildings as Record<string, Record<string, unknown>>).tower_a!;
            b.id = "different_id";
        });

        // Supply zone id === key
        rejectScene((s) => {
            const zones = s.supplyZones as Record<string, Record<string, unknown>>;
            const firstKey = Object.keys(zones)[0];
            if (firstKey) {
                zones[firstKey]!.id = "mismatched_zone";
            } else {
                zones.zone_1 = {
                    id: "mismatched_zone",
                    label: "Zone 1",
                    layer: "SUPPLY",
                    polygonM: [
                        { x: 0, y: 0 },
                        { x: 5, y: 0 },
                        { x: 5, y: 5 },
                    ],
                };
            }
        });

        // Boundary elements shapes
        rejectScene((s) => {
            (s.boundary as Record<string, unknown>).elements = [1, "x", null];
        });
        rejectScene((s) => {
            (s.boundary as Record<string, unknown>).elements = [
                {
                    type: "arc",
                    center: { x: 0, y: 0 },
                    radiusM: -10,
                    startAngleRad: 0,
                    endAngleRad: 1,
                },
            ];
        });

        // No-go zone provenance & citation
        rejectScene((s) => {
            const noGo = s.noGoZones as Array<Record<string, unknown>>;
            const target = noGo[0] ?? {
                id: "ng1",
                label: "NG",
                centerM: { x: 5, y: 5 },
                radiusM: 3,
                provenance: "INDICATIVE",
                citation: "test",
            };
            delete target.citation;
            s.noGoZones = [target];
        });
        rejectScene((s) => {
            const noGo = s.noGoZones as Array<Record<string, unknown>>;
            const target = noGo[0] ?? {
                id: "ng1",
                label: "NG",
                centerM: { x: 5, y: 5 },
                radiusM: 3,
                provenance: "INDICATIVE",
                citation: "test",
            };
            target.provenance = "banana";
            s.noGoZones = [target];
        });

        // Power line provenance, citation, and poleCentersM
        rejectScene((s) => {
            const lines = s.powerLines as Array<Record<string, unknown>>;
            delete lines[0]!.poleCentersM;
        });
        rejectScene((s) => {
            const lines = s.powerLines as Array<Record<string, unknown>>;
            lines[0]!.provenance = "banana";
        });
        rejectScene((s) => {
            const lines = s.powerLines as Array<Record<string, unknown>>;
            delete lines[0]!.citation;
        });

        // Road note
        rejectScene((s) => {
            const road = s.road as Record<string, unknown>;
            delete road.note;
        });
    });

    test("validates selectedId against scene (rejects unknown id or non-null selectedId with null scene)", () => {
        const base = makeBaseObject();

        // Nonexistent selectedId on valid scene
        expect(() =>
            deserializeDocument(JSON.stringify({ ...base, selectedId: "nonexistent_object" })),
        ).toThrow(RangeError);

        // Non-null selectedId when scene is null
        expect(() =>
            deserializeDocument(
                JSON.stringify({ ...base, scene: null, selectedId: "tower_a" }),
            ),
        ).toThrow(RangeError);

        // Creating document directly also enforces selectedId validation
        expect(() =>
            createPlanningDocument({
                scene: null,
                selectedId: "tower_a",
            }),
        ).toThrow(RangeError);

        // Valid null selectedId with null scene is allowed
        expect(() =>
            createPlanningDocument({
                scene: null,
                selectedId: null,
            }),
        ).not.toThrow();
    });

    test("rejects negative wind, non-positive powerLineClearanceM, and non-finite lift inputs", () => {
        expect(() =>
            createPlanningDocument({
                scene: null,
                towerLift: {
                    craneId: "potain-mct-88",
                    jibM: 30,
                    positionM: { x: 0, y: 0 },
                    loadT: 2,
                    radiusM: 20,
                    windKmh: -5,
                    powerLineClearanceM: null,
                },
            }),
        ).toThrow(RangeError);

        expect(() =>
            createPlanningDocument({
                scene: null,
                towerLift: {
                    craneId: "potain-mct-88",
                    jibM: 30,
                    positionM: { x: 0, y: 0 },
                    loadT: 2,
                    radiusM: 20,
                    windKmh: null,
                    powerLineClearanceM: 0,
                },
            }),
        ).toThrow(RangeError);

        expect(() =>
            createPlanningDocument({
                scene: null,
                mobileLift: {
                    center: { x: Number.NaN, y: 0 },
                    lengthSpread: 8,
                    widthSpread: 7.8,
                    headingRad: 0,
                    totalWeight: 100,
                    eccentricityX: 0,
                    eccentricityY: 0,
                    padAreaM2: 2,
                    allowableBearingTM2: 20,
                },
            }),
        ).toThrow(RangeError);
    });
});

describe("B3 — Undo / Redo History and UndoableSceneStore", () => {
    // Hand-worked B3 scene-undo verification with S6 polygon geometry:
    //   Initial polygon: 10 m x 10 m square -> area = 10 * 10 = 100 m^2.
    //   Updated polygon: move (10, 10) to (12, 10) -> area = 0.5 * (10 + 12) * 10 = 110 m^2.
    //   Undo restores 100 m^2; redo re-applies 110 m^2.
    //   (Tests B3 scene-store undo behaviour; vertex-editing UI/logic is separate from B3.)
    test("supports polygon scene undo back to 100 m^2 and redo back to 110 m^2", () => {
        const baseScene = importSiteFromDxf(sampleDxf, { name: "S6 Test Site" });
        const squareScene: SiteScene = {
            ...baseScene,
            boundary: {
                ...baseScene.boundary,
                closedPolygonM: [
                    { x: 0, y: 0 },
                    { x: 10, y: 0 },
                    { x: 10, y: 10 },
                    { x: 0, y: 10 },
                ],
                areaM2: 100,
            },
        };
        const editedPolygon = [
            { x: 0, y: 0 },
            { x: 10, y: 0 },
            { x: 12, y: 10 },
            { x: 0, y: 10 },
        ];
        const editedScene: SiteScene = {
            ...squareScene,
            boundary: {
                ...squareScene.boundary,
                closedPolygonM: editedPolygon,
                areaM2: computePolygonAreaM2(editedPolygon),
            },
        };

        const store = createUndoableSceneStore(squareScene);
        const events: SceneChangeEvent[] = [];
        store.subscribe((ev) => events.push(ev));

        expect(computePolygonAreaM2(store.getScene()!.boundary.closedPolygonM)).toBeCloseTo(100, 9);
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(false);

        store.setScene(editedScene);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(false);
        expect(computePolygonAreaM2(store.getScene()!.boundary.closedPolygonM)).toBeCloseTo(110, 9);

        // No-op commit with identical scene does not push a duplicate undo step
        store.setScene(structuredClone(editedScene));
        expect(store.getUndoCount()).toBe(1);

        const undone = store.undo();
        expect(undone.applied).toBe(true);
        expect(computePolygonAreaM2(undone.scene!.boundary.closedPolygonM)).toBeCloseTo(100, 9);
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(true);
        expect(events.at(-1)?.type).toBe("scene-loaded");

        // Empty-stack undo reports applied: false and preserves current scene
        const extraUndo = store.undo();
        expect(extraUndo.applied).toBe(false);
        expect(computePolygonAreaM2(extraUndo.scene!.boundary.closedPolygonM)).toBeCloseTo(100, 9);

        const redone = store.redo();
        expect(redone.applied).toBe(true);
        expect(computePolygonAreaM2(redone.scene!.boundary.closedPolygonM)).toBeCloseTo(110, 9);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(false);
    });

    test("distinguishes restoring a null baseline from empty-stack undo/redo", () => {
        const sceneA = importSiteFromDxf(sampleDxf, { name: "Scene A" });
        const store = createUndoableSceneStore(null);

        store.setScene(sceneA);
        expect(store.getUndoCount()).toBe(1);

        // Restoring null baseline succeeds with applied: true, scene: null
        const restoredNull = store.undo();
        expect(restoredNull).toEqual({ applied: true, scene: null });
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(true);

        // Calling undo again returns applied: false
        expect(store.undo()).toEqual({ applied: false, scene: null });

        // Redoing from null restores sceneA; calling redo again returns applied: false
        const redone = store.redo();
        expect(redone.applied).toBe(true);
        expect(redone.scene?.name).toBe("Scene A");
        expect(store.redo().applied).toBe(false);
    });

    test("keeps undo intact if a subscriber throws during setScene", () => {
        const sceneA = importSiteFromDxf(sampleDxf, { name: "Scene A" });
        const sceneB = importSiteFromDxf(sampleDxf, { name: "Scene B" });
        const store = createUndoableSceneStore(sceneA);

        const unsubscribe = store.subscribe(() => {
            throw new Error("subscriber failure");
        });

        expect(() => store.setScene(sceneB)).toThrow("subscriber failure");
        expect(store.getScene()?.name).toBe("Scene B");
        expect(store.canUndo()).toBe(true);
        expect(store.getUndoCount()).toBe(1);

        unsubscribe();
        const reverted = store.undo();
        expect(reverted.applied).toBe(true);
        expect(reverted.scene?.name).toBe("Scene A");
    });

    test("UndoHistory.commit clones before mutating stacks so non-cloneable inputs do not corrupt undo or redo", () => {
        const history = createUndoHistory<Record<string, unknown>>({ step: 0 });
        history.commit({ step: 1 });
        history.commit({ step: 2 });
        expect(history.undo()).toEqual({ applied: true, state: { step: 1 } });

        expect(history.getUndoCount()).toBe(1);
        expect(history.getRedoCount()).toBe(1);

        // A function cannot be structuredClone'd
        expect(() => history.commit({ bad: () => 42 })).toThrow();

        // Stacks and current state remain untouched
        expect(history.getCurrent()).toEqual({ step: 1 });
        expect(history.getUndoCount()).toBe(1);
        expect(history.getRedoCount()).toBe(1);
        expect(history.redo()).toEqual({ applied: true, state: { step: 2 } });
    });

    test("batches continuous drag edits via runTransaction into one undo entry and rolls back on throw", () => {
        const baseScene = importSiteFromDxf(sampleDxf, { name: "Step 0" });
        const store = createUndoableSceneStore(baseScene, { maxEntries: 100 });

        // Simulate 300 drag edits inside one transaction — must not evict original state
        store.runTransaction(() => {
            for (let i = 1; i <= 300; i += 1) {
                store.setScene({ ...baseScene, name: `Drag ${i}` });
            }
        });

        expect(store.getScene()?.name).toBe("Drag 300");
        expect(store.getUndoCount()).toBe(1);

        const reverted = store.undo();
        expect(reverted.applied).toBe(true);
        expect(reverted.scene?.name).toBe("Step 0");

        // Throwing inside a transaction rolls back to the pre-transaction state
        expect(() =>
            store.runTransaction(() => {
                store.setScene({ ...baseScene, name: "Partial Drag" });
                throw new Error("drag aborted");
            }),
        ).toThrow("drag aborted");

        expect(store.getScene()?.name).toBe("Step 0");
        expect(store.getUndoCount()).toBe(0);
    });

    test("generic UndoHistory enforces maxEntries, clears redo on new commit, and rejects invalid limits", () => {
        expect(() => createUndoHistory({ step: 0 }, { maxEntries: 0 })).toThrow(RangeError);
        expect(() => createUndoHistory({ step: 0 }, { maxEntries: 1.5 })).toThrow(RangeError);

        const history = createUndoHistory({ step: 0 }, { maxEntries: 2 });
        history.commit({ step: 1 });
        history.commit({ step: 2 });
        history.commit({ step: 3 });

        expect(history.getUndoCount()).toBe(2);
        expect(history.undo()).toEqual({ applied: true, state: { step: 2 } });
        expect(history.undo()).toEqual({ applied: true, state: { step: 1 } });
        expect(history.undo()).toEqual({ applied: false, state: { step: 1 } });

        expect(history.redo()).toEqual({ applied: true, state: { step: 2 } });
        history.commit({ step: 99 });
        expect(history.canRedo()).toBe(false);

        expect(() => {
            (history.getCurrent() as { step: number }).step = 999;
        }).toThrow(TypeError);
    });

    test("rejects Date, Map, and Set in UndoHistory instead of silently turning them into {}", () => {
        expect(() => createUndoHistory({ created: new Date() })).toThrow(RangeError);
        expect(() => createUndoHistory({ items: new Map([["a", 1]]) })).toThrow(RangeError);
        expect(() => createUndoHistory({ tags: new Set(["x"]) })).toThrow(RangeError);

        const history = createUndoHistory<Record<string, unknown>>({ step: 0 });
        expect(() => history.commit({ created: new Date() })).toThrow(RangeError);
        expect(() => history.commit({ items: new Map() })).toThrow(RangeError);
        expect(() => history.commit({ tags: new Set() })).toThrow(RangeError);
        expect(history.getCurrent()).toEqual({ step: 0 });
    });

    test("throws when calling reset/resetHistory inside a transaction or passing an async callback", () => {
        const baseScene = importSiteFromDxf(sampleDxf, { name: "Step 0" });
        const store = createUndoableSceneStore(baseScene);

        expect(() =>
            store.runTransaction(() => {
                store.setScene({ ...baseScene, name: "In Transaction" });
                store.resetHistory();
            }),
        ).toThrow(RangeError);
        // Transaction rolled back cleanly
        expect(store.getScene()?.name).toBe("Step 0");
        expect(store.getUndoCount()).toBe(0);

        expect(() =>
            store.runTransaction(async () => {
                store.setScene({ ...baseScene, name: "Async Edit" });
            }),
        ).toThrow(RangeError);
        expect(store.getScene()?.name).toBe("Step 0");

        // Also reject non-async function returning a thenable / Promise and roll back
        expect(() =>
            store.runTransaction(() => {
                store.setScene({ ...baseScene, name: "Thenable Edit" });
                return Promise.resolve("done");
            }),
        ).toThrow(RangeError);
        expect(store.getScene()?.name).toBe("Step 0");
        expect(store.getUndoCount()).toBe(0);
    });

    test("guards undo() and redo() during active transactions and preserves both history stacks", () => {
        const baseScene = importSiteFromDxf(sampleDxf, { name: "Step 0" });
        const store = createUndoableSceneStore(baseScene);
        store.setScene({ ...baseScene, name: "Step 1" });
        store.setScene({ ...baseScene, name: "Step 2" });
        expect(store.undo().scene?.name).toBe("Step 1");

        expect(store.getUndoCount()).toBe(1);
        expect(store.getRedoCount()).toBe(1);

        // Uncaught undo() inside a transaction throws and rolls back edits while keeping both stacks intact
        expect(() =>
            store.runTransaction(() => {
                store.setScene({ ...baseScene, name: "Mid Drag" });
                store.undo();
            }),
        ).toThrow(RangeError);
        expect(store.getScene()?.name).toBe("Step 1");
        expect(store.getUndoCount()).toBe(1);
        expect(store.getRedoCount()).toBe(1);

        // Uncaught redo() inside a transaction throws and rolls back edits while keeping both stacks intact
        expect(() =>
            store.runTransaction(() => {
                store.setScene({ ...baseScene, name: "Mid Drag 2" });
                store.redo();
            }),
        ).toThrow(RangeError);
        expect(store.getScene()?.name).toBe("Step 1");
        expect(store.getUndoCount()).toBe(1);
        expect(store.getRedoCount()).toBe(1);

        // Caught undo()/redo() inside a transaction leaves the transaction usable and preserves stacks
        store.runTransaction(() => {
            store.setScene({ ...baseScene, name: "Committed Drag" });
            expect(() => store.undo()).toThrow(RangeError);
            expect(() => store.redo()).toThrow(RangeError);
        });
        expect(store.getScene()?.name).toBe("Committed Drag");
        expect(store.getUndoCount()).toBe(2);
        expect(store.getRedoCount()).toBe(0);
    });
});
