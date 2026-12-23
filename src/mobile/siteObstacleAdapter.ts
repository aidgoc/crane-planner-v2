import type { Box } from "../geometry/distance";
import type {
    BuildingModel,
    DataProvenance,
    NoGoZoneModel,
    PowerLineHazardModel,
    RoadCorridorModel,
    SiteScene,
} from "../scene/sceneModel";
import type { Point2DM } from "../scene/units";

export interface MobileBuildingObstacle {
    readonly id: string;
    readonly label: string;
    readonly polygonM: readonly Point2DM[];
    /** `null` when building height is unknown (`heightM === null`) so M5/M6 never assume a height. */
    readonly boundingBoxM: Box | null;
    readonly heightM: number | null;
    readonly provenance: DataProvenance;
}

export interface MobileSiteObstacles {
    readonly siteName: string;
    readonly buildings: readonly MobileBuildingObstacle[];
    readonly powerLines: readonly PowerLineHazardModel[];
    readonly noGoZones: readonly NoGoZoneModel[];
    readonly road: RoadCorridorModel | null;
}

function toBoundingBoxM(building: BuildingModel): Box | null {
    if (
        building.heightM === null ||
        !Number.isFinite(building.heightM) ||
        building.heightM <= 0 ||
        building.polygonM.length < 3
    ) {
        return null;
    }

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (const pt of building.polygonM) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
    }

    if (!Number.isFinite(minX)) return null;

    return {
        min: { x: minX, y: minY, z: 0 },
        max: { x: maxX, y: maxY, z: building.heightM },
    };
}

/**
 * Adapts a B2 `SiteScene` into mobile crane obstacle inputs (`M8`).
 * Retains unknown building heights (`heightM === null`) with `boundingBoxM: null`
 * rather than substituting an invented height.
 */
export function adaptSiteSceneToMobileObstacles(scene: SiteScene | null): MobileSiteObstacles | null {
    if (!scene) return null;

    const buildings: MobileBuildingObstacle[] = Object.values(scene.buildings).map((building) => ({
        id: building.id,
        label: building.label,
        polygonM: building.polygonM,
        boundingBoxM: toBoundingBoxM(building),
        heightM: building.heightM,
        provenance: building.provenance,
    }));

    return {
        siteName: scene.name,
        buildings,
        powerLines: scene.powerLines,
        noGoZones: scene.noGoZones,
        road: scene.road,
    };
}
