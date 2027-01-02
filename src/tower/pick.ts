/**
 * Pure single-pick evaluation for tower cranes.
 *
 * The engine delegates all jib, radius, chart and provenance work to
 * `capacityAt`. It validates the requested load and the effective wind,
 * applies the documented simulated wind factor once, and determines PASS or
 * FAIL from the unrounded load and adjusted capacity.
 *
 * This module does not evaluate multiple picks, select cranes, use
 * coordinates, render UI or assemble reports.
 */
import { capacityAt } from "./capacity";
import type {
    CapacityLookupFailure,
    CapacityLookupIssue,
    CapacityLookupSuccess,
} from "./capacity";
import {
    DEFAULT_REEVING,
    isReeving,
    resolveJibM,
} from "./modelRules";
import type { Reeving } from "./modelRules";
import type {
    CraneCatalogueEntry,
    CraneId,
    ModelId,
    Provenance,
} from "./types";

export type { CraneReeving, Reeving } from "./modelRules";

export type PickEvaluationStatus =
    | "PASS"
    | "FAIL"
    | "INVALID"
    | "OUT_OF_RANGE"
    | "UNSUPPORTED";

export type PickEvaluationIssue =
    | "invalid-load"
    | "invalid-wind"
    | "non-finite-derived-value"
    | CapacityLookupIssue;

export interface PickInput {
    readonly id?: string;
    readonly radiusM: number;
    readonly loadT: number;
    readonly windKmh?: number | null;
    readonly reeving?: Reeving;
}

export interface PickConfiguration {
    readonly jibM?: number;
    readonly windKmh?: number | null;
    readonly reeving?: Reeving;
}

/**
 * The wind threshold and factor are a project assumption, not a
 * manufacturer-published limit or a verified EN 14439 rule.
 */
export interface SimulatedWindAssumption {
    readonly kind: "SIMULATED";
    readonly provenance: "INDICATIVE";
    readonly thresholdKmh: 20;
    readonly aboveThresholdFactor: 0.8;
    readonly note: string;
}

export const SIMULATED_WIND_ASSUMPTION: SimulatedWindAssumption = Object.freeze({
    kind: "SIMULATED",
    provenance: "INDICATIVE",
    thresholdKmh: 20,
    aboveThresholdFactor: 0.8,
    note: "Project wind assumption: capacity is multiplied by 0.8 exactly once at or above 20 km/h. This is not a manufacturer-published wind limit and is not a verified EN 14439 rule.",
});

/**
 * A PASS or FAIL result inherits the selected chart point and provenance from
 * the successful capacity lookup.
 *
 * `capacityT` is the selected-reeving base capacity before wind derating:
 * the published four-fall chart value when `capacityBasis` is
 * `"published-4-fall"`, or the derived two-fall value
 * `min(2.5 t, published 4-fall capacity)` when `capacityBasis` is
 * `"derived-2-fall"`. `publishedCapacityT` always retains the underlying
 * four-fall chart value, and `adjustedCapacityT` is the capacity after the
 * simulated wind factor is applied once to `capacityT`.
 */
export interface PickEvaluationSuccess
    extends Omit<CapacityLookupSuccess, "status"> {
    readonly status: "PASS" | "FAIL";
    readonly pickId: string | null;
    readonly loadT: number;
    readonly effectiveWindKmh: number | null;
    readonly windFactor: number;
    readonly windAssumption: SimulatedWindAssumption;
    readonly adjustedCapacityT: number;
    readonly utilisationPct: number;
}

export interface PickEvaluationFailure {
    readonly status: Exclude<PickEvaluationStatus, "PASS" | "FAIL">;
    readonly issue: PickEvaluationIssue;
    readonly message: string;
    readonly pickId: string | null;
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly loadT: number | null;
    readonly requestedRadiusM: number | null;
    readonly effectiveWindKmh: number | null;
    readonly windFactor: null;
    readonly adjustedCapacityT: null;
    readonly utilisationPct: null;
    readonly publishedCapacityT: null;
    readonly capacityT: null;
    readonly capacityBasis: null;
    readonly chartRadiusM: null;
    readonly method: null;
    readonly jibM: number | null;
    readonly requestedJibM: number | null;
    readonly effectiveJibM: number | null;
    readonly reeving: Reeving | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
}

