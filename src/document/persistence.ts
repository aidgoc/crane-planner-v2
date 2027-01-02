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
    type SiteScene,
} from "../scene/sceneModel";
import {
    assertAllowedKeys,
    assertFiniteNumber,
    assertNonEmptyString,
    assertNonNegativeNumber,
    assertNullablePositiveNumber,
    assertPoint2D,
    assertPositiveNumber,
    assertRecord,
    validateSiteScene,
} from "../scene/siteSceneValidator";
import { PLANNING_DISCLAIMER, type Point2DM } from "../scene/units";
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
    readonly reeving?: "2-fall" | "4-fall";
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

const TOWER_LIFT_KEYS = new Set([
    "provisional",
    "craneId",
    "jibM",
    "positionM",
    "loadT",
    "radiusM",
    "windKmh",
    "powerLineClearanceM",
    "reeving",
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

function assertNullableNonNegativeNumber(
    name: string,
    value: unknown,
): asserts value is number | null {
    if (value !== null) {
        assertNonNegativeNumber(name, value);
    }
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
    if (
        value.reeving !== undefined &&
        value.reeving !== "2-fall" &&
        value.reeving !== "4-fall"
    ) {
        throw new RangeError(
            'towerLift.reeving must be either "2-fall" or "4-fall" when present.',
        );
    }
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
