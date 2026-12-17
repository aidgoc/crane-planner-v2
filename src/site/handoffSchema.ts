import { PLANNING_DISCLAIMER, type Point2DM } from "../scene/units";

export const S8_HANDOFF_SCHEMA_VERSION = "1.0.0" as const;

export interface HandoffMassSource {
    readonly kind: "sourced" | "indicative" | "synthetic_example";
    readonly document: string;
    readonly page: number;
    readonly note?: string;
}

export interface HandoffLiftItem {
    readonly lift_id: string;
    readonly purpose: "tower_erection" | "tower_dismantling" | "site_lift";
    readonly component_name: string;
    readonly mass_t: number;
    readonly mass_basis: "payload_only" | "total_suspended";
    readonly mass_source: HandoffMassSource;
    /** Null means unknown rigging mass — consumers must report INCOMPLETE, never substitute 0. */
    readonly rigging_mass_t: number | null;
    readonly pick_xy_m: Point2DM;
    readonly set_xy_m: Point2DM;
}

export interface HandoffIssue {
    readonly severity: "info" | "warning" | "blocking";
    readonly code: string;
    readonly message: string;
    readonly field?: string;
}

export interface TowerToMobileHandoff {
    readonly schema_version: typeof S8_HANDOFF_SCHEMA_VERSION;
    readonly disclaimer: typeof PLANNING_DISCLAIMER;
    readonly handoff_id: string;
    readonly created_at: string;
    readonly units: {
        readonly length: "m";
        readonly mass: "t";
        readonly angle: "deg";
    };
    readonly coordinate_frame: {
        readonly id: string;
        readonly origin_description?: string;
        readonly x_axis: "east";
        readonly y_axis: "north";
        readonly z_axis: "up";
    };
    readonly site: {
        readonly site_id: string;
        readonly name: string;
    };
    readonly tower_crane: {
        readonly crane_id: string;
        readonly name: string;
        readonly jib_length_m: number;
        readonly mast_position_m: Point2DM;
    };
    readonly lifts: readonly HandoffLiftItem[];
    readonly issues: readonly HandoffIssue[];
}

export type HandoffValidationResult =
    | { readonly ok: true; readonly value: TowerToMobileHandoff }
    | { readonly ok: false; readonly errors: readonly string[] };

const PURPOSES = new Set(["tower_erection", "tower_dismantling", "site_lift"]);
const MASS_BASES = new Set(["payload_only", "total_suspended"]);
const SOURCE_KINDS = new Set(["sourced", "indicative", "synthetic_example"]);
const SEVERITIES = new Set(["info", "warning", "blocking"]);
const ISO_DATE_TIME_REGEX =
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

function isRecord(value: unknown): value is Record<string, unknown> {
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
        return false;
    }
    const proto = Object.getPrototypeOf(value) as object | null;
    return proto === Object.prototype || proto === null;
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function isPoint2D(value: unknown): value is Point2DM {
    if (!isRecord(value)) return false;
    for (const key of Object.keys(value)) {
        if (key !== "x" && key !== "y") return false;
    }
    return isFiniteNumber(value.x) && isFiniteNumber(value.y);
}

function isIsoDateTime(value: unknown): value is string {
    return typeof value === "string" && ISO_DATE_TIME_REGEX.test(value) && !Number.isNaN(Date.parse(value));
}

function checkAllowedKeys(
    record: Record<string, unknown>,
    allowed: readonly string[],
    path: string,
    errors: string[],
): void {
    const allowedSet = new Set(allowed);
    for (const key of Object.keys(record)) {
        if (!allowedSet.has(key)) {
            errors.push(`${path}: unexpected property "${key}".`);
        }
    }
}