export type PickEvaluationResult =
    | PickEvaluationSuccess
    | PickEvaluationFailure;

interface PickFailureContext {
    readonly loadT?: number | null;
    readonly requestedRadiusM?: number | null;
    readonly effectiveWindKmh?: number | null;
    readonly jibM?: number | null;
    readonly requestedJibM?: number | null;
    readonly effectiveJibM?: number | null;
    readonly reeving?: Reeving | null;
    readonly usedDefaultJib?: boolean;
    readonly defaultJibProvenance?: Provenance | null;
}

interface ResolvedWind {
    readonly effectiveWindKmh: number | null;
    readonly factor: number;
}

interface WindSelection {
    readonly hasValue: boolean;
    readonly value: unknown;
}

interface ReevingSelection {
    readonly hasValue: boolean;
    readonly value: unknown;
}

function finiteNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pickIdOrNull(pick: PickInput): string | null {
    return typeof pick.id === "string" ? pick.id : null;
}

function failure(
    crane: CraneCatalogueEntry,
    pickId: string | null,
    status: PickEvaluationFailure["status"],
    issue: PickEvaluationIssue,
    message: string,
    context: PickFailureContext = {},
): PickEvaluationFailure {
    return {
        status,
        issue,
        message,
        pickId,
        craneId: crane.id,
        modelId: crane.modelId,
        loadT: context.loadT ?? null,
        requestedRadiusM: context.requestedRadiusM ?? null,
        effectiveWindKmh: context.effectiveWindKmh ?? null,
        windFactor: null,
        adjustedCapacityT: null,
        utilisationPct: null,
        publishedCapacityT: null,
        capacityT: null,
        capacityBasis: null,
        chartRadiusM: null,
        method: null,
        jibM: context.jibM ?? null,
        requestedJibM: context.requestedJibM ?? null,
        effectiveJibM: context.effectiveJibM ?? null,
        reeving: context.reeving ?? null,
        usedDefaultJib: context.usedDefaultJib ?? false,
        defaultJibProvenance: context.defaultJibProvenance ?? null,
    };
}

function capacityFailure(
    crane: CraneCatalogueEntry,
    pickId: string | null,
    capacity: CapacityLookupFailure,
    loadT: number,
    effectiveWindKmh: number | null,
): PickEvaluationFailure {
    return failure(
        crane,
        pickId,
        capacity.status,
        capacity.issue,
        capacity.message,
        {
            loadT,
            requestedRadiusM: capacity.requestedRadiusM,
            effectiveWindKmh,
            jibM: capacity.jibM,
            requestedJibM: capacity.requestedJibM,
            effectiveJibM: capacity.effectiveJibM,
            reeving: capacity.reeving,
            usedDefaultJib: capacity.usedDefaultJib,
            defaultJibProvenance: capacity.defaultJibProvenance,
        },
    );
}

function selectWind(
    pick: PickInput,
    configuration: PickConfiguration | undefined,
): WindSelection {
    if (pick.windKmh !== undefined) {
        return { hasValue: true, value: pick.windKmh };
    }

    if (configuration?.windKmh !== undefined) {
        return { hasValue: true, value: configuration.windKmh };
    }

    return { hasValue: false, value: undefined };
}

function selectReeving(
    pick: PickInput,
    configuration: PickConfiguration | undefined,
): ReevingSelection {
    if (pick.reeving !== undefined) {
        return { hasValue: true, value: pick.reeving };
    }

    if (configuration?.reeving !== undefined) {
        return { hasValue: true, value: configuration.reeving };
    }

    return { hasValue: false, value: undefined };
}

function resolveReeving(selection: ReevingSelection): Reeving | null {
    if (!selection.hasValue || selection.value === undefined) {
        return DEFAULT_REEVING;
    }

    return isReeving(selection.value) ? selection.value : null;
}

function resolvedJibContext(
    crane: CraneCatalogueEntry,
    jibM: number | undefined,
): PickFailureContext {
    const resolution = resolveJibM(crane, jibM);

    return {
        requestedJibM: resolution.requestedJibM,
        effectiveJibM: resolution.ok ? resolution.effectiveJibM : null,
    };
}

