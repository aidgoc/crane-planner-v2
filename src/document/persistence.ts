/**
 * B3: Document persistence (save / load) for Crane Planner v2.
 *
 * Ensures project documents serialize to JSON and deserialize back with
 * identical data (supporting S4 round-trip acceptance) while validating schema
 * versions, mandatory planning disclaimer, metre units, and finite numbers.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import type { SiteScene } from "../scene/sceneModel";
import { PLANNING_DISCLAIMER, WORLD_LENGTH_UNIT, type Point2DM } from "../scene/units";
import { cloneAndFreeze, deepFreeze } from "./utils";

export const DOCUMENT_SCHEMA_VERSION = "1.0" as const;

export interface TowerLiftDocumentState {
    readonly craneId: string;
    readonly jibM: number;
    readonly positionM: Point2DM;
    readonly loadT: number;
    readonly radiusM: number;
    readonly windKmh: number | null;
    readonly powerLineClearanceM: number | null;
}

export interface MobileLiftDocumentState {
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

export type DocumentMetadataValue = string | number | boolean | null;

export interface PlanningDocument {
    readonly schemaVersion: typeof DOCUMENT_SCHEMA_VERSION;
    readonly disclaimer: typeof PLANNING_DISCLAIMER;
    readonly savedAt: string;
    readonly scene: SiteScene | null;
    readonly towerLift?: TowerLiftDocumentState;
    readonly mobileLift?: MobileLiftDocumentState;
    readonly metadata?: Readonly<Record<string, DocumentMetadataValue>>;
}

export interface CreatePlanningDocumentInput {
    readonly scene: SiteScene | null;
    readonly savedAt?: string;
    readonly towerLift?: TowerLiftDocumentState;
    readonly mobileLift?: MobileLiftDocumentState;
    readonly metadata?: Readonly<Record<string, DocumentMetadataValue>>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertRecord(name: string, value: unknown): asserts value is Record<string, unknown> {
    if (!isPlainObject(value)) {
        throw new RangeError(`${name} must be an object.`);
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

function assertPoint2D(name: string, value: unknown): asserts value is Point2DM {
    assertRecord(name, value);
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

function validateSiteScene(scene: unknown): asserts scene is SiteScene {
    assertRecord("scene", scene);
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
    assertString("scene.boundary.layer", scene.boundary.layer);
    assertNonNegativeNumber("scene.boundary.widthM", scene.boundary.widthM);
    assertNonNegativeNumber("scene.boundary.depthM", scene.boundary.depthM);
    assertNullableFiniteNumber("scene.boundary.neCornerArcRadiusM", scene.boundary.neCornerArcRadiusM);
    assertNonNegativeNumber("scene.boundary.areaM2", scene.boundary.areaM2);
    if (!Array.isArray(scene.boundary.elements)) {
        throw new RangeError("scene.boundary.elements must be an array.");
    }
    assertPointArray("scene.boundary.closedPolygonM", scene.boundary.closedPolygonM, 3);

    assertRecord("scene.buildings", scene.buildings);
    for (const [key, building] of Object.entries(scene.buildings)) {
        assertRecord(`scene.buildings.${key}`, building);
        assertNonEmptyString(`scene.buildings.${key}.id`, building.id);
        assertString(`scene.buildings.${key}.label`, building.label);
        assertString(`scene.buildings.${key}.layer`, building.layer);
        assertPointArray(`scene.buildings.${key}.polygonM`, building.polygonM, 3);
        assertNullableFiniteNumber(`scene.buildings.${key}.heightM`, building.heightM);
    }

    assertRecord("scene.supplyZones", scene.supplyZones);
    for (const [key, zone] of Object.entries(scene.supplyZones)) {
        assertRecord(`scene.supplyZones.${key}`, zone);
        assertNonEmptyString(`scene.supplyZones.${key}.id`, zone.id);
        assertPointArray(`scene.supplyZones.${key}.polygonM`, zone.polygonM, 3);
    }

    if (!Array.isArray(scene.noGoZones)) {
        throw new RangeError("scene.noGoZones must be an array.");
    }
    scene.noGoZones.forEach((zone, index) => {
        assertRecord(`scene.noGoZones[${index}]`, zone);
        assertNonEmptyString(`scene.noGoZones[${index}].id`, zone.id);
        assertPoint2D(`scene.noGoZones[${index}].centerM`, zone.centerM);
        assertPositiveNumber(`scene.noGoZones[${index}].radiusM`, zone.radiusM);
    });

    if (scene.road !== null) {
        assertRecord("scene.road", scene.road);
        assertFiniteNumber("scene.road.yFromM", scene.road.yFromM);
        assertFiniteNumber("scene.road.yToM", scene.road.yToM);
    }

    if (!Array.isArray(scene.powerLines)) {
        throw new RangeError("scene.powerLines must be an array.");
    }
    scene.powerLines.forEach((line, index) => {
        assertRecord(`scene.powerLines[${index}]`, line);
        assertFiniteNumber(`scene.powerLines[${index}].xM`, line.xM);
        assertNullableFiniteNumber(`scene.powerLines[${index}].voltageKv`, line.voltageKv);
        assertNullableFiniteNumber(`scene.powerLines[${index}].clearanceM`, line.clearanceM);
    });
}

function validateTowerLiftState(value: unknown): asserts value is TowerLiftDocumentState {
    assertRecord("towerLift", value);
    assertNonEmptyString("towerLift.craneId", value.craneId);
    assertPositiveNumber("towerLift.jibM", value.jibM);
    assertPoint2D("towerLift.positionM", value.positionM);
    assertNonNegativeNumber("towerLift.loadT", value.loadT);
    assertNonNegativeNumber("towerLift.radiusM", value.radiusM);
    assertNullableFiniteNumber("towerLift.windKmh", value.windKmh);
    assertNullableFiniteNumber("towerLift.powerLineClearanceM", value.powerLineClearanceM);
}

function validateMobileLiftState(value: unknown): asserts value is MobileLiftDocumentState {
    assertRecord("mobileLift", value);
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

function validatePlanningDocument(raw: unknown): asserts raw is PlanningDocument {
    assertRecord("document", raw);
    if (raw.schemaVersion !== DOCUMENT_SCHEMA_VERSION) {
        throw new RangeError(
            `Unsupported document schemaVersion: ${String(raw.schemaVersion)}.`,
        );
    }
    if (raw.disclaimer !== PLANNING_DISCLAIMER) {
        throw new RangeError("Document disclaimer does not match mandatory planning disclaimer.");
    }
    assertNonEmptyString("document.savedAt", raw.savedAt);
    if (Number.isNaN(Date.parse(raw.savedAt))) {
        throw new RangeError("document.savedAt must be a valid ISO timestamp.");
    }

    if (raw.scene !== null) {
        validateSiteScene(raw.scene);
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
 *
 * @throws RangeError if any scene, lift state, or metadata field is invalid.
 */
export function createPlanningDocument(input: CreatePlanningDocumentInput): PlanningDocument {
    const doc: Record<string, unknown> = {
        schemaVersion: DOCUMENT_SCHEMA_VERSION,
        disclaimer: PLANNING_DISCLAIMER,
        savedAt: input.savedAt ?? new Date().toISOString(),
        scene: input.scene === null ? null : structuredClone(input.scene),
    };

    if (input.towerLift !== undefined) {
        doc.towerLift = structuredClone(input.towerLift);
    }
    if (input.mobileLift !== undefined) {
        doc.mobileLift = structuredClone(input.mobileLift);
    }
    if (input.metadata !== undefined) {
        doc.metadata = structuredClone(input.metadata);
    }

    validatePlanningDocument(doc);
    return deepFreeze(doc);
}

/**
 * Serializes a PlanningDocument to formatted JSON after validating its structure.
 *
 * @throws RangeError if the document fails schema or numeric validation.
 */
export function serializeDocument(doc: PlanningDocument): string {
    validatePlanningDocument(doc);
    return JSON.stringify(doc, null, 2);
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
