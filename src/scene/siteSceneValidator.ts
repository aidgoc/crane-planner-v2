import {
    type BuildingKind,
    type DataProvenance,
    type HeightSource,
    type OversailRule,
    type SiteScene,
} from "./sceneModel";
import { PLANNING_DISCLAIMER, WORLD_LENGTH_UNIT, type Point2DM } from "./units";

const VALID_PROVENANCES: ReadonlySet<DataProvenance> = new Set([
    "INDICATIVE",
    "SOURCED",
    "UNKNOWN",
]);
const VALID_BUILDING_KINDS: ReadonlySet<BuildingKind> = new Set([
    "proposed",
    "temp_works",
    "neighbour",
]);
const VALID_HEIGHT_SOURCES: ReadonlySet<HeightSource> = new Set([
    "dxf_label",
    "override",
    "json",
    "unknown",
]);
const VALID_OVERSAIL_RULES: ReadonlySet<OversailRule> = new Set([
    "no_oversail",
    "oversail_by_permission",
]);

const SITE_SCENE_KEYS = new Set([
    "schemaVersion",
    "name",
    "disclaimer",
    "units",
    "insunitsCode",
    "origin",
    "warnings",
    "boundary",
    "buildings",
    "supplyZones",
    "noGoZones",
    "road",
    "powerLines",
]);

const BOUNDARY_KEYS = new Set([
    "layer",
    "widthM",
    "depthM",
    "neCornerArcRadiusM",
    "elements",
    "closedPolygonM",
    "areaM2",
]);

const POINT_KEYS = new Set(["x", "y"]);
const LINE_ELEMENT_KEYS = new Set(["type", "start", "end"]);
const ARC_ELEMENT_KEYS = new Set(["type", "center", "radiusM", "startAngleRad", "endAngleRad"]);
const BUILDING_KEYS = new Set([
    "id",
    "label",
    "layer",
    "kind",
    "polygonM",
    "heightM",
    "heightSource",
    "provenance",
    "citation",
    "oversailRule",
]);
const SUPPLY_ZONE_KEYS = new Set(["id", "label", "layer", "polygonM"]);
const NO_GO_ZONE_KEYS = new Set(["id", "label", "centerM", "radiusM", "provenance", "citation"]);
const ROAD_KEYS = new Set(["layer", "yFromM", "yToM", "note"]);
const POWER_LINE_KEYS = new Set([
    "layer",
    "xM",
    "poleCentersM",
    "voltageKv",
    "clearanceM",
    "provenance",
    "citation",
]);

export function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value) as object | null;
    return proto === Object.prototype || proto === null;
}

export function assertRecord(name: string, value: unknown): asserts value is Record<string, unknown> {
    if (!isPlainObject(value)) {
        throw new RangeError(`${name} must be a plain object.`);
    }
}

export function assertAllowedKeys(
    name: string,
    record: Record<string, unknown>,
    allowed: ReadonlySet<string>,
): void {
    for (const key of Object.keys(record)) {
        if (!allowed.has(key)) {
            throw new RangeError(`${name} contains unexpected field "${key}".`);
        }
    }
}

export function assertString(name: string, value: unknown): asserts value is string {
    if (typeof value !== "string") {
        throw new RangeError(`${name} must be a string.`);
    }
}

export function assertNonEmptyString(name: string, value: unknown): asserts value is string {
    assertString(name, value);
    if (value.trim().length === 0) {
        throw new RangeError(`${name} must be a non-empty string.`);
    }
}

export function assertFiniteNumber(name: string, value: unknown): asserts value is number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

