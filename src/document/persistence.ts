/**
 * B3: Document persistence (save / load) for Crane Planner v2.
 *
 * Ensures project documents serialize to JSON and deserialize back with
 * identical data (supporting S4 round-trip acceptance) while validating schema
 * versions, mandatory planning disclaimer, metre units, provenance/citation
 * metadata, and finite numbers.
 *
 * Note on lift-state snapshots (`towerLift`, `mobileLift`):
 * Per `architecture.md` (open decision: B3/B5 integration), these optional
 * document snapshot shapes are PROVISIONAL until signed off by the B5, B4/T10,
 * and M8 owners.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import {
    hasSceneObject,
    type BuildingKind,
    type DataProvenance,
    type HeightSource,
    type OversailRule,
    type SiteScene,
} from "../scene/sceneModel";
import { PLANNING_DISCLAIMER, WORLD_LENGTH_UNIT, type Point2DM } from "../scene/units";
import { cloneAndFreeze } from "./utils";

export const DOCUMENT_SCHEMA_VERSION = "1.0" as const;

/**
 * PROVISIONAL snapshot shape for tower crane inputs (subject to B5/T10 owner sign-off
 * per `architecture.md`).
 */
export interface ProvisionalTowerLiftSnapshot {
    readonly provisional?: true;
    readonly craneId: string;
    readonly jibM: number;
    readonly positionM: Point2DM;
    readonly loadT: number;
    readonly radiusM: number;
    readonly windKmh: number | null;
    readonly powerLineClearanceM: number | null;
}

/**
 * PROVISIONAL snapshot shape for mobile crane outrigger & ground-bearing inputs
 * (subject to B5/M8 owner sign-off per `architecture.md`).
 */
export interface ProvisionalMobileLiftSnapshot {
    readonly provisional?: true;
    readonly center: Point2DM;
    readonly lengthSpread: number;
    readonly widthSpread: number;
    readonly headingRad: number;
    readonly totalWeight: number;
    readonly eccentricityX: number;
    readonly eccentricityY: number;
    readonly padAreaM2: number;
    readonly allowableBearingTM2: number;
}

/** Alias retained for compatibility; marks the provisional B3/B5 tower snapshot. */
export type TowerLiftDocumentState = ProvisionalTowerLiftSnapshot;
/** Alias retained for compatibility; marks the provisional B3/B5 mobile snapshot. */
export type MobileLiftDocumentState = ProvisionalMobileLiftSnapshot;

export type DocumentMetadataValue = string | number | boolean | null;

export interface PlanningDocument {
    readonly schemaVersion: typeof DOCUMENT_SCHEMA_VERSION;
    readonly disclaimer: typeof PLANNING_DISCLAIMER;
    readonly savedAt: string;
    readonly scene: SiteScene | null;
    readonly selectedId?: string | null;
    readonly towerLift?: ProvisionalTowerLiftSnapshot;
    readonly mobileLift?: ProvisionalMobileLiftSnapshot;
    readonly metadata?: Readonly<Record<string, DocumentMetadataValue>>;
}

export interface CreatePlanningDocumentInput {
    readonly scene: SiteScene | null;
    readonly savedAt?: string;
    readonly selectedId?: string | null;
    readonly towerLift?: ProvisionalTowerLiftSnapshot;
    readonly mobileLift?: ProvisionalMobileLiftSnapshot;
    readonly metadata?: Readonly<Record<string, DocumentMetadataValue>>;
}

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