export function validateTowerToMobileHandoff(data: unknown): HandoffValidationResult {
    const errors: string[] = [];
    if (!isRecord(data)) {
        return { ok: false, errors: ["Root handoff payload must be an object."] };
    }

    checkAllowedKeys(
        data,
        [
            "schema_version",
            "disclaimer",
            "handoff_id",
            "created_at",
            "units",
            "coordinate_frame",
            "site",
            "tower_crane",
            "lifts",
            "issues",
        ],
        "root",
        errors,
    );

    if (data.schema_version !== S8_HANDOFF_SCHEMA_VERSION) {
        errors.push(`schema_version must be "${S8_HANDOFF_SCHEMA_VERSION}".`);
    }
    if (data.disclaimer !== PLANNING_DISCLAIMER) {
        errors.push(`disclaimer must equal "${PLANNING_DISCLAIMER}".`);
    }
    if (!isNonEmptyString(data.handoff_id)) {
        errors.push("handoff_id must be a non-empty string.");
    }
    if (!isIsoDateTime(data.created_at)) {
        errors.push("created_at must be a valid RFC 3339 / ISO 8601 date-time string.");
    }

    if (!isRecord(data.units)) {
        errors.push("units must be an object.");
    } else {
        checkAllowedKeys(data.units, ["length", "mass", "angle"], "units", errors);
        if (data.units.length !== "m") errors.push('units.length must be "m".');
        if (data.units.mass !== "t") errors.push('units.mass must be "t".');
        if (data.units.angle !== "deg") errors.push('units.angle must be "deg".');
    }

    if (!isRecord(data.coordinate_frame)) {
        errors.push("coordinate_frame must be an object.");
    } else {
        checkAllowedKeys(
            data.coordinate_frame,
            ["id", "origin_description", "x_axis", "y_axis", "z_axis"],
            "coordinate_frame",
            errors,
        );
        if (!isNonEmptyString(data.coordinate_frame.id)) {
            errors.push("coordinate_frame.id must be a non-empty string.");
        }
        if (
            data.coordinate_frame.origin_description !== undefined &&
            !isNonEmptyString(data.coordinate_frame.origin_description)
        ) {
            errors.push("coordinate_frame.origin_description must be a non-empty string when provided.");
        }
        if (data.coordinate_frame.x_axis !== "east") errors.push('coordinate_frame.x_axis must be "east".');
        if (data.coordinate_frame.y_axis !== "north") errors.push('coordinate_frame.y_axis must be "north".');
        if (data.coordinate_frame.z_axis !== "up") errors.push('coordinate_frame.z_axis must be "up".');
    }

    if (!isRecord(data.site)) {
        errors.push("site must be an object.");
    } else {
        checkAllowedKeys(data.site, ["site_id", "name"], "site", errors);
        if (!isNonEmptyString(data.site.site_id)) errors.push("site.site_id must be a non-empty string.");
        if (!isNonEmptyString(data.site.name)) errors.push("site.name must be a non-empty string.");
    }

    if (!isRecord(data.tower_crane)) {
        errors.push("tower_crane must be an object.");
    } else {
        checkAllowedKeys(
            data.tower_crane,
            ["crane_id", "name", "jib_length_m", "mast_position_m"],
            "tower_crane",
            errors,
        );
        if (!isNonEmptyString(data.tower_crane.crane_id)) errors.push("tower_crane.crane_id must be non-empty.");
        if (!isNonEmptyString(data.tower_crane.name)) errors.push("tower_crane.name must be non-empty.");
        if (!isFiniteNumber(data.tower_crane.jib_length_m) || data.tower_crane.jib_length_m <= 0) {
            errors.push("tower_crane.jib_length_m must be a finite positive number.");
        }
        if (!isPoint2D(data.tower_crane.mast_position_m)) {
            errors.push("tower_crane.mast_position_m must have finite x and y.");
        }
    }

    if (!Array.isArray(data.lifts) || data.lifts.length === 0) {
        errors.push("lifts must be a non-empty array.");
    } else {
        data.lifts.forEach((rawLift, index) => {
            const prefix = `lifts[${index}]`;
            if (!isRecord(rawLift)) {
                errors.push(`${prefix} must be an object.`);
                return;
            }
            checkAllowedKeys(
                rawLift,
                [
                    "lift_id",
                    "purpose",
                    "component_name",
                    "mass_t",
                    "mass_basis",
                    "mass_source",
                    "rigging_mass_t",
                    "pick_xy_m",
                    "set_xy_m",
                ],
                prefix,
                errors,
            );
            if (!isNonEmptyString(rawLift.lift_id)) errors.push(`${prefix}.lift_id must be non-empty.`);
            if (typeof rawLift.purpose !== "string" || !PURPOSES.has(rawLift.purpose)) {
                errors.push(`${prefix}.purpose is invalid.`);
            }
            if (!isNonEmptyString(rawLift.component_name)) {
                errors.push(`${prefix}.component_name must be non-empty.`);
            }
            if (!isFiniteNumber(rawLift.mass_t) || rawLift.mass_t <= 0) {
                errors.push(`${prefix}.mass_t must be a finite positive number.`);
            }
            if (typeof rawLift.mass_basis !== "string" || !MASS_BASES.has(rawLift.mass_basis)) {
                errors.push(`${prefix}.mass_basis is invalid.`);
            }
            if (!isRecord(rawLift.mass_source)) {
                errors.push(`${prefix}.mass_source must be an object.`);
            } else {
                checkAllowedKeys(
                    rawLift.mass_source,
                    ["kind", "document", "page", "note"],
                    `${prefix}.mass_source`,
                    errors,
                );
                if (typeof rawLift.mass_source.kind !== "string" || !SOURCE_KINDS.has(rawLift.mass_source.kind)) {
                    errors.push(`${prefix}.mass_source.kind is invalid.`);
                }
                if (!isNonEmptyString(rawLift.mass_source.document)) {
                    errors.push(`${prefix}.mass_source.document must be non-empty.`);
                }
                if (
                    typeof rawLift.mass_source.page !== "number" ||
                    !Number.isInteger(rawLift.mass_source.page) ||
                    rawLift.mass_source.page < 1
                ) {
                    errors.push(`${prefix}.mass_source.page must be a positive integer.`);
                }
                if (
                    rawLift.mass_source.note !== undefined &&
                    typeof rawLift.mass_source.note !== "string"
                ) {
                    errors.push(`${prefix}.mass_source.note must be a string when provided.`);
                }
            }
            if (
                rawLift.rigging_mass_t !== null &&
                (!isFiniteNumber(rawLift.rigging_mass_t) || rawLift.rigging_mass_t < 0)
            ) {
                errors.push(`${prefix}.rigging_mass_t must be null or a finite non-negative number.`);
            }
            if (!isPoint2D(rawLift.pick_xy_m)) errors.push(`${prefix}.pick_xy_m must have finite x and y.`);
            if (!isPoint2D(rawLift.set_xy_m)) errors.push(`${prefix}.set_xy_m must have finite x and y.`);
        });
    }

    if (!Array.isArray(data.issues)) {
        errors.push("issues must be an array.");
    } else {
        data.issues.forEach((rawIssue, index) => {
            const prefix = `issues[${index}]`;
            if (!isRecord(rawIssue)) {
                errors.push(`${prefix} must be an object.`);
                return;
            }
            checkAllowedKeys(rawIssue, ["severity", "code", "message", "field"], prefix, errors);
            if (typeof rawIssue.severity !== "string" || !SEVERITIES.has(rawIssue.severity)) {
                errors.push(`${prefix}.severity is invalid.`);
            }
            if (!isNonEmptyString(rawIssue.code)) errors.push(`${prefix}.code must be non-empty.`);
            if (!isNonEmptyString(rawIssue.message)) errors.push(`${prefix}.message must be non-empty.`);
            if (rawIssue.field !== undefined && typeof rawIssue.field !== "string") {
                errors.push(`${prefix}.field must be a string when provided.`);
            }
        });
    }

    if (errors.length > 0) {
        return { ok: false, errors };
    }
    return { ok: true, value: data as unknown as TowerToMobileHandoff };
}

export function loadTowerToMobileHandoffJson(jsonText: string): HandoffValidationResult {
    try {
        return validateTowerToMobileHandoff(JSON.parse(jsonText));
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { ok: false, errors: [`Invalid JSON: ${message}`] };
    }
}