function validateWind(selection: WindSelection): ResolvedWind | null {
    if (!selection.hasValue || selection.value === null) {
        return { effectiveWindKmh: null, factor: 1 };
    }

    if (
        typeof selection.value !== "number" ||
        !Number.isFinite(selection.value) ||
        selection.value < 0
    ) {
        return null;
    }

    return {
        effectiveWindKmh: selection.value,
        factor:
            selection.value >= SIMULATED_WIND_ASSUMPTION.thresholdKmh
                ? SIMULATED_WIND_ASSUMPTION.aboveThresholdFactor
                : 1,
    };
}

/**
 * Evaluates one pick against a validated tower-crane catalogue entry.
 *
 * Precedence is deterministic: unsupported crane type, invalid load, invalid
 * effective wind, capacity lookup, derived-value validation, then PASS/FAIL.
 * A defined per-pick wind overrides configuration wind, including `null` to
 * disable derating; `undefined` inherits configuration wind.
 */
export function evaluatePick(
    crane: CraneCatalogueEntry,
    pick: PickInput,
    configuration?: PickConfiguration,
): PickEvaluationResult {
    const pickId = pickIdOrNull(pick);
    const selectedReeving = resolveReeving(selectReeving(pick, configuration));
    const earlyFailureContext = {
        ...resolvedJibContext(crane, configuration?.jibM),
        reeving: selectedReeving,
    };

    if (crane.craneType !== "trolley-jib") {
        return failure(
            crane,
            pickId,
            "UNSUPPORTED",
            "unsupported-crane-type",
            `Crane "${crane.id}" is a ${crane.craneType}; the current pick engine supports trolley-jib cranes only.`,
            earlyFailureContext,
        );
    }

    if (
        typeof pick.loadT !== "number" ||
        !Number.isFinite(pick.loadT) ||
        pick.loadT <= 0
    ) {
        return failure(
            crane,
            pickId,
            "INVALID",
            "invalid-load",
            "The requested load must be a finite positive number in tonnes.",
            {
                loadT: finiteNumberOrNull(pick.loadT),
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
                ...earlyFailureContext,
            },
        );
    }

    const wind = validateWind(selectWind(pick, configuration));

    if (wind === null) {
        return failure(
            crane,
            pickId,
            "INVALID",
            "invalid-wind",
            "The effective wind speed must be a finite number greater than or equal to zero kilometres per hour.",
            {
                loadT: pick.loadT,
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
                ...earlyFailureContext,
            },
        );
    }

    if (selectedReeving === null) {
        return failure(
            crane,
            pickId,
            "INVALID",
            "invalid-reeving",
            'The reeving selection must be either "2-fall" or "4-fall".',
            {
                loadT: pick.loadT,
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
                effectiveWindKmh: wind.effectiveWindKmh,
                ...resolvedJibContext(crane, configuration?.jibM),
                reeving: null,
            },
        );
    }

    const capacity = capacityAt(
        crane,
        pick.radiusM,
        configuration?.jibM,
        selectedReeving,
    );

    if (capacity.status !== "OK") {
        return capacityFailure(
            crane,
            pickId,
            capacity,
            pick.loadT,
            wind.effectiveWindKmh,
        );
    }

    const adjustedCapacityT = capacity.capacityT * wind.factor;

    if (!Number.isFinite(adjustedCapacityT) || adjustedCapacityT <= 0) {
        return failure(
            crane,
            pickId,
            "INVALID",
            "non-finite-derived-value",
            "The wind-adjusted available capacity is not a finite positive number.",
            {
                loadT: pick.loadT,
                requestedRadiusM: capacity.requestedRadiusM,
                effectiveWindKmh: wind.effectiveWindKmh,
                jibM: capacity.jibM,
                requestedJibM: capacity.requestedJibM,
                effectiveJibM: capacity.effectiveJibM,
                reeving: capacity.reeving,
                usedDefaultJib: capacity.usedDefaultJib,
                defaultJibProvenance: capacity.defaultJibProvenance,
            },
        );
    }

    const utilisationPct = (pick.loadT / adjustedCapacityT) * 100;

    if (!Number.isFinite(utilisationPct)) {
        return failure(
            crane,
            pickId,
            "INVALID",
            "non-finite-derived-value",
            "The pick utilisation is not a finite number.",
            {
                loadT: pick.loadT,
                requestedRadiusM: capacity.requestedRadiusM,
                effectiveWindKmh: wind.effectiveWindKmh,
                jibM: capacity.jibM,
                requestedJibM: capacity.requestedJibM,
                effectiveJibM: capacity.effectiveJibM,
                reeving: capacity.reeving,
                usedDefaultJib: capacity.usedDefaultJib,
                defaultJibProvenance: capacity.defaultJibProvenance,
            },
        );
    }

    return {
        ...capacity,
        status: pick.loadT <= adjustedCapacityT ? "PASS" : "FAIL",
        pickId,
        loadT: pick.loadT,
        effectiveWindKmh: wind.effectiveWindKmh,
        windFactor: wind.factor,
        windAssumption: SIMULATED_WIND_ASSUMPTION,
        adjustedCapacityT,
        utilisationPct,
    };
}

