import type {
    BoundaryElement2DM,
    BuildingModel,
    NoGoZoneModel,
    PowerLineHazardModel,
    SiteScene,
    SupplyZoneModel,
} from "../scene/sceneModel";
import { PLANNING_DISCLAIMER, type Point2DM, WORLD_LENGTH_UNIT } from "../scene/units";

export type SiteScenePersistenceResult<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: string };

const BUILDING_KINDS = new Set(["proposed", "temp_works", "neighbour"]);
const HEIGHT_SOURCES = new Set(["dxf_label", "override", "json", "unknown"]);
const PROVENANCES = new Set(["INDICATIVE", "SOURCED", "UNKNOWN"]);
const OVERSAIL_RULES = new Set(["no_oversail", "oversail_by_permission"]);

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNum(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function isPoint2D(value: unknown): value is Point2DM {
    return isRecord(value) && isFiniteNum(value.x) && isFiniteNum(value.y);
}

function isPointList(value: unknown, minLen: number): value is readonly Point2DM[] {
    return Array.isArray(value) && value.length >= minLen && value.every(isPoint2D);
}

function validateBoundaryElement(el: unknown): el is BoundaryElement2DM {
    if (!isRecord(el)) return false;
    if (el.type === "line") {
        return isPoint2D(el.start) && isPoint2D(el.end);
    }
    if (el.type === "arc") {
        return (
            isPoint2D(el.center) &&
            isFiniteNum(el.radiusM) &&
            el.radiusM > 0 &&
            isFiniteNum(el.startAngleRad) &&
            isFiniteNum(el.endAngleRad)
        );
    }
    return false;
}

function validateBuilding(id: string, value: unknown): string | null {
    if (!isRecord(value)) return `Building "${id}" must be an object.`;
    if (typeof value.id !== "string" || value.id.length === 0) return `Building "${id}" has invalid id.`;
    if (typeof value.label !== "string") return `Building "${id}" has invalid label.`;
    if (typeof value.layer !== "string") return `Building "${id}" has invalid layer.`;
    if (typeof value.kind !== "string" || !BUILDING_KINDS.has(value.kind)) {
        return `Building "${id}" has invalid kind.`;
    }
    if (!isPointList(value.polygonM, 3)) {
        return `Building "${id}" must have a valid polygonM with at least 3 finite points.`;
    }
    if (value.heightM !== null && (!isFiniteNum(value.heightM) || value.heightM <= 0)) {
        return `Building "${id}" heightM must be a positive finite number or null (got ${String(value.heightM)}).`;
    }
    if (typeof value.heightSource !== "string" || !HEIGHT_SOURCES.has(value.heightSource)) {
        return `Building "${id}" has invalid heightSource.`;
    }
    if (typeof value.provenance !== "string" || !PROVENANCES.has(value.provenance)) {
        return `Building "${id}" has invalid provenance.`;
    }
    if (typeof value.citation !== "string" || value.citation.trim().length === 0) {
        return `Building "${id}" must include citation text.`;
    }
    if (
        value.oversailRule !== undefined &&
        (typeof value.oversailRule !== "string" || !OVERSAIL_RULES.has(value.oversailRule))
    ) {
        return `Building "${id}" has invalid oversailRule.`;
    }
    return null;
}

function validateSupplyZone(id: string, value: unknown): string | null {
    if (!isRecord(value)) return `Supply zone "${id}" must be an object.`;
    if (typeof value.id !== "string" || typeof value.label !== "string" || typeof value.layer !== "string") {
        return `Supply zone "${id}" has invalid metadata.`;
    }
    if (!isPointList(value.polygonM, 3)) {
        return `Supply zone "${id}" must have at least 3 finite points.`;
    }
    return null;
}

function validateNoGoZone(value: unknown, index: number): string | null {
    if (!isRecord(value)) return `noGoZones[${index}] must be an object.`;
    if (typeof value.id !== "string" || typeof value.label !== "string") {
        return `noGoZones[${index}] has invalid id or label.`;
    }
    if (!isPoint2D(value.centerM) || !isFiniteNum(value.radiusM) || value.radiusM <= 0) {
        return `noGoZones[${index}] must have finite centerM and positive radiusM.`;
    }
    if (typeof value.provenance !== "string" || !PROVENANCES.has(value.provenance) || typeof value.citation !== "string") {
        return `noGoZones[${index}] has invalid provenance or citation.`;
    }
    return null;
}

function validatePowerLine(value: unknown, index: number): string | null {
    if (!isRecord(value)) return `powerLines[${index}] must be an object.`;
    if (typeof value.layer !== "string" || !isFiniteNum(value.xM)) {
        return `powerLines[${index}] must have finite xM and layer.`;
    }
    if (!Array.isArray(value.poleCentersM) || !value.poleCentersM.every(isPoint2D)) {
        return `powerLines[${index}] poleCentersM must contain finite points.`;
    }
    if (value.voltageKv !== null && (!isFiniteNum(value.voltageKv) || value.voltageKv <= 0)) {
        return `powerLines[${index}] voltageKv must be null or positive finite number.`;
    }
    if (value.clearanceM !== null && (!isFiniteNum(value.clearanceM) || value.clearanceM <= 0)) {
        return `powerLines[${index}] clearanceM must be null or positive finite number.`;
    }
    if (typeof value.provenance !== "string" || !PROVENANCES.has(value.provenance) || typeof value.citation !== "string") {
        return `powerLines[${index}] has invalid provenance or citation.`;
    }
    return null;
}

/**
 * Validates an untrusted object against the B2 `SiteScene` v2.0 contract.
 * Rejects missing disclaimers, non-metre units, null/undefined geometry,
 * non-finite numbers (`NaN`, `Infinity`, JSON `1e999`), and negative heights.
 */
export function validateSiteScene(data: unknown): SiteScenePersistenceResult<SiteScene> {
    if (!isRecord(data)) {
        return { ok: false, error: "Site project JSON must be an object." };
    }
    if (data.schemaVersion !== "2.0") {
        return { ok: false, error: `Unsupported schemaVersion: expected "2.0", got ${String(data.schemaVersion)}.` };
    }
    if (typeof data.name !== "string" || data.name.trim().length === 0) {
        return { ok: false, error: "Project name must be a non-empty string." };
    }
    if (typeof data.disclaimer !== "string" || !data.disclaimer.includes(PLANNING_DISCLAIMER)) {
        return { ok: false, error: `Missing mandatory disclaimer "${PLANNING_DISCLAIMER}".` };
    }
    if (data.units !== WORLD_LENGTH_UNIT) {
        return { ok: false, error: `Invalid units: expected "${WORLD_LENGTH_UNIT}".` };
    }
    if (data.insunitsCode !== null && !isFiniteNum(data.insunitsCode)) {
        return { ok: false, error: "insunitsCode must be a finite number or null." };
    }
    if (typeof data.origin !== "string") {
        return { ok: false, error: "origin must be a string." };
    }
    if (!Array.isArray(data.warnings) || !data.warnings.every((w) => typeof w === "string")) {
        return { ok: false, error: "warnings must be an array of strings." };
    }

    if (!isRecord(data.boundary)) {
        return { ok: false, error: "boundary must be an object." };
    }
    const boundary = data.boundary;
    if (
        typeof boundary.layer !== "string" ||
        !isFiniteNum(boundary.widthM) ||
        boundary.widthM <= 0 ||
        !isFiniteNum(boundary.depthM) ||
        boundary.depthM <= 0 ||
        !isFiniteNum(boundary.areaM2) ||
        boundary.areaM2 <= 0
    ) {
        return { ok: false, error: "boundary dimensions and areaM2 must be finite positive numbers." };
    }
    if (
        boundary.neCornerArcRadiusM !== null &&
        (!isFiniteNum(boundary.neCornerArcRadiusM) || boundary.neCornerArcRadiusM <= 0)
    ) {
        return { ok: false, error: "boundary.neCornerArcRadiusM must be null or a positive finite number." };
    }
    if (!Array.isArray(boundary.elements) || !boundary.elements.every(validateBoundaryElement)) {
        return { ok: false, error: "boundary.elements contains invalid elements." };
    }
    if (!isPointList(boundary.closedPolygonM, 3)) {
        return { ok: false, error: "boundary.closedPolygonM must contain at least 3 finite points." };
    }

    if (!isRecord(data.buildings)) {
        return { ok: false, error: "buildings must be a record of BuildingModel." };
    }
    for (const [id, b] of Object.entries(data.buildings)) {
        const err = validateBuilding(id, b);
        if (err) return { ok: false, error: err };
    }

    if (!isRecord(data.supplyZones)) {
        return { ok: false, error: "supplyZones must be a record of SupplyZoneModel." };
    }
    for (const [id, z] of Object.entries(data.supplyZones)) {
        const err = validateSupplyZone(id, z);
        if (err) return { ok: false, error: err };
    }

    if (!Array.isArray(data.noGoZones)) {
        return { ok: false, error: "noGoZones must be an array." };
    }
    for (let i = 0; i < data.noGoZones.length; i++) {
        const err = validateNoGoZone(data.noGoZones[i], i);
        if (err) return { ok: false, error: err };
    }

    if (data.road !== null) {
        if (
            !isRecord(data.road) ||
            typeof data.road.layer !== "string" ||
            !isFiniteNum(data.road.yFromM) ||
            !isFiniteNum(data.road.yToM) ||
            typeof data.road.note !== "string"
        ) {
            return { ok: false, error: "road must be null or a valid RoadCorridorModel." };
        }
    }

    if (!Array.isArray(data.powerLines)) {
        return { ok: false, error: "powerLines must be an array." };
    }
    for (let i = 0; i < data.powerLines.length; i++) {
        const err = validatePowerLine(data.powerLines[i], i);
        if (err) return { ok: false, error: err };
    }

    return {
        ok: true,
        value: structuredClone(data) as unknown as SiteScene & {
            readonly buildings: Readonly<Record<string, BuildingModel>>;
            readonly supplyZones: Readonly<Record<string, SupplyZoneModel>>;
            readonly noGoZones: readonly NoGoZoneModel[];
            readonly powerLines: readonly PowerLineHazardModel[];
        },
    };
}

/**
 * Serializes a validated `SiteScene` into formatted JSON (`S4`).
 */
export function saveSiteSceneJson(scene: SiteScene): string {
    const validated = validateSiteScene(scene);
    if (!validated.ok) {
        throw new Error(`Cannot save invalid SiteScene: ${validated.error}`);
    }
    return JSON.stringify(validated.value, null, 2);
}

/**
 * Parses and validates a `SiteScene` JSON string (`S4`).
 */
export function loadSiteSceneJson(jsonText: string): SiteScenePersistenceResult<SiteScene> {
    try {
        const parsed: unknown = JSON.parse(jsonText);
        return validateSiteScene(parsed);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, error: `JSON parse error: ${message}` };
    }
}
