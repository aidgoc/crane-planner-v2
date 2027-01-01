/**
 * Pure tower-crane capacity lookup over a validated catalogue entry.
 *
 * The engine reads the published `loadChart` rows. It selects an exact
 * published jib configuration (or, for the Issue #33 models, rounds a
 * requested jib down to the nearest published shorter jib), applies
 * conservative next-larger-radius selection between published points, and
 * never interpolates or extrapolates. Where a source documents a 2-fall rule,
 * it derives that capacity from the published 4-fall value and retains the
 * underlying published value. It does not evaluate picks, loads, utilisation,
 * wind or PASS/FAIL verdicts.
 */
import {
    DEFAULT_REEVING,
    capacityBasisFor,
    deriveReevingCapacityT,
    isReeving,
    isReevingSupported,
    resolveJibM,
} from "./modelRules";
import type { CapacityBasis, Reeving } from "./modelRules";
import type {
    CraneCatalogueEntry,
    CraneId,
    CraneSourceId,
    LoadChartPoint,
    LoadChartRow,
    ModelId,
    Provenance,
    SourceMetadata,
    SourcedProvenance,
} from "./types";

export type { CapacityBasis, CraneReeving, Reeving } from "./modelRules";

export type CapacityLookupStatus =
    | "OK"
    | "INVALID"
    | "OUT_OF_RANGE"
    | "UNSUPPORTED";

export type CapacityLookupMethod = "EXACT" | "NEXT_LARGER" | "PLATEAU";

export type CapacityLookupIssue =
    | "unsupported-crane-type"
    | "invalid-jib"
    | "jib-outside-published-range"
    | "default-jib-not-published"
    | "invalid-radius"
    | "invalid-reeving"
    | "unsupported-reeving"
    | "radius-below-minimum"
    | "radius-above-jib"
    | "radius-beyond-last-chart-point"
    | "plateau-not-documented"
    | "missing-source-metadata";

export interface CapacityLookupSuccess {
    readonly status: "OK";
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number;
    readonly requestedJibM: number | null;
    readonly effectiveJibM: number;
    readonly reeving: Reeving;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly chartRadiusM: number;
    /**
     * Underlying published four-fall chart capacity at the selected point.
     * Retained for every successful lookup, including derived two-fall lookups.
     */
    readonly publishedCapacityT: number;
    /**
     * Selected-reeving base capacity before wind derating. Equals
     * `publishedCapacityT` for published four-fall; equals the documented
     * derived two-fall limit for Issue #33 two-fall.
     */
    readonly capacityT: number;
    readonly capacityBasis: CapacityBasis;
    readonly method: CapacityLookupMethod;
    readonly chartRadiusProvenance: SourcedProvenance;
    /**
     * Provenance of the underlying published four-fall chart point. For
     * derived 2-fall lookups this identifies the published source used for the
     * calculation, not a directly published 2-fall value.
     */
    readonly capacityProvenance: SourcedProvenance;
    readonly sourceId: CraneSourceId;
    readonly source: SourceMetadata;
}

export interface CapacityLookupFailure {
    readonly status: Exclude<CapacityLookupStatus, "OK">;
    readonly issue: CapacityLookupIssue;
    readonly message: string;
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number | null;
    readonly requestedJibM: number | null;
    readonly effectiveJibM: number | null;
    readonly reeving: Reeving | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number | null;
    readonly chartRadiusM: null;
    readonly publishedCapacityT: null;
    readonly capacityT: null;
    readonly capacityBasis: null;
    readonly method: null;
}

export type CapacityLookupResult =
    | CapacityLookupSuccess
    | CapacityLookupFailure;

export interface CapacityLookupOptions {
    readonly reeving?: Reeving;
}

/**
 * Models whose inspected load-chart source explicitly documents a constant
 * maximum-capacity plateau from `minRadiusM` to the first published point.
 * SOURCES.md sections 3.2 and 4.4 document this for the two Potain models.
 *
 * A future model must not inherit plateau coverage merely because its first
 * chart point happens to equal its maximum capacity.
 */
