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
import { capacityAt, capacityAtUserChart } from "./capacity";
import type {
    CapacityLookupFailure,
    CapacityLookupIssue,
    CapacityLookupMethod,
    CapacityLookupSuccess,
    UserCapacityLookupSuccess,
} from "./capacity";
import type {
    CraneCatalogueEntry,
    CraneId,
    CraneSourceId,
    ModelId,
    Provenance,
    SourceMetadata,
    UserSuppliedCrane,
} from "./types";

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
}

export interface PickConfiguration {
    readonly jibM?: number;
    readonly windKmh?: number | null;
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
 * the successful capacity lookup. The inherited `capacityT` field is the
 * published base capacity before wind derating.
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

/**
 * A PASS or FAIL result for a user-supplied chart evaluation. Inherits the
 * selected chart point and `USER_INPUT` provenance from the capacity lookup.
 */
export interface UserPickEvaluationSuccess
    extends Omit<UserCapacityLookupSuccess, "status"> {
    readonly status: "PASS" | "FAIL";
    readonly pickId: string | null;
    readonly loadT: number;
    readonly effectiveWindKmh: number | null;
    readonly windFactor: number;
    readonly windAssumption: SimulatedWindAssumption;
    readonly adjustedCapacityT: number;
    readonly utilisationPct: number;
}

export type UserPickEvaluationResult =
    | UserPickEvaluationSuccess
    | PickEvaluationFailure;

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
    readonly capacityT: null;
    readonly chartRadiusM: null;
    readonly method: null;
    readonly jibM: number | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
}

export type PickEvaluationResult =
    | PickEvaluationSuccess
    | PickEvaluationFailure;