export function assertPositiveNumber(name: string, value: unknown): asserts value is number {
    assertFiniteNumber(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than 0.`);
    }
}

export function assertNonNegativeNumber(name: string, value: unknown): asserts value is number {
    assertFiniteNumber(name, value);
    if (value < 0) {
        throw new RangeError(`${name} must be 0 or greater.`);
    }
}

export function assertNullableFiniteNumber(
    name: string,
    value: unknown,
): asserts value is number | null {
    if (value !== null) {
        assertFiniteNumber(name, value);
    }
}

export function assertNullablePositiveNumber(
    name: string,
    value: unknown,
): asserts value is number | null {
    if (value !== null) {
        assertPositiveNumber(name, value);
    }
}

export function assertEnum<T extends string>(
    name: string,
    value: unknown,
    allowed: ReadonlySet<T>,
): asserts value is T {
    if (typeof value !== "string" || !allowed.has(value as T)) {
        throw new RangeError(`${name} must be one of: ${Array.from(allowed).join(", ")}.`);
    }
}

export function assertPoint2D(name: string, value: unknown): asserts value is Point2DM {
    assertRecord(name, value);
    assertAllowedKeys(name, value, POINT_KEYS);
    assertFiniteNumber(`${name}.x`, value.x);
    assertFiniteNumber(`${name}.y`, value.y);
}

function assertPointArray(name: string, value: unknown, minLength: number): void {
    if (!Array.isArray(value) || value.length < minLength) {
        throw new RangeError(`${name} must be an array with at least ${minLength} points.`);
    }
    value.forEach((pt, index) => {
        assertPoint2D(`${name}[${index}]`, pt);
    });
}

function validateBoundaryElement(name: string, element: unknown): void {
    assertRecord(name, element);
    if (element.type === "line") {
        assertAllowedKeys(name, element, LINE_ELEMENT_KEYS);
        assertPoint2D(`${name}.start`, element.start);
        assertPoint2D(`${name}.end`, element.end);
        return;
    }
    if (element.type === "arc") {
        assertAllowedKeys(name, element, ARC_ELEMENT_KEYS);
        assertPoint2D(`${name}.center`, element.center);
        assertPositiveNumber(`${name}.radiusM`, element.radiusM);
        assertFiniteNumber(`${name}.startAngleRad`, element.startAngleRad);
        assertFiniteNumber(`${name}.endAngleRad`, element.endAngleRad);
        return;
    }
    throw new RangeError(`${name}.type must be "line" or "arc".`);
}

/**
 * Canonical B2 `SiteScene` validator shared by B3 document persistence and S4 site persistence.
 * Enforces exact schema version, exact disclaimer, metre units, positive geometry,
 * nullable unknown heights, key-id matching, and strict allowed-key checking.
 */
export function validateSiteScene(scene: unknown): asserts scene is SiteScene {
    assertRecord("scene", scene);
    assertAllowedKeys("scene", scene, SITE_SCENE_KEYS);

    if (scene.schemaVersion !== "2.0") {
        throw new RangeError(`Unsupported site scene schemaVersion: ${String(scene.schemaVersion)}.`);
    }
    if (scene.disclaimer !== PLANNING_DISCLAIMER) {
        throw new RangeError("scene.disclaimer does not match mandatory planning disclaimer.");
    }
    if (scene.units !== WORLD_LENGTH_UNIT) {
        throw new RangeError(`Unsupported site scene units: ${String(scene.units)}.`);
    }
    assertNonEmptyString("scene.name", scene.name);
    assertNullableFiniteNumber("scene.insunitsCode", scene.insunitsCode);
    assertString("scene.origin", scene.origin);

    if (!Array.isArray(scene.warnings) || scene.warnings.some((w) => typeof w !== "string")) {
        throw new RangeError("scene.warnings must be an array of strings.");
    }

    assertRecord("scene.boundary", scene.boundary);
    assertAllowedKeys("scene.boundary", scene.boundary, BOUNDARY_KEYS);
    assertString("scene.boundary.layer", scene.boundary.layer);
    assertPositiveNumber("scene.boundary.widthM", scene.boundary.widthM);
    assertPositiveNumber("scene.boundary.depthM", scene.boundary.depthM);
    assertNullablePositiveNumber(
        "scene.boundary.neCornerArcRadiusM",
        scene.boundary.neCornerArcRadiusM,
    );
    assertPositiveNumber("scene.boundary.areaM2", scene.boundary.areaM2);
    if (!Array.isArray(scene.boundary.elements)) {
        throw new RangeError("scene.boundary.elements must be an array.");
    }
    scene.boundary.elements.forEach((element, index) => {
        validateBoundaryElement(`scene.boundary.elements[${index}]`, element);
    });
    assertPointArray("scene.boundary.closedPolygonM", scene.boundary.closedPolygonM, 3);

    assertRecord("scene.buildings", scene.buildings);
    for (const [key, building] of Object.entries(scene.buildings)) {
        const prefix = `scene.buildings.${key}`;
        assertRecord(prefix, building);
        assertAllowedKeys(prefix, building, BUILDING_KEYS);
        assertNonEmptyString(`${prefix}.id`, building.id);
        if (building.id !== key) {
            throw new RangeError(`${prefix}.id ("${building.id}") must match map key "${key}".`);
        }
        assertString(`${prefix}.label`, building.label);
        assertString(`${prefix}.layer`, building.layer);
        assertEnum(`${prefix}.kind`, building.kind, VALID_BUILDING_KINDS);
        assertPointArray(`${prefix}.polygonM`, building.polygonM, 3);
        assertNullablePositiveNumber(`${prefix}.heightM`, building.heightM);
        assertEnum(`${prefix}.heightSource`, building.heightSource, VALID_HEIGHT_SOURCES);
        assertEnum(`${prefix}.provenance`, building.provenance, VALID_PROVENANCES);
        assertNonEmptyString(`${prefix}.citation`, building.citation);
        if (building.oversailRule !== undefined) {
            assertEnum(`${prefix}.oversailRule`, building.oversailRule, VALID_OVERSAIL_RULES);
        }
    }

    assertRecord("scene.supplyZones", scene.supplyZones);
    for (const [key, zone] of Object.entries(scene.supplyZones)) {
        const prefix = `scene.supplyZones.${key}`;
        assertRecord(prefix, zone);
        assertAllowedKeys(prefix, zone, SUPPLY_ZONE_KEYS);
        assertNonEmptyString(`${prefix}.id`, zone.id);
        if (zone.id !== key) {
            throw new RangeError(`${prefix}.id ("${zone.id}") must match map key "${key}".`);
        }
        assertString(`${prefix}.label`, zone.label);
        assertString(`${prefix}.layer`, zone.layer);
        assertPointArray(`${prefix}.polygonM`, zone.polygonM, 3);
    }

    if (!Array.isArray(scene.noGoZones)) {
        throw new RangeError("scene.noGoZones must be an array.");
    }
    scene.noGoZones.forEach((zone, index) => {
        const prefix = `scene.noGoZones[${index}]`;
        assertRecord(prefix, zone);
        assertAllowedKeys(prefix, zone, NO_GO_ZONE_KEYS);
        assertNonEmptyString(`${prefix}.id`, zone.id);
        assertString(`${prefix}.label`, zone.label);
        assertPoint2D(`${prefix}.centerM`, zone.centerM);
        assertPositiveNumber(`${prefix}.radiusM`, zone.radiusM);
        assertEnum(`${prefix}.provenance`, zone.provenance, VALID_PROVENANCES);
        assertNonEmptyString(`${prefix}.citation`, zone.citation);
    });

    if (scene.road !== null) {
        assertRecord("scene.road", scene.road);
        assertAllowedKeys("scene.road", scene.road, ROAD_KEYS);
        assertString("scene.road.layer", scene.road.layer);
        assertFiniteNumber("scene.road.yFromM", scene.road.yFromM);
        assertFiniteNumber("scene.road.yToM", scene.road.yToM);
        assertString("scene.road.note", scene.road.note);
    }

    if (!Array.isArray(scene.powerLines)) {
        throw new RangeError("scene.powerLines must be an array.");
    }
    scene.powerLines.forEach((line, index) => {
        const prefix = `scene.powerLines[${index}]`;
        assertRecord(prefix, line);
        assertAllowedKeys(prefix, line, POWER_LINE_KEYS);
        assertString(`${prefix}.layer`, line.layer);
        assertFiniteNumber(`${prefix}.xM`, line.xM);
        assertPointArray(`${prefix}.poleCentersM`, line.poleCentersM, 0);
        assertNullablePositiveNumber(`${prefix}.voltageKv`, line.voltageKv);
        assertNullablePositiveNumber(`${prefix}.clearanceM`, line.clearanceM);
        assertEnum(`${prefix}.provenance`, line.provenance, VALID_PROVENANCES);
        assertNonEmptyString(`${prefix}.citation`, line.citation);
    });
}