const DOCUMENTED_PLATEAU_MODEL_IDS: ReadonlySet<ModelId> = new Set([
    "potain-mct-88",
    "potain-mct-85-f5",
]);

interface FailureContext {
    readonly jibM?: number | null;
    readonly requestedJibM?: number | null;
    readonly effectiveJibM?: number | null;
    readonly reeving?: Reeving | null;
    readonly usedDefaultJib?: boolean;
    readonly defaultJibProvenance?: Provenance | null;
    readonly requestedRadiusM?: number | null;
}

function finiteNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function failure(
    crane: CraneCatalogueEntry,
    status: CapacityLookupFailure["status"],
    issue: CapacityLookupIssue,
    message: string,
    context: FailureContext = {},
): CapacityLookupFailure {
    return {
        status,
        issue,
        message,
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: context.jibM ?? null,
        requestedJibM: context.requestedJibM ?? null,
        effectiveJibM: context.effectiveJibM ?? null,
        reeving: context.reeving ?? null,
        usedDefaultJib: context.usedDefaultJib ?? false,
        defaultJibProvenance: context.defaultJibProvenance ?? null,
        requestedRadiusM: context.requestedRadiusM ?? null,
        chartRadiusM: null,
        publishedCapacityT: null,
        capacityT: null,
        capacityBasis: null,
        method: null,
    };
}

function supportsDocumentedPlateau(
    crane: CraneCatalogueEntry,
    firstPoint: LoadChartPoint,
): boolean {
    return (
        DOCUMENTED_PLATEAU_MODEL_IDS.has(crane.modelId) &&
        firstPoint.capacityT.value === crane.maxCapacityT.value
    );
}

function ownSourceMetadata(
    crane: CraneCatalogueEntry,
    sourceId: CraneSourceId,
): SourceMetadata | undefined {
    if (!Object.hasOwn(crane.sources, sourceId)) {
        return undefined;
    }

    return crane.sources[sourceId];
}

function success(
    crane: CraneCatalogueEntry,
    row: LoadChartRow,
    point: LoadChartPoint,
    requestedRadiusM: number,
    method: CapacityLookupMethod,
    requestedJibM: number | null,
    reeving: Reeving,
    usedDefaultJib: boolean,
    defaultJibProvenance: Provenance | null,
): CapacityLookupResult {
    const sourceId = point.capacityT.provenance.sourceId;
    const chartRadiusSourceId = point.radiusM.provenance.sourceId;
    const source = ownSourceMetadata(crane, sourceId);
    const chartRadiusSource = ownSourceMetadata(crane, chartRadiusSourceId);

    if (source === undefined || chartRadiusSource === undefined) {
        const missingSourceIds = new Set<CraneSourceId>();

        if (source === undefined) {
            missingSourceIds.add(sourceId);
        }

        if (chartRadiusSource === undefined) {
            missingSourceIds.add(chartRadiusSourceId);
        }

        return failure(
            crane,
            "INVALID",
            "missing-source-metadata",
            `The selected load-chart point requires own source metadata for "${[...missingSourceIds].join(", ")}", but it is missing from crane "${crane.id}".`,
            {
                jibM: row.jibM.value,
                requestedJibM,
                effectiveJibM: row.jibM.value,
                reeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM,
            },
        );
    }

    const publishedCapacityT = point.capacityT.value;
    const capacityT = deriveReevingCapacityT(
        publishedCapacityT,
        crane,
        reeving,
    );
    const capacityBasis = capacityBasisFor(crane, reeving);

    return {
        status: "OK",
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: row.jibM.value,
        requestedJibM,
        effectiveJibM: row.jibM.value,
        reeving,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM,
        chartRadiusM: point.radiusM.value,
        publishedCapacityT,
        capacityT,
        capacityBasis,
        method,
        chartRadiusProvenance: point.radiusM.provenance,
        capacityProvenance: point.capacityT.provenance,
        sourceId,
        source,
    };
}

