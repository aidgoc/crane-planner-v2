/**
 * Model-specific jib and reeving rules.
 *
 * Most catalogue models use exact-jib lookup. The two Issue #33 models
 * (Potain MC 85A and MCi85 A/B) round a requested jib down to the nearest
 * published shorter jib and derive 2-fall capacity from the published 4-fall
 * chart. Keeping these rules in one place lets capacity, pick and plan
 * consumers resolve the same effective jib consistently.
 */
import { hasExpectedIssue33Provenance } from "./sourceMetadata";
import type {
    CraneCatalogueEntry,
    Provenance,
} from "./types";

export type Reeving = "2-fall" | "4-fall";

/** Alias kept alongside `Reeving` for callers that prefer an explicit crane prefix. */
export type CraneReeving = Reeving;

/**
 * `published-4-fall` means `capacityT` is the published chart value.
 * `derived-2-fall` means it was calculated from that chart value using the
 * documented 2-fall rule; it is not a directly published manufacturer value.
 */
export type CapacityBasis = "published-4-fall" | "derived-2-fall";

export const DEFAULT_REEVING: Reeving = "4-fall";
export const TWO_FALL_MAX_CAPACITY_T = 2.5;
export const TWO_FALL_RULE_TEXT =
    "2-fall capacity = min(2.5 t, published 4-fall capacity at the same radius)";

/**
 * Issue #33 jib/reeving rules require both the model ID and the exact Issue
 * #33 source provenance bound to that model. A spoofed or missing source
 * therefore falls back to the ordinary exact-jib, four-fall-only behavior.
 */
export function isIssue33Model(crane: CraneCatalogueEntry): boolean {
    return hasExpectedIssue33Provenance(crane);
}

export function isReeving(value: unknown): value is Reeving {
    return value === "2-fall" || value === "4-fall";
}

/**
 * Jib length used for slew geometry and slew-dependent checks only.
 *
 * When a requested jib rounds down to a shorter published capacity row, the
 * requested length can still physically extend beyond that row. Capacity
 * lookup and height context must continue to use `effectiveJibM`.
 */
export function slewGeometryJibM(resolution: JibResolutionSuccess): number {
    return Math.max(
        resolution.effectiveJibM,
        resolution.requestedJibM ?? resolution.effectiveJibM,
    );
}

/**
 * Whether the selected reeving has a documented calculation rule for this
 * model. Four-fall is the published chart basis for every supported trolley-jib
 * model; two-fall is documented only for the two Issue #33 models.
 */
export function isReevingSupported(
    crane: CraneCatalogueEntry,
    reeving: Reeving,
): boolean {
    return reeving === "4-fall" || (reeving === "2-fall" && isIssue33Model(crane));
}

export function capacityBasisFor(
    crane: CraneCatalogueEntry,
    reeving: Reeving,
): CapacityBasis {
    return reeving === "2-fall" && isIssue33Model(crane)
        ? "derived-2-fall"
        : "published-4-fall";
}

/**
 * Applies the documented 2-fall rule only to models whose source supplies it.
 * Callers must reject unsupported two-fall selections before calling this
 * helper; it throws rather than silently treating them as four-fall.
 */
export function deriveReevingCapacityT(
    fourFallCapacityT: number,
    crane: CraneCatalogueEntry,
    reeving: Reeving,
): number {
    if (reeving === "4-fall") {
        return fourFallCapacityT;
    }

    if (!isIssue33Model(crane)) {
        throw new RangeError(
            `2-fall reeving is not documented for "${crane.id}"; only 4-fall is supported.`,
        );
    }

    return Math.min(TWO_FALL_MAX_CAPACITY_T, fourFallCapacityT);
}

export type JibResolutionIssue =
    | "invalid-jib"
    | "jib-outside-published-range"
    | "default-jib-not-published";

export interface JibResolutionSuccess {
    readonly ok: true;
    readonly requestedJibM: number | null;
    readonly effectiveJibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly roundedDown: boolean;
}

export interface JibResolutionFailure {
    readonly ok: false;
    readonly status: "INVALID" | "OUT_OF_RANGE";
    readonly issue: JibResolutionIssue;
    readonly message: string;
    readonly requestedJibM: number | null;
    /** Existing `jibM` failure field, preserving the requested/selected value for legacy shapes. */
    readonly reportedJibM: number | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
}

export type JibResolutionResult =
    | JibResolutionSuccess
    | JibResolutionFailure;

function finiteNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function publishedRow(
    crane: CraneCatalogueEntry,
    jibM: number,
) {
    return crane.loadChart.find((candidate) => candidate.jibM.value === jibM);
}

