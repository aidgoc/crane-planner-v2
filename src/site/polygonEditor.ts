import type { BuildingKind, BuildingModel, DataProvenance, OversailRule, SiteScene } from "../scene/sceneModel";
import type { SceneStore } from "../scene/sceneStore";
import type { Point2DM } from "../scene/units";
import { computePolygonAreaM2 } from "./geometry";

export interface PolygonEditOutcome {
    readonly polygonM: readonly Point2DM[];
    readonly areaM2: number;
}

export interface CreateBuildingFeatureOptions {
    readonly id: string;
    readonly label: string;
    readonly layer?: string;
    readonly kind?: BuildingKind;
    readonly polygonM: readonly Point2DM[];
    readonly heightM: number | null;
    readonly provenance?: DataProvenance;
    readonly citation?: string;
    readonly oversailRule?: OversailRule;
}

interface StructuralUndoableStore extends SceneStore {
    undo(): boolean;
    redo(): boolean;
    canUndo(): boolean;
    canRedo(): boolean;
}

function isUndoableStore(store: SceneStore): store is StructuralUndoableStore {
    const candidate = store as Partial<StructuralUndoableStore>;
    return (
        typeof candidate.undo === "function" &&
        typeof candidate.redo === "function" &&
        typeof candidate.canUndo === "function" &&
        typeof candidate.canRedo === "function"
    );
}

function assertValidPoint(point: Point2DM, context: string): void {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
        throw new RangeError(`${context}: point coordinates must be finite numbers.`);
    }
}

function assertValidPolygon(polygonM: readonly Point2DM[], context: string): number {
    if (polygonM.length < 3) {
        throw new RangeError(`${context}: polygon requires at least 3 vertices.`);
    }
    for (const pt of polygonM) {
        assertValidPoint(pt, context);
    }
    const areaM2 = computePolygonAreaM2(polygonM);
    if (!Number.isFinite(areaM2) || areaM2 <= 0) {
        throw new RangeError(`${context}: polygon area must be greater than 0 m^2.`);
    }
    return areaM2;
}

export function createBuildingFeature(options: CreateBuildingFeatureOptions): {
    readonly building: BuildingModel;
    readonly areaM2: number;
} {
    const id = options.id.trim();
    const label = options.label.trim();
    if (!id) throw new RangeError("Building id must not be blank.");
    if (!label) throw new RangeError("Building label must not be blank.");

    const areaM2 = assertValidPolygon(options.polygonM, `Building "${id}"`);

    if (
        options.heightM !== null &&
        (typeof options.heightM !== "number" || !Number.isFinite(options.heightM) || options.heightM <= 0)
    ) {
        throw new RangeError(`Building "${id}" heightM must be null or a finite positive number.`);
    }

    const kind = options.kind ?? "proposed";
    const provenance: DataProvenance =
        options.provenance ?? (options.heightM === null ? "UNKNOWN" : "INDICATIVE");
    const citation =
        options.citation ??
        (options.heightM === null
            ? "Height unknown — entered via polygon editor"
            : "User-entered polygon feature (INDICATIVE)");

    const building: BuildingModel = {
        id,
        label,
        layer: options.layer ?? (kind === "neighbour" ? "NEIGHBOUR" : "BUILDING_PROPOSED"),
        kind,
        polygonM: options.polygonM.map((p) => ({ x: p.x, y: p.y })),
        heightM: options.heightM,
        heightSource: options.heightM === null ? "unknown" : "override",
        provenance,
        citation,
        ...(options.oversailRule ? { oversailRule: options.oversailRule } : {}),
    };

    return { building, areaM2 };
}

export function movePolygonVertex(
    polygonM: readonly Point2DM[],
    index: number,
    nextPoint: Point2DM,
): PolygonEditOutcome {
    if (!Number.isInteger(index) || index < 0 || index >= polygonM.length) {
        throw new RangeError(`Vertex index ${index} out of bounds [0, ${polygonM.length - 1}].`);
    }
    assertValidPoint(nextPoint, "movePolygonVertex");
    const next = polygonM.map((p, i) => (i === index ? { x: nextPoint.x, y: nextPoint.y } : { x: p.x, y: p.y }));
    const areaM2 = assertValidPolygon(next, "movePolygonVertex");
    return { polygonM: next, areaM2 };
}

export function insertPolygonVertex(
    polygonM: readonly Point2DM[],
    insertAfterIndex: number,
    point: Point2DM,
): PolygonEditOutcome {
    if (!Number.isInteger(insertAfterIndex) || insertAfterIndex < 0 || insertAfterIndex >= polygonM.length) {
        throw new RangeError(`insertAfterIndex ${insertAfterIndex} out of bounds [0, ${polygonM.length - 1}].`);
    }
    assertValidPoint(point, "insertPolygonVertex");
    const next = polygonM.map((p) => ({ x: p.x, y: p.y }));
    next.splice(insertAfterIndex + 1, 0, { x: point.x, y: point.y });
    const areaM2 = assertValidPolygon(next, "insertPolygonVertex");
    return { polygonM: next, areaM2 };
}

export function removePolygonVertex(polygonM: readonly Point2DM[], index: number): PolygonEditOutcome {
    if (polygonM.length <= 3) {
        throw new RangeError("Cannot remove vertex: a polygon requires at least 3 vertices.");
    }
    if (!Number.isInteger(index) || index < 0 || index >= polygonM.length) {
        throw new RangeError(`Vertex index ${index} out of bounds [0, ${polygonM.length - 1}].`);
    }
    const next = polygonM.filter((_, i) => i !== index).map((p) => ({ x: p.x, y: p.y }));
    const areaM2 = assertValidPolygon(next, "removePolygonVertex");
    return { polygonM: next, areaM2 };
}