function readReevingOption(
    reevingOrOptions: CapacityLookupOptions | Reeving | undefined,
): { readonly hasValue: boolean; readonly value: unknown } {
    if (reevingOrOptions === undefined) {
        return { hasValue: false, value: undefined };
    }

    if (
        typeof reevingOrOptions === "object" &&
        reevingOrOptions !== null
    ) {
        const value = (reevingOrOptions as CapacityLookupOptions).reeving;
        return {
            hasValue: value !== undefined,
            value,
        };
    }

    return { hasValue: true, value: reevingOrOptions };
}

/**
 * Looks up the selected-reeving base capacity from the published chart for a
 * tower crane at a hook radius.
 *
 * `radiusM` is required. `jibM` is optional: when omitted or explicitly
 * `undefined`, the crane's catalogue default jib is used and its provenance is
 * retained in the result. Exact-jib models require an exact published jib
 * configuration. The Issue #33 models round a valid requested jib down to the
 * nearest published shorter jib and return no capacity below/above the
 * published jib range.
 *
 * Reeving defaults to `"4-fall"`. For the Issue #33 models, `"2-fall"`
 * derives `min(2.5 t, published four-fall capacity at the same point)` without
 * rounding and reports `capacityBasis: "derived-2-fall"` while retaining the
 * underlying `publishedCapacityT`. Models without a documented 2-fall rule
 * reject `"2-fall"` with `UNSUPPORTED` / `"unsupported-reeving"` instead of
 * silently returning four-fall capacity under a two-fall label.
 */