/**
 * Resolves the effective published jib for a requested value.
 *
 * Omitted jib values use the catalogue default and retain its provenance.
 * Exact-jib models require an exact published jib. The Issue #33 models round
 * a valid in-range request down to the nearest published shorter jib; values
 * below the shortest or above the longest published jib fail without clamping.
 */
export function resolveJibM(
    crane: CraneCatalogueEntry,
    jibM?: number,
): JibResolutionResult {
    if (jibM === undefined) {
        const defaultJibM = crane.defaultJibM.value;
        const row = publishedRow(crane, defaultJibM);

        if (row === undefined) {
            return {
                ok: false,
                status: "INVALID",
                issue: "default-jib-not-published",
                message: `Default jib ${defaultJibM} m does not identify a published load-chart row for "${crane.id}".`,
                requestedJibM: null,
                reportedJibM: finiteNumberOrNull(defaultJibM),
                usedDefaultJib: true,
                defaultJibProvenance: crane.defaultJibM.provenance,
            };
        }

        return {
            ok: true,
            requestedJibM: null,
            effectiveJibM: defaultJibM,
            usedDefaultJib: true,
            defaultJibProvenance: crane.defaultJibM.provenance,
            roundedDown: false,
        };
    }

    if (
        typeof jibM !== "number" ||
        !Number.isFinite(jibM) ||
        jibM <= 0
    ) {
        return {
            ok: false,
            status: "INVALID",
            issue: "invalid-jib",
            message: "The jib length must be a finite positive number in metres.",
            requestedJibM: finiteNumberOrNull(jibM),
            reportedJibM: finiteNumberOrNull(jibM),
            usedDefaultJib: false,
            defaultJibProvenance: null,
        };
    }

    if (isIssue33Model(crane)) {
        const rows = crane.loadChart;
        const lengths = rows.map((row) => row.jibM.value);
        const minimumJibM = Math.min(...lengths);
        const maximumJibM = Math.max(...lengths);

        if (rows.length === 0 || !Number.isFinite(minimumJibM) || !Number.isFinite(maximumJibM)) {
            return {
                ok: false,
                status: "INVALID",
                issue: "jib-outside-published-range",
                message: `No published load-chart jib rows are available for "${crane.id}".`,
                requestedJibM: jibM,
                reportedJibM: jibM,
                usedDefaultJib: false,
                defaultJibProvenance: null,
            };
        }

        if (jibM < minimumJibM) {
            return {
                ok: false,
                status: "OUT_OF_RANGE",
                issue: "jib-outside-published-range",
                message: `Jib ${jibM} m is below the minimum published jib length ${minimumJibM} m for "${crane.id}"; no capacity is available.`,
                requestedJibM: jibM,
                reportedJibM: jibM,
                usedDefaultJib: false,
                defaultJibProvenance: null,
            };
        }

        if (jibM > maximumJibM) {
            return {
                ok: false,
                status: "OUT_OF_RANGE",
                issue: "jib-outside-published-range",
                message: `Jib ${jibM} m is above the maximum published jib length ${maximumJibM} m for "${crane.id}"; the jib is not clamped to the maximum.`,
                requestedJibM: jibM,
                reportedJibM: jibM,
                usedDefaultJib: false,
                defaultJibProvenance: null,
            };
        }

        let selectedRow = rows[0];

        for (const row of rows) {
            if (
                row.jibM.value <= jibM &&
                (selectedRow === undefined || row.jibM.value > selectedRow.jibM.value)
            ) {
                selectedRow = row;
            }
        }

        if (selectedRow === undefined || selectedRow.jibM.value > jibM) {
            return {
                ok: false,
                status: "OUT_OF_RANGE",
                issue: "jib-outside-published-range",
                message: `Jib ${jibM} m does not resolve to a published load-chart jib for "${crane.id}".`,
                requestedJibM: jibM,
                reportedJibM: jibM,
                usedDefaultJib: false,
                defaultJibProvenance: null,
            };
        }

        return {
            ok: true,
            requestedJibM: jibM,
            effectiveJibM: selectedRow.jibM.value,
            usedDefaultJib: false,
            defaultJibProvenance: null,
            roundedDown: selectedRow.jibM.value !== jibM,
        };
    }

    const row = publishedRow(crane, jibM);

    if (row === undefined) {
        return {
            ok: false,
            status: "INVALID",
            issue: "jib-outside-published-range",
            message: `Jib ${jibM} m is not an exact published load-chart configuration for "${crane.id}".`,
            requestedJibM: jibM,
            reportedJibM: jibM,
            usedDefaultJib: false,
            defaultJibProvenance: null,
        };
    }

    return {
        ok: true,
        requestedJibM: jibM,
        effectiveJibM: jibM,
        usedDefaultJib: false,
        defaultJibProvenance: null,
        roundedDown: false,
    };
}