export interface PolygonEditor {
    addBuilding(options: CreateBuildingFeatureOptions): PolygonEditOutcome;
    moveVertex(buildingId: string, vertexIndex: number, nextPoint: Point2DM): PolygonEditOutcome;
    insertVertex(buildingId: string, insertAfterIndex: number, point: Point2DM): PolygonEditOutcome;
    removeVertex(buildingId: string, vertexIndex: number): PolygonEditOutcome;
    updateBuildingHeight(buildingId: string, heightM: number | null): void;
    undo(): boolean;
    redo(): boolean;
    canUndo(): boolean;
    canRedo(): boolean;
}

/**
 * Stateful polygon editor over B2 `SceneStore` (`S6`).
 * Delegates undo/redo to a B3 `UndoableSceneStore` when supplied, or maintains
 * an internal snapshot stack when paired with a plain `SceneStore`.
 */
export function createPolygonEditor(store: SceneStore): PolygonEditor {
    const undoStack: (SiteScene | null)[] = [];
    const redoStack: (SiteScene | null)[] = [];
    const externalUndo = isUndoableStore(store);

    const requireScene = (): SiteScene => {
        const scene = store.getScene();
        if (!scene) {
            throw new Error("No active SiteScene loaded in SceneStore.");
        }
        return scene;
    };

    const requireBuilding = (scene: SiteScene, buildingId: string): BuildingModel => {
        const existing = scene.buildings[buildingId];
        if (!existing || !Object.hasOwn(scene.buildings, buildingId)) {
            throw new RangeError(`Unknown building id: "${buildingId}".`);
        }
        return existing;
    };

    const commitScene = (nextScene: SiteScene): void => {
        if (!externalUndo) {
            undoStack.push(store.getScene());
            redoStack.length = 0;
        }
        store.setScene(nextScene);
    };

    const replaceBuildingPolygon = (
        scene: SiteScene,
        buildingId: string,
        nextPolygonM: readonly Point2DM[],
    ): SiteScene => {
        const current = requireBuilding(scene, buildingId);
        return {
            ...scene,
            buildings: {
                ...scene.buildings,
                [buildingId]: {
                    ...current,
                    polygonM: nextPolygonM,
                },
            },
        };
    };

    return {
        addBuilding: (options) => {
            const scene = requireScene();
            const created = createBuildingFeature(options);
            if (Object.hasOwn(scene.buildings, created.building.id)) {
                throw new RangeError(`Building id "${created.building.id}" already exists in scene.`);
            }
            commitScene({
                ...scene,
                buildings: {
                    ...scene.buildings,
                    [created.building.id]: created.building,
                },
            });
            return { polygonM: created.building.polygonM, areaM2: created.areaM2 };
        },

        moveVertex: (buildingId, vertexIndex, nextPoint) => {
            const scene = requireScene();
            const current = requireBuilding(scene, buildingId);
            const outcome = movePolygonVertex(current.polygonM, vertexIndex, nextPoint);
            commitScene(replaceBuildingPolygon(scene, buildingId, outcome.polygonM));
            return outcome;
        },

        insertVertex: (buildingId, insertAfterIndex, point) => {
            const scene = requireScene();
            const current = requireBuilding(scene, buildingId);
            const outcome = insertPolygonVertex(current.polygonM, insertAfterIndex, point);
            commitScene(replaceBuildingPolygon(scene, buildingId, outcome.polygonM));
            return outcome;
        },

        removeVertex: (buildingId, vertexIndex) => {
            const scene = requireScene();
            const current = requireBuilding(scene, buildingId);
            const outcome = removePolygonVertex(current.polygonM, vertexIndex);
            commitScene(replaceBuildingPolygon(scene, buildingId, outcome.polygonM));
            return outcome;
        },

        updateBuildingHeight: (buildingId, heightM) => {
            const scene = requireScene();
            const current = requireBuilding(scene, buildingId);
            if (heightM !== null && (typeof heightM !== "number" || !Number.isFinite(heightM) || heightM <= 0)) {
                throw new RangeError(`Building "${buildingId}" heightM must be null or finite positive number.`);
            }
            commitScene({
                ...scene,
                buildings: {
                    ...scene.buildings,
                    [buildingId]: {
                        ...current,
                        heightM,
                        heightSource: heightM === null ? "unknown" : "override",
                        provenance: heightM === null ? "UNKNOWN" : "INDICATIVE",
                        citation:
                            heightM === null
                                ? "Height unknown — cleared in polygon editor"
                                : "User-supplied height override (INDICATIVE)",
                    },
                },
            });
        },

        undo: () => {
            if (isUndoableStore(store)) return store.undo();
            if (undoStack.length === 0) return false;
            const previous = undoStack.pop();
            if (previous === undefined) return false;
            redoStack.push(store.getScene());
            store.setScene(previous);
            return true;
        },

        redo: () => {
            if (isUndoableStore(store)) return store.redo();
            if (redoStack.length === 0) return false;
            const next = redoStack.pop();
            if (next === undefined) return false;
            undoStack.push(store.getScene());
            store.setScene(next);
            return true;
        },

        canUndo: () => (isUndoableStore(store) ? store.canUndo() : undoStack.length > 0),

        canRedo: () => (isUndoableStore(store) ? store.canRedo() : redoStack.length > 0),
    };
}