export function capacityAt(
    crane: CraneCatalogueEntry,
    radiusM: number,
    jibM?: number,
    reevingOrOptions?: CapacityLookupOptions | Reeving,
): CapacityLookupResult {
    if (crane.craneType !== "trolley-jib") {
        return failure(
            crane,
            "UNSUPPORTED",
            "unsupported-crane-type",
            `Crane "${crane.id}" is a ${crane.craneType}; the current capacity engine supports trolley-jib cranes only.`,
            {
                jibM: finiteNumberOrNull(jibM),
                requestedJibM: finiteNumberOrNull(jibM),
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
        );
    }

    const reevingOption = readReevingOption(reevingOrOptions);
    let selectedReeving: Reeving;

    if (!reevingOption.hasValue || reevingOption.value === undefined) {
        selectedReeving = DEFAULT_REEVING;
    } else if (isReeving(reevingOption.value)) {
        selectedReeving = reevingOption.value;
    } else {
        return failure(
            crane,
            "INVALID",
            "invalid-reeving",
            'The reeving selection must be either "2-fall" or "4-fall".',
            {
                jibM: finiteNumberOrNull(jibM),
                requestedJibM: finiteNumberOrNull(jibM),
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
        );
    }

    if (!isReevingSupported(crane, selectedReeving)) {
        return failure(
            crane,
            "UNSUPPORTED",
            "unsupported-reeving",
            `Crane "${crane.id}" has no documented 2-fall rule; only 4-fall capacity is supported. Select "4-fall" or omit the reeving option.`,
            {
                jibM: finiteNumberOrNull(jibM),
                requestedJibM: finiteNumberOrNull(jibM),
                requestedRadiusM: finiteNumberOrNull(radiusM),
                reeving: selectedReeving,
            },
        );
    }

    const jibResolution = resolveJibM(crane, jibM);

    if (!jibResolution.ok) {
        return failure(
            crane,
            jibResolution.status,
            jibResolution.issue,
            jibResolution.message,
            {
                jibM: jibResolution.reportedJibM,
                requestedJibM: jibResolution.requestedJibM,
                effectiveJibM: null,
                reeving: selectedReeving,
                usedDefaultJib: jibResolution.usedDefaultJib,
                defaultJibProvenance: jibResolution.defaultJibProvenance,
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
        );
    }

    const selectedJibM = jibResolution.effectiveJibM;
    const usedDefaultJib = jibResolution.usedDefaultJib;
    const defaultJibProvenance = jibResolution.defaultJibProvenance;
    const requestedJibM = jibResolution.requestedJibM;

    const row = crane.loadChart.find(
        (candidate) => candidate.jibM.value === selectedJibM,
    );

    if (row === undefined) {
        if (usedDefaultJib) {
            return failure(
                crane,
                "INVALID",
                "default-jib-not-published",
                `Default jib ${selectedJibM} m does not identify a published load-chart row for "${crane.id}".`,
                {
                    jibM: finiteNumberOrNull(selectedJibM),
                    requestedJibM,
                    effectiveJibM: null,
                    reeving: selectedReeving,
                    usedDefaultJib,
                    defaultJibProvenance,
                    requestedRadiusM: finiteNumberOrNull(radiusM),
                },
            );
        }

        return failure(
            crane,
            "INVALID",
            "jib-outside-published-range",
            `Jib ${selectedJibM} m is not an exact published load-chart configuration for "${crane.id}".`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: null,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
        );
    }

    if (
        typeof radiusM !== "number" ||
        !Number.isFinite(radiusM) ||
        radiusM <= 0
    ) {
        return failure(
            crane,
            "INVALID",
            "invalid-radius",
            "The hook radius must be a finite positive number in metres.",
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
        );
    }

    const firstPoint = row.points[0];
    const lastPoint = row.points[row.points.length - 1];

    if (radiusM < row.minRadiusM.value) {
        return failure(
            crane,
            "OUT_OF_RANGE",
            "radius-below-minimum",
            `Radius ${radiusM} m is below the published minimum radius ${row.minRadiusM.value} m for the ${row.jibM.value} m jib.`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: radiusM,
            },
        );
    }

    if (radiusM > row.jibM.value) {
        return failure(
            crane,
            "OUT_OF_RANGE",
            "radius-above-jib",
            `Radius ${radiusM} m exceeds the installed ${row.jibM.value} m jib.`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: radiusM,
            },
        );
    }

    if (firstPoint === undefined || lastPoint === undefined) {
        return failure(
            crane,
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `The ${row.jibM.value} m jib has no published chart points.`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: radiusM,
            },
        );
    }

    if (radiusM > lastPoint.radiusM.value) {
        return failure(
            crane,
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `Radius ${radiusM} m is beyond the last published chart radius ${lastPoint.radiusM.value} m for the ${row.jibM.value} m jib.`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: radiusM,
            },
        );
    }

    if (radiusM < firstPoint.radiusM.value) {
        if (!supportsDocumentedPlateau(crane, firstPoint)) {
            return failure(
                crane,
                "OUT_OF_RANGE",
                "plateau-not-documented",
                `No documented capacity plateau covers radius ${radiusM} m between the ${row.minRadiusM.value} m minimum and the first published chart point ${firstPoint.radiusM.value} m for model "${crane.modelId}".`,
                {
                    jibM: selectedJibM,
                    requestedJibM,
                    effectiveJibM: selectedJibM,
                    reeving: selectedReeving,
                    usedDefaultJib,
                    defaultJibProvenance,
                    requestedRadiusM: radiusM,
                },
            );
        }

        return success(
            crane,
            row,
            firstPoint,
            radiusM,
            "PLATEAU",
            requestedJibM,
            selectedReeving,
            usedDefaultJib,
            defaultJibProvenance,
        );
    }

    const point = row.points.find(
        (candidate) => candidate.radiusM.value >= radiusM,
    );

    if (point === undefined) {
        return failure(
            crane,
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `Radius ${radiusM} m is beyond the last published chart radius ${lastPoint.radiusM.value} m for the ${row.jibM.value} m jib.`,
            {
                jibM: selectedJibM,
                requestedJibM,
                effectiveJibM: selectedJibM,
                reeving: selectedReeving,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: radiusM,
            },
        );
    }

    return success(
        crane,
        row,
        point,
        radiusM,
        point.radiusM.value === radiusM ? "EXACT" : "NEXT_LARGER",
        requestedJibM,
        selectedReeving,
        usedDefaultJib,
        defaultJibProvenance,
    );
}
