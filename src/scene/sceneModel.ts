import type { PLANNING_DISCLAIMER, Point2DM, Vec3, WORLD_LENGTH_UNIT } from "./units";

export type DataProvenance = "INDICATIVE" | "SOURCED" | "UNKNOWN";

export type OversailRule = "no_oversail" | "oversail_by_permission";

export type BuildingKind = "proposed" | "temp_works" | "neighbour";

export type HeightSource = "dxf_label" | "override" | "json" | "unknown";

export interface BoundaryLine2DM {
    readonly type: "line";
    readonly start: Point2DM;
    readonly end: Point2DM;
}

export interface BoundaryArc2DM {
    readonly type: "arc";
    readonly center: Point2DM;
    readonly radiusM: number;
    readonly startAngleRad: number;
    readonly endAngleRad: number;
}

export type BoundaryElement2DM = BoundaryLine2DM | BoundaryArc2DM;

export interface SiteBoundaryModel {
    readonly layer: string;
    /** Axis-aligned bounding-box span along East-West (maxX - minX) in metres, not an oriented width. */
    readonly widthM: number;
    /** Axis-aligned bounding-box span along North-South (maxY - minY) in metres, not an oriented depth. */
    readonly depthM: number;
    /** Radius (metres) of the corner arc at the North-East corner of the boundary, or null if absent. */
    readonly neCornerArcRadiusM: number | null;
    readonly elements: readonly BoundaryElement2DM[];
    readonly closedPolygonM: readonly Point2DM[];
    readonly areaM2: number;
}

export interface BuildingModel {
    readonly id: string;
    readonly label: string;
    readonly layer: string;
    readonly kind: BuildingKind;
    readonly polygonM: readonly Point2DM[];
    /** `null` indicates unknown height; never invent a fallback height. */
    readonly heightM: number | null;
    readonly heightSource: HeightSource;
    readonly provenance: DataProvenance;
    readonly citation: string;
    readonly oversailRule?: OversailRule;
}

export interface SupplyZoneModel {
    readonly id: string;
    readonly label: string;
    readonly layer: string;
    readonly polygonM: readonly Point2DM[];
}

export interface NoGoZoneModel {
    readonly id: string;
    readonly label: string;
    readonly centerM: Point2DM;
    readonly radiusM: number;
    readonly provenance: DataProvenance;
    readonly citation: string;
}

export interface RoadCorridorModel {
    readonly layer: string;
    readonly yFromM: number;
    readonly yToM: number;
    readonly note: string;
}

export interface PowerLineHazardModel {
    readonly layer: string;
    readonly xM: number;
    readonly poleCentersM: readonly Point2DM[];
    readonly voltageKv: number | null;
    readonly clearanceM: number | null;
    readonly provenance: DataProvenance;
    readonly citation: string;
}

export interface SiteScene {
    readonly schemaVersion: "2.0";
    readonly name: string;
    readonly disclaimer: typeof PLANNING_DISCLAIMER;
    readonly units: typeof WORLD_LENGTH_UNIT;
    readonly insunitsCode: number | null;
    readonly origin: string;
    readonly warnings: readonly string[];
    readonly boundary: SiteBoundaryModel;
    readonly buildings: Readonly<Record<string, BuildingModel>>;
    readonly supplyZones: Readonly<Record<string, SupplyZoneModel>>;
    readonly noGoZones: readonly NoGoZoneModel[];
    readonly road: RoadCorridorModel | null;
    readonly powerLines: readonly PowerLineHazardModel[];
}

export interface SceneBoundingBoxM {
    readonly min: Vec3;
    readonly max: Vec3;
}

export function computeSceneBoundsM(scene: SiteScene): SceneBoundingBoxM {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    let maxZ = 0;

    const visitPoint = (pt: Point2DM): void => {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
    };

    for (const pt of scene.boundary.closedPolygonM) {
        visitPoint(pt);
    }

    for (const building of Object.values(scene.buildings)) {
        for (const pt of building.polygonM) {
            visitPoint(pt);
        }
        if (building.heightM !== null && Number.isFinite(building.heightM) && building.heightM > maxZ) {
            maxZ = building.heightM;
        }
    }

    if (!Number.isFinite(minX)) {
        const origin: Vec3 = { x: 0, y: 0, z: 0 };
        return { min: origin, max: origin };
    }

    return {
        min: { x: minX, y: minY, z: 0 },
        max: { x: maxX, y: maxY, z: maxZ },
    };
}

export function hasSceneObject(scene: SiteScene | null, id: string): boolean {
    if (!scene || !id) return false;
    if (Object.hasOwn(scene.buildings, id)) return true;
    if (Object.hasOwn(scene.supplyZones, id)) return true;
    return scene.noGoZones.some((zone) => zone.id === id);
}