interface PickFailureContext {
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly loadT?: number | null;
    readonly requestedRadiusM?: number | null;
    readonly effectiveWindKmh?: number | null;
    readonly jibM?: number | null;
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

function finiteNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pickIdOrNull(pick: PickInput): string | null {
    return typeof pick.id === "string" ? pick.id : null;
}

function failure(
    context: PickFailureContext,
    pickId: string | null,
    status: PickEvaluationFailure["status"],
    issue: PickEvaluationIssue,
    message: string,
): PickEvaluationFailure {
    return {
        status,
        issue,
        message,
        pickId,
        craneId: context.craneId,
        modelId: context.modelId,
        loadT: context.loadT ?? null,
        requestedRadiusM: context.requestedRadiusM ?? null,
        effectiveWindKmh: context.effectiveWindKmh ?? null,
        windFactor: null,
        adjustedCapacityT: null,
        utilisationPct: null,
        capacityT: null,
        chartRadiusM: null,
        method: null,
        jibM: context.jibM ?? null,
        usedDefaultJib: context.usedDefaultJib ?? false,
        defaultJibProvenance: context.defaultJibProvenance ?? null,
    };
}

function capacityFailure(
    pickId: string | null,
    capacity: CapacityLookupFailure,
    loadT: number,
    effectiveWindKmh: number | null,
): PickEvaluationFailure {
    return failure(
        {
            craneId: capacity.craneId,
            modelId: capacity.modelId,
            loadT,
            requestedRadiusM: capacity.requestedRadiusM,
            effectiveWindKmh,
            jibM: capacity.jibM,
            usedDefaultJib: capacity.usedDefaultJib,
            defaultJibProvenance: capacity.defaultJibProvenance,
        },
        pickId,
        capacity.status,
        capacity.issue,
        capacity.message,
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
 * Shared post-capacity evaluation for both catalogue and user-supplied charts.
 *
 * Applies wind derating, validates derived values, and determines PASS or FAIL.
 * This is used by both `evaluatePick` (catalogue) and `evaluatePickUserChart`
 * (user-supplied) so the wind/PASS/FAIL logic is never duplicated.
 */
/**
 * Common shape readable from both catalogue and user-supplied capacity results.
 */
interface PickCapacitySource {
    readonly capacityT: number;
    readonly requestedRadiusM: number;
    readonly jibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly chartRadiusM: number;
    readonly method: CapacityLookupMethod;
    readonly chartRadiusProvenance: Provenance;
    readonly capacityProvenance: Provenance;
    readonly sourceId: CraneSourceId | null;
    readonly source: SourceMetadata | null;
}

function applyPickVerdict(
    craneId: CraneId,
    modelId: ModelId,
    capacity: PickCapacitySource,
    pick: PickInput,
    pickId: string | null,
    wind: ResolvedWind,
): PickEvaluationFailure | (PickCapacitySource & {
    readonly status: "PASS" | "FAIL";
    readonly pickId: string | null;
    readonly loadT: number;
    readonly effectiveWindKmh: number | null;
    readonly windFactor: number;
    readonly windAssumption: SimulatedWindAssumption;
    readonly adjustedCapacityT: number;
    readonly utilisationPct: number;
}) {
    const adjustedCapacityT = capacity.capacityT * wind.factor;

    if (!Number.isFinite(adjustedCapacityT) || adjustedCapacityT <= 0) {
        return failure(
            {
                craneId,
                modelId,
                loadT: pick.loadT,
                requestedRadiusM: capacity.requestedRadiusM,
                effectiveWindKmh: wind.effectiveWindKmh,
                jibM: capacity.jibM,
                usedDefaultJib: capacity.usedDefaultJib,
                defaultJibProvenance: capacity.defaultJibProvenance,
            },
            pickId,
            "INVALID",
            "non-finite-derived-value",
            "The wind-adjusted available capacity is not a finite positive number.",
        );
    }

    const utilisationPct = (pick.loadT / adjustedCapacityT) * 100;

    if (!Number.isFinite(utilisationPct)) {
        return failure(
            {
                craneId,
                modelId,
                loadT: pick.loadT,
                requestedRadiusM: capacity.requestedRadiusM,
                effectiveWindKmh: wind.effectiveWindKmh,
                jibM: capacity.jibM,
                usedDefaultJib: capacity.usedDefaultJib,
                defaultJibProvenance: capacity.defaultJibProvenance,
            },
            pickId,
            "INVALID",
            "non-finite-derived-value",
            "The pick utilisation is not a finite number.",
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

    if (crane.craneType !== "trolley-jib") {
        return failure(
            { craneId: crane.id, modelId: crane.modelId },
            pickId,
            "UNSUPPORTED",
            "unsupported-crane-type",
            `Crane "${crane.id}" is a ${crane.craneType}; the current pick engine supports trolley-jib cranes only.`,
        );
    }

    if (
        typeof pick.loadT !== "number" ||
        !Number.isFinite(pick.loadT) ||
        pick.loadT <= 0
    ) {
        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                loadT: finiteNumberOrNull(pick.loadT),
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
            },
            pickId,
            "INVALID",
            "invalid-load",
            "The requested load must be a finite positive number in tonnes.",
        );
    }

    const wind = validateWind(selectWind(pick, configuration));

    if (wind === null) {
        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                loadT: pick.loadT,
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
            },
            pickId,
            "INVALID",
            "invalid-wind",
            "The effective wind speed must be a finite number greater than or equal to zero kilometres per hour.",
        );
    }

    const capacity = capacityAt(crane, pick.radiusM, configuration?.jibM);

    if (capacity.status !== "OK") {
        return capacityFailure(
            pickId,
            capacity,
            pick.loadT,
            wind.effectiveWindKmh,
        );
    }

    return applyPickVerdict(
        crane.id,
        crane.modelId,
        capacity,
        pick,
        pickId,
        wind,
    ) as PickEvaluationResult;
}

/**
 * Evaluates one pick against a user-supplied load chart.
 *
 * Shares wind derating, derived-value validation, and PASS/FAIL determination
 * with `evaluatePick` via `applyPickVerdict`. The capacity lookup uses
 * `capacityAtUserChart`, which applies the same next-larger-radius, no
 * interpolation behaviour as catalogue charts.
 */
export function evaluatePickUserChart(
    crane: UserSuppliedCrane,
    pick: PickInput,
    configuration?: PickConfiguration,
): UserPickEvaluationResult {
    const pickId = pickIdOrNull(pick);

    if (
        typeof pick.loadT !== "number" ||
        !Number.isFinite(pick.loadT) ||
        pick.loadT <= 0
    ) {
        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                loadT: finiteNumberOrNull(pick.loadT),
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
            },
            pickId,
            "INVALID",
            "invalid-load",
            "The requested load must be a finite positive number in tonnes.",
        );
    }

    const wind = validateWind(selectWind(pick, configuration));

    if (wind === null) {
        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                loadT: pick.loadT,
                requestedRadiusM: finiteNumberOrNull(pick.radiusM),
            },
            pickId,
            "INVALID",
            "invalid-wind",
            "The effective wind speed must be a finite number greater than or equal to zero kilometres per hour.",
        );
    }

    const capacity = capacityAtUserChart(crane, pick.radiusM, configuration?.jibM);

    if (capacity.status !== "OK") {
        return capacityFailure(
            pickId,
            capacity,
            pick.loadT,
            wind.effectiveWindKmh,
        );
    }

    return applyPickVerdict(
        crane.id,
        crane.modelId,
        capacity,
        pick,
        pickId,
        wind,
    ) as UserPickEvaluationResult;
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
