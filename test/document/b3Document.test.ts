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
    test("save then load returns identical SiteScene, towerLift, mobileLift, and metadata", () => {
        const scene = importSiteFromDxf(sampleDxf, { name: "Sample Site" });
        const doc = createPlanningDocument({
            scene,
            savedAt: "2026-12-16T17:30:00.000Z",
            towerLift: {
                craneId: "potain-mct-88",
                jibM: 30,
                positionM: { x: 45, y: 51 },
                loadT: 2,
                radiusM: 20,
                windKmh: null,
                powerLineClearanceM: 6.0,
            },
            mobileLift: {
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

    test("rejects malformed JSON, unsupported schema versions, missing disclaimer, and invalid numbers", () => {
        const validDoc = createPlanningDocument({
            scene: importSiteFromDxf(sampleDxf),
            savedAt: "2026-12-16T17:30:00.000Z",
        });
        const baseObj = JSON.parse(serializeDocument(validDoc)) as Record<string, unknown>;

        expect(() => deserializeDocument("")).toThrow(RangeError);
        expect(() => deserializeDocument("{not valid json")).toThrow(RangeError);

        expect(() =>
            deserializeDocument(JSON.stringify({ ...baseObj, schemaVersion: "99.0" })),
        ).toThrow(RangeError);

        expect(() =>
            deserializeDocument(JSON.stringify({ ...baseObj, disclaimer: "Wrong text" })),
        ).toThrow(RangeError);

        expect(() =>
            deserializeDocument(JSON.stringify({ ...baseObj, savedAt: "not-a-date" })),
        ).toThrow(RangeError);

        const sceneBadUnits = {
            ...(baseObj.scene as Record<string, unknown>),
            units: "mm",
        };
        expect(() =>
            deserializeDocument(JSON.stringify({ ...baseObj, scene: sceneBadUnits })),
        ).toThrow(RangeError);

        expect(() =>
            createPlanningDocument({
                scene: null,
                towerLift: {
                    craneId: "potain-mct-88",
                    jibM: -30,
                    positionM: { x: 0, y: 0 },
                    loadT: 2,
                    radiusM: 20,
                    windKmh: null,
                    powerLineClearanceM: null,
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

describe("B3 — Undo / Redo History and UndoableSceneStore (S6)", () => {
    // Hand-worked S6 polygon test:
    //   Initial polygon: 10 m x 10 m square: (0,0) -> (10,0) -> (10,10) -> (0,10).
    //     Area = 10 * 10 = 100 m^2.
    //   Vertex edit: move corner (10, 10) to (12, 10), forming a trapezoid with bases 10 m and 12 m, height 10 m.
    //     Edited area = 0.5 * (10 + 12) * 10 = 110 m^2.
    //   Undo restores the 10 x 10 m polygon (area = 100 m^2); redo re-applies 110 m^2.
    test("supports polygon vertex edit, undo back to 100 m^2, and redo back to 110 m^2", () => {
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

        const undone = store.undo();
        expect(undone).not.toBeNull();
        expect(computePolygonAreaM2(undone!.boundary.closedPolygonM)).toBeCloseTo(100, 9);
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(true);
        expect(events.at(-1)?.type).toBe("scene-loaded");

        // Calling undo again when at baseline (even while canRedo is true) must return null and preserve state
        expect(store.undo()).toBeNull();
        expect(computePolygonAreaM2(store.getScene()!.boundary.closedPolygonM)).toBeCloseTo(100, 9);

        const redone = store.redo();
        expect(redone).not.toBeNull();
        expect(computePolygonAreaM2(redone!.boundary.closedPolygonM)).toBeCloseTo(110, 9);
        expect(store.canUndo()).toBe(true);
        expect(store.canRedo()).toBe(false);
    });

    test("handles undo back to null initial scene and clears redo on new commit", () => {
        const sceneA = importSiteFromDxf(sampleDxf, { name: "Scene A" });
        const sceneB = importSiteFromDxf(sampleDxf, { name: "Scene B" });
        const store = createUndoableSceneStore(null);

        store.setScene(sceneA);
        store.setScene(sceneB);
        expect(store.getUndoCount()).toBe(2);

        expect(store.undo()?.name).toBe("Scene A");
        expect(store.canRedo()).toBe(true);

        // New edit after undo clears redo history
        const sceneC = importSiteFromDxf(sampleDxf, { name: "Scene C" });
        store.setScene(sceneC);
        expect(store.canRedo()).toBe(false);
        expect(store.redo()).toBeNull();

        // Undo twice reaches null baseline
        expect(store.undo()?.name).toBe("Scene A");
        expect(store.undo()).toBeNull();
        expect(store.getScene()).toBeNull();
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(true);

        store.resetHistory(sceneA);
        expect(store.getScene()?.name).toBe("Scene A");
        expect(store.canUndo()).toBe(false);
        expect(store.canRedo()).toBe(false);
    });

    test("generic UndoHistory enforces maxEntries, isolation, and rejects invalid limits", () => {
        expect(() => createUndoHistory({ step: 0 }, { maxEntries: 0 })).toThrow(RangeError);
        expect(() => createUndoHistory({ step: 0 }, { maxEntries: 1.5 })).toThrow(RangeError);

        const history = createUndoHistory({ step: 0 }, { maxEntries: 2 });
        history.commit({ step: 1 });
        history.commit({ step: 2 });
        history.commit({ step: 3 });

        // Max 2 undo steps retained: step 3 -> 2 -> 1 (step 0 evicted)
        expect(history.getUndoCount()).toBe(2);
        expect(history.undo()).toEqual({ step: 2 });
        expect(history.undo()).toEqual({ step: 1 });
        expect(history.undo()).toBeNull();

        // Returned state is frozen
        expect(() => {
            (history.getCurrent() as { step: number }).step = 999;
        }).toThrow(TypeError);
    });
});