/**
 * Aggregate evaluation of one crane against every supplied pick.
 *
 * `unresolvedCount` covers `INVALID`, `OUT_OF_RANGE` and `UNSUPPORTED`
 * results. `allPass` is true only for a non-empty pick list in which every
 * individual result is `PASS`.
 */
export interface CraneEvaluationResult {
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly results: readonly PickEvaluationResult[];
    readonly totalCount: number;
    readonly passedCount: number;
    readonly failedCount: number;
    readonly unresolvedCount: number;
    readonly allPass: boolean;
}

/**
 * A qualifying crane selection. The original catalogue entry is preserved so
 * its configuration and default-jib provenance remain available alongside the
 * aggregate evaluation that qualified it.
 */
export interface CraneSelectionResult {
    readonly crane: CraneCatalogueEntry;
    readonly evaluation: CraneEvaluationResult;
}

/**
 * Evaluates every pick against one validated crane using `evaluatePick`.
 *
 * Results preserve input order and identity. Evaluation continues after a
 * failure so every pick has a corresponding result. The same configuration is
 * applied to every pick; per-pick wind overrides retain their existing
 * semantics.
 */
export function evaluateCrane(
    crane: CraneCatalogueEntry,
    picks: readonly PickInput[],
    configuration?: PickConfiguration,
): CraneEvaluationResult {
    const results = picks.map((pick) =>
        evaluatePick(crane, pick, configuration),
    );

    let passedCount = 0;
    let failedCount = 0;
    let unresolvedCount = 0;

    for (const result of results) {
        if (result.status === "PASS") {
            passedCount += 1;
        } else if (result.status === "FAIL") {
            failedCount += 1;
        } else {
            unresolvedCount += 1;
        }
    }

    return {
        craneId: crane.id,
        modelId: crane.modelId,
        results,
        totalCount: results.length,
        passedCount,
        failedCount,
        unresolvedCount,
        allPass: results.length > 0 && passedCount === results.length,
    };
}

/**
 * Returns the candidate cranes whose aggregate evaluation passes every pick.
 *
 * Candidates must already be validated catalogue entries, for example
 * `catalogue.cranes` or a validated subset. When `configuration` omits `jibM`,
 * each candidate uses its own validated default jib. Candidate order is
 * preserved and candidates are neither ranked nor reconfigured.
 *
 * Selection covers the evaluated capacity checks only. It is not a certified
 * or comprehensive site-feasibility assessment and does not consider site
 * geometry, clearances, ground conditions or other planning checks.
 *
 * An empty pick list returns no qualifying candidates.
 */
export function findCranesPassingAllPicks(
    cranes: readonly CraneCatalogueEntry[],
    picks: readonly PickInput[],
    configuration?: PickConfiguration,
): readonly CraneSelectionResult[] {
    const selections: CraneSelectionResult[] = [];

    for (const crane of cranes) {
        const evaluation = evaluateCrane(crane, picks, configuration);

        if (evaluation.allPass) {
            selections.push({ crane, evaluation });
        }
    }

    return selections;
}