const ISO_TIMESTAMP_REGEX =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const DOCUMENT_KEYS = new Set([
    "schemaVersion",
    "disclaimer",
    "savedAt",
    "scene",
    "selectedId",
    "towerLift",
    "mobileLift",
    "metadata",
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
const TOWER_LIFT_KEYS = new Set([
    "provisional",
    "craneId",
    "jibM",
    "positionM",
    "loadT",
    "radiusM",
    "windKmh",
    "powerLineClearanceM",
]);
const MOBILE_LIFT_KEYS = new Set([
    "provisional",
    "center",
    "lengthSpread",
    "widthSpread",
    "headingRad",
    "totalWeight",
    "eccentricityX",
    "eccentricityY",
    "padAreaM2",
    "allowableBearingTM2",
]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value) as object | null;
    return proto === Object.prototype || proto === null;
}

function assertRecord(name: string, value: unknown): asserts value is Record<string, unknown> {
    if (!isPlainObject(value)) {
        throw new RangeError(`${name} must be a plain object.`);
    }
}

function assertAllowedKeys(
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

function assertString(name: string, value: unknown): asserts value is string {
    if (typeof value !== "string") {
        throw new RangeError(`${name} must be a string.`);
    }
}

function assertNonEmptyString(name: string, value: unknown): asserts value is string {
    assertString(name, value);
    if (value.trim().length === 0) {
        throw new RangeError(`${name} must be a non-empty string.`);
    }
}

function assertFiniteNumber(name: string, value: unknown): asserts value is number {
    if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertPositiveNumber(name: string, value: unknown): asserts value is number {
    assertFiniteNumber(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than 0.`);
    }
}

function assertNonNegativeNumber(name: string, value: unknown): asserts value is number {
    assertFiniteNumber(name, value);
    if (value < 0) {
        throw new RangeError(`${name} must be 0 or greater.`);
    }
}

function assertNullableFiniteNumber(name: string, value: unknown): asserts value is number | null {
    if (value !== null) {
        assertFiniteNumber(name, value);
    }
}

function assertNullableNonNegativeNumber(
    name: string,
    value: unknown,
): asserts value is number | null {
    if (value !== null) {
        assertNonNegativeNumber(name, value);
    }
}

function assertNullablePositiveNumber(
    name: string,
    value: unknown,
): asserts value is number | null {
    if (value !== null) {
        assertPositiveNumber(name, value);
    }
}

function assertEnum<T extends string>(
    name: string,
    value: unknown,
    allowed: ReadonlySet<T>,
): asserts value is T {
    if (typeof value !== "string" || !allowed.has(value as T)) {
        throw new RangeError(
            `${name} must be one of: ${Array.from(allowed).join(", ")}.`,
        );
    }
}

function assertPoint2D(name: string, value: unknown): asserts value is Point2DM {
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

function validateSiteScene(scene: unknown): asserts scene is SiteScene {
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
    assertString("scene.name", scene.name);
    assertNullableFiniteNumber("scene.insunitsCode", scene.insunitsCode);
    assertString("scene.origin", scene.origin);

    if (!Array.isArray(scene.warnings) || scene.warnings.some((w) => typeof w !== "string")) {
        throw new RangeError("scene.warnings must be an array of strings.");
    }

    assertRecord("scene.boundary", scene.boundary);
    assertAllowedKeys("scene.boundary", scene.boundary, BOUNDARY_KEYS);
    assertString("scene.boundary.layer", scene.boundary.layer);
    assertNonNegativeNumber("scene.boundary.widthM", scene.boundary.widthM);
    assertNonNegativeNumber("scene.boundary.depthM", scene.boundary.depthM);
    assertNullableNonNegativeNumber("scene.boundary.neCornerArcRadiusM", scene.boundary.neCornerArcRadiusM);
    assertNonNegativeNumber("scene.boundary.areaM2", scene.boundary.areaM2);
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
        assertNullableNonNegativeNumber(`${prefix}.heightM`, building.heightM);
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
        assertNullableNonNegativeNumber(`${prefix}.voltageKv`, line.voltageKv);
        assertNullablePositiveNumber(`${prefix}.clearanceM`, line.clearanceM);
        assertEnum(`${prefix}.provenance`, line.provenance, VALID_PROVENANCES);
        assertNonEmptyString(`${prefix}.citation`, line.citation);
    });
}

function validateTowerLiftState(value: unknown): asserts value is ProvisionalTowerLiftSnapshot {
    assertRecord("towerLift", value);
    assertAllowedKeys("towerLift", value, TOWER_LIFT_KEYS);
    if (value.provisional !== undefined && value.provisional !== true) {
        throw new RangeError("towerLift.provisional must be true when provided.");
    }
    assertNonEmptyString("towerLift.craneId", value.craneId);
    assertPositiveNumber("towerLift.jibM", value.jibM);
    assertPoint2D("towerLift.positionM", value.positionM);
    assertNonNegativeNumber("towerLift.loadT", value.loadT);
    assertNonNegativeNumber("towerLift.radiusM", value.radiusM);
    assertNullableNonNegativeNumber("towerLift.windKmh", value.windKmh);
    assertNullablePositiveNumber("towerLift.powerLineClearanceM", value.powerLineClearanceM);
}

function validateMobileLiftState(value: unknown): asserts value is ProvisionalMobileLiftSnapshot {
    assertRecord("mobileLift", value);
    assertAllowedKeys("mobileLift", value, MOBILE_LIFT_KEYS);
    if (value.provisional !== undefined && value.provisional !== true) {
        throw new RangeError("mobileLift.provisional must be true when provided.");
    }
    assertPoint2D("mobileLift.center", value.center);
    assertPositiveNumber("mobileLift.lengthSpread", value.lengthSpread);
    assertPositiveNumber("mobileLift.widthSpread", value.widthSpread);
    assertFiniteNumber("mobileLift.headingRad", value.headingRad);
    assertNonNegativeNumber("mobileLift.totalWeight", value.totalWeight);
    assertFiniteNumber("mobileLift.eccentricityX", value.eccentricityX);
    assertFiniteNumber("mobileLift.eccentricityY", value.eccentricityY);
    assertPositiveNumber("mobileLift.padAreaM2", value.padAreaM2);
    assertPositiveNumber("mobileLift.allowableBearingTM2", value.allowableBearingTM2);
}

function validateMetadata(
    value: unknown,
): asserts value is Readonly<Record<string, DocumentMetadataValue>> {
    assertRecord("metadata", value);
    for (const [key, entry] of Object.entries(value)) {
        const valid =
            entry === null ||
            typeof entry === "string" ||
            typeof entry === "boolean" ||
            (typeof entry === "number" && Number.isFinite(entry));
        if (!valid) {
            throw new RangeError(`metadata.${key} must be a string, finite number, boolean, or null.`);
        }
    }
}

function assertIsoTimestamp(name: string, value: unknown): asserts value is string {
    assertNonEmptyString(name, value);
    if (!ISO_TIMESTAMP_REGEX.test(value) || Number.isNaN(Date.parse(value))) {
        throw new RangeError(`${name} must be a valid ISO-8601 timestamp.`);
    }
}

function validatePlanningDocument(raw: unknown): asserts raw is PlanningDocument {
    assertRecord("document", raw);
    assertAllowedKeys("document", raw, DOCUMENT_KEYS);

    if (raw.schemaVersion !== DOCUMENT_SCHEMA_VERSION) {
        throw new RangeError(
            `Unsupported document schemaVersion: ${String(raw.schemaVersion)}.`,
        );
    }
    if (raw.disclaimer !== PLANNING_DISCLAIMER) {
        throw new RangeError("Document disclaimer does not match mandatory planning disclaimer.");
    }
    assertIsoTimestamp("document.savedAt", raw.savedAt);

    if (raw.scene !== null) {
        validateSiteScene(raw.scene);
    }
    if (raw.selectedId !== undefined && raw.selectedId !== null) {
        assertNonEmptyString("document.selectedId", raw.selectedId);
        if (raw.scene === null) {
            throw new RangeError("document.selectedId must be null when document.scene is null.");
        }
        if (!hasSceneObject(raw.scene, raw.selectedId)) {
            throw new RangeError(
                `document.selectedId ("${raw.selectedId}") does not exist in document.scene.`,
            );
        }
    }
    if (raw.towerLift !== undefined) {
        validateTowerLiftState(raw.towerLift);
    }
    if (raw.mobileLift !== undefined) {
        validateMobileLiftState(raw.mobileLift);
    }
    if (raw.metadata !== undefined) {
        validateMetadata(raw.metadata);
    }
}

/**
 * Creates a validated, immutable PlanningDocument snapshot ready for saving.
 * Normalizes `-0` to `+0` and omits `undefined` optional fields so JSON
 * round-trips produce identical data.
 *
 * @throws RangeError if any scene, lift state, or metadata field is invalid.
 */
export function createPlanningDocument(input: CreatePlanningDocumentInput): PlanningDocument {
    const doc: Record<string, unknown> = {
        schemaVersion: DOCUMENT_SCHEMA_VERSION,
        disclaimer: PLANNING_DISCLAIMER,
        savedAt: input.savedAt ?? new Date().toISOString(),
        scene: input.scene === null ? null : input.scene,
    };

    if (input.selectedId !== undefined) {
        doc.selectedId = input.selectedId;
    }
    if (input.towerLift !== undefined) {
        doc.towerLift = input.towerLift;
    }
    if (input.mobileLift !== undefined) {
        doc.mobileLift = input.mobileLift;
    }
    if (input.metadata !== undefined) {
        doc.metadata = input.metadata;
    }

    validatePlanningDocument(doc);
    return cloneAndFreeze(doc as unknown as PlanningDocument);
}

/**
 * Serializes a PlanningDocument to formatted JSON after validating its structure.
 *
 * @throws RangeError if the document fails schema or numeric validation.
 */
export function serializeDocument(doc: PlanningDocument): string {
    validatePlanningDocument(doc);
    return JSON.stringify(cloneAndFreeze(doc), null, 2);
}

/**
 * Parses and validates a saved JSON project string, returning an immutable PlanningDocument.
 *
 * @throws RangeError if JSON is invalid or fails schema/disclaimer/unit/finite-number checks.
 */
export function deserializeDocument(json: string): PlanningDocument {
    if (typeof json !== "string" || json.trim().length === 0) {
        throw new RangeError("Document JSON must be a non-empty string.");
    }
    let parsed: unknown;
    try {
        parsed = JSON.parse(json) as unknown;
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new RangeError(`Invalid document JSON: ${message}`);
    }
    validatePlanningDocument(parsed);
    return cloneAndFreeze(parsed);
}
