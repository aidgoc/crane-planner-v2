/**
 * Pure tower-crane capacity lookup over a validated catalogue entry.
 *
 * The engine reads only the published `loadChart` rows. It selects an exact
 * published jib configuration, applies conservative next-larger-radius
 * selection between published points, and never interpolates or extrapolates.
 * It does not evaluate picks, loads, utilisation, wind or PASS/FAIL verdicts.
 */
import type {
    CraneCatalogueEntry,
    CraneId,
    CraneSourceId,
    LoadChartPoint,
    ModelId,
    Provenance,
    SourceMetadata,
    SourcedProvenance,
    UserSuppliedCrane,
    UserSuppliedProvenance,
} from "./types";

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
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly chartRadiusM: number;
    readonly capacityT: number;
    readonly method: CapacityLookupMethod;
    readonly chartRadiusProvenance: SourcedProvenance;
    readonly capacityProvenance: SourcedProvenance;
    readonly sourceId: CraneSourceId;
    readonly source: SourceMetadata;
}

/**
 * Capacity lookup success for a user-supplied chart. Carries `USER_INPUT`
 * provenance and has no catalogue source metadata (`sourceId` and `source`
 * are `null`).
 */
export interface UserCapacityLookupSuccess {
    readonly status: "OK";
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly chartRadiusM: number;
    readonly capacityT: number;
    readonly method: CapacityLookupMethod;
    readonly chartRadiusProvenance: UserSuppliedProvenance;
    readonly capacityProvenance: UserSuppliedProvenance;
    readonly sourceId: null;
    readonly source: null;
}

export type UserCapacityLookupResult =
    | UserCapacityLookupSuccess
    | CapacityLookupFailure;

export interface CapacityLookupFailure {
    readonly status: Exclude<CapacityLookupStatus, "OK">;
    readonly issue: CapacityLookupIssue;
    readonly message: string;
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number | null;
    readonly chartRadiusM: null;
    readonly capacityT: null;
    readonly method: null;
}

export type CapacityLookupResult =
    | CapacityLookupSuccess
    | CapacityLookupFailure;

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
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM?: number | null;
    readonly usedDefaultJib?: boolean;
    readonly defaultJibProvenance?: Provenance | null;
    readonly requestedRadiusM?: number | null;
}

function finiteNumberOrNull(value: unknown): number | null {
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function failure(
    context: FailureContext,
    status: CapacityLookupFailure["status"],
    issue: CapacityLookupIssue,
    message: string,
): CapacityLookupFailure {
    return {
        status,
        issue,
        message,
        craneId: context.craneId,
        modelId: context.modelId,
        jibM: context.jibM ?? null,
        usedDefaultJib: context.usedDefaultJib ?? false,
        defaultJibProvenance: context.defaultJibProvenance ?? null,
        requestedRadiusM: context.requestedRadiusM ?? null,
        chartRadiusM: null,
        capacityT: null,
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

interface SuccessParams {
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly chartRadiusM: number;
    readonly capacityT: number;
    readonly method: CapacityLookupMethod;
    readonly chartRadiusProvenance: SourcedProvenance;
    readonly capacityProvenance: SourcedProvenance;
    readonly sourceId: CraneSourceId;
    readonly source: SourceMetadata;
}

function success(params: SuccessParams): CapacityLookupSuccess {
    return {
        status: "OK",
        craneId: params.craneId,
        modelId: params.modelId,
        jibM: params.jibM,
        usedDefaultJib: params.usedDefaultJib,
        defaultJibProvenance: params.defaultJibProvenance,
        requestedRadiusM: params.requestedRadiusM,
        chartRadiusM: params.chartRadiusM,
        capacityT: params.capacityT,
        method: params.method,
        chartRadiusProvenance: params.chartRadiusProvenance,
        capacityProvenance: params.capacityProvenance,
        sourceId: params.sourceId,
        source: params.source,
    };
}

/**
 * Core lookup result without provenance. Provenance and source metadata are
 * attached by the caller (`capacityAtt` for catalogue charts,
 * `capacityAtUserChart` for user-supplied charts).
 */
interface CapacityLookupCore {
    readonly status: "OK";
    readonly jibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly chartRadiusM: number;
    readonly capacityT: number;
    readonly method: CapacityLookupMethod;
}

interface CapacityLookupCoreFailure {
    readonly status: Exclude<CapacityLookupStatus, "OK">;
    readonly issue: CapacityLookupIssue;
    readonly message: string;
    readonly jibM: number | null;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number | null;
}

type CapacityLookupCoreResult =
    | CapacityLookupCore
    | CapacityLookupCoreFailure;

/**
 * Shared core capacity lookup.
 *
 * Performs radius validation, range checks, and next-larger-radius point
 * selection without interpolation. The caller supplies provenance and source
 * resolution so both catalogue and user-supplied charts produce identical
 * lookup behaviour with different provenance labels.
 */
interface LookupCapacityParams {
    readonly craneId: CraneId;
    readonly modelId: ModelId;
    readonly jibM: number;
    readonly usedDefaultJib: boolean;
    readonly defaultJibProvenance: Provenance | null;
    readonly requestedRadiusM: number;
    readonly minRadiusM: number;
    readonly points: readonly { readonly radiusM: number; readonly capacityT: number }[];
    readonly supportsDocumentedPlateau: boolean;
}

function lookupCapacity(params: LookupCapacityParams): CapacityLookupCoreResult {
    const {
        modelId,
        jibM,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM,
        minRadiusM,
        points,
        supportsDocumentedPlateau,
    } = params;

    const coreFailure = (
        status: CapacityLookupFailure["status"],
        issue: CapacityLookupIssue,
        message: string,
        jibM: number | null,
        requestedRadiusM: number | null,
    ): CapacityLookupCoreFailure => ({
        status,
        issue,
        message,
        jibM,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM,
    });

    const firstPoint = points[0];
    const lastPoint = points[points.length - 1];

    if (
        typeof requestedRadiusM !== "number" ||
        !Number.isFinite(requestedRadiusM) ||
        requestedRadiusM <= 0
    ) {
        return coreFailure(
            "INVALID",
            "invalid-radius",
            "The hook radius must be a finite positive number in metres.",
            jibM,
            requestedRadiusM,
        );
    }

    if (requestedRadiusM < minRadiusM) {
        return coreFailure(
            "OUT_OF_RANGE",
            "radius-below-minimum",
            `Radius ${requestedRadiusM} m is below the published minimum radius ${minRadiusM} m for the ${jibM} m jib.`,
            jibM,
            requestedRadiusM,
        );
    }

    if (requestedRadiusM > jibM) {
        return coreFailure(
            "OUT_OF_RANGE",
            "radius-above-jib",
            `Radius ${requestedRadiusM} m exceeds the installed ${jibM} m jib.`,
            jibM,
            requestedRadiusM,
        );
    }

    if (firstPoint === undefined || lastPoint === undefined) {
        return coreFailure(
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `The ${jibM} m jib has no published chart points.`,
            jibM,
            requestedRadiusM,
        );
    }

    if (requestedRadiusM > lastPoint.radiusM) {
        return coreFailure(
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `Radius ${requestedRadiusM} m is beyond the last published chart radius ${lastPoint.radiusM} m for the ${jibM} m jib.`,
            jibM,
            requestedRadiusM,
        );
    }

    if (requestedRadiusM < firstPoint.radiusM) {
        if (!supportsDocumentedPlateau) {
            return coreFailure(
                "OUT_OF_RANGE",
                "plateau-not-documented",
                `No documented capacity plateau covers radius ${requestedRadiusM} m between the ${minRadiusM} m minimum and the first published chart point ${firstPoint.radiusM} m for model "${modelId}".`,
                jibM,
                requestedRadiusM,
            );
        }

        return {
            status: "OK",
            jibM,
            usedDefaultJib,
            defaultJibProvenance,
            requestedRadiusM,
            chartRadiusM: firstPoint.radiusM,
            capacityT: firstPoint.capacityT,
            method: "PLATEAU",
        };
    }

    const point = points.find((candidate) => candidate.radiusM >= requestedRadiusM);

    if (point === undefined) {
        return coreFailure(
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
            `Radius ${requestedRadiusM} m is beyond the last published chart radius ${lastPoint.radiusM} m for the ${jibM} m jib.`,
            jibM,
            requestedRadiusM,
        );
    }

    return {
        status: "OK",
        jibM,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM,
        chartRadiusM: point.radiusM,
        capacityT: point.capacityT,
        method: point.radiusM === requestedRadiusM ? "EXACT" : "NEXT_LARGER",
    };
}

/**
 * Looks up the published base capacity for a tower crane at a hook radius.
 *
 * `radiusM` is required. `jibM` is optional: when omitted or explicitly
 * `undefined`, the crane's catalogue default jib is used and its provenance is
 * retained in the result. Any other explicitly supplied value must be an exact
 * published jib configuration.
 */
export function capacityAt(
    crane: CraneCatalogueEntry,
    radiusM: number,
    jibM?: number,
): CapacityLookupResult {
    if (crane.craneType !== "trolley-jib") {
        return failure(
            { craneId: crane.id, modelId: crane.modelId },
            "UNSUPPORTED",
            "unsupported-crane-type",
            `Crane "${crane.id}" is a ${crane.craneType}; the current capacity engine supports trolley-jib cranes only.`,
        );
    }

    let selectedJibM: number;
    let usedDefaultJib: boolean;
    let defaultJibProvenance: Provenance | null = null;

    if (jibM === undefined) {
        selectedJibM = crane.defaultJibM.value;
        usedDefaultJib = true;
        defaultJibProvenance = crane.defaultJibM.provenance;
    } else {
        if (
            typeof jibM !== "number" ||
            !Number.isFinite(jibM) ||
            jibM <= 0
        ) {
            return failure(
                {
                    craneId: crane.id,
                    modelId: crane.modelId,
                    jibM: finiteNumberOrNull(jibM),
                    requestedRadiusM: finiteNumberOrNull(radiusM),
                },
                "INVALID",
                "invalid-jib",
                "The jib length must be a finite positive number in metres.",
            );
        }

        selectedJibM = jibM;
        usedDefaultJib = false;
    }

    const row = crane.loadChart.find(
        (candidate) => candidate.jibM.value === selectedJibM,
    );

    if (row === undefined) {
        if (usedDefaultJib) {
            return failure(
                {
                    craneId: crane.id,
                    modelId: crane.modelId,
                    jibM: finiteNumberOrNull(selectedJibM),
                    usedDefaultJib,
                    defaultJibProvenance,
                    requestedRadiusM: finiteNumberOrNull(radiusM),
                },
                "INVALID",
                "default-jib-not-published",
                `Default jib ${selectedJibM} m does not identify a published load-chart row for "${crane.id}".`,
            );
        }

        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                jibM: selectedJibM,
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
            "INVALID",
            "jib-outside-published-range",
            `Jib ${selectedJibM} m is not an exact published load-chart configuration for "${crane.id}".`,
        );
    }

    const supportsPlateau = row.points[0] !== undefined
        ? supportsDocumentedPlateau(crane, row.points[0])
        : false;

    const points = row.points.map((point) => ({
        radiusM: point.radiusM.value,
        capacityT: point.capacityT.value,
    }));

    const core = lookupCapacity({
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: selectedJibM,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM: radiusM,
        minRadiusM: row.minRadiusM.value,
        points,
        supportsDocumentedPlateau: supportsPlateau,
    });

    if (core.status !== "OK") {
        return failure(
            {
                craneId: crane.id,
                modelId: crane.modelId,
                jibM: core.jibM,
                usedDefaultJib: core.usedDefaultJib,
                defaultJibProvenance: core.defaultJibProvenance,
                requestedRadiusM: core.requestedRadiusM,
            },
            core.status,
            core.issue,
            core.message,
        );
    }

    // Find the selected point to attach catalogue source provenance.
    const point = row.points.find((p) => p.radiusM.value === core.chartRadiusM)!;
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
            {
                craneId: crane.id,
                modelId: crane.modelId,
                jibM: core.jibM,
                usedDefaultJib: core.usedDefaultJib,
                defaultJibProvenance: core.defaultJibProvenance,
                requestedRadiusM: core.requestedRadiusM,
            },
            "INVALID",
            "missing-source-metadata",
            `The selected load-chart point requires own source metadata for "${[...missingSourceIds].join(", ")}", but it is missing from crane "${crane.id}".`,
        );
    }

    return success({
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: core.jibM,
        usedDefaultJib: core.usedDefaultJib,
        defaultJibProvenance: core.defaultJibProvenance,
        requestedRadiusM: core.requestedRadiusM,
        chartRadiusM: core.chartRadiusM,
        capacityT: core.capacityT,
        method: core.method,
        chartRadiusProvenance: point.radiusM.provenance,
        capacityProvenance: point.capacityT.provenance,
        sourceId,
        source,
    });
}

/**
 * Looks up the base capacity for a user-supplied crane at a hook radius.
 *
 * Uses the same next-larger-radius, no-interpolation lookup behaviour as
 * `capacityAt`. User-supplied charts carry `USER_INPUT` provenance and have
 * no catalogue source metadata (`sourceId` and `source` are `null`).
 */
export function capacityAtUserChart(
    crane: UserSuppliedCrane,
    radiusM: number,
    jibM?: number,
): UserCapacityLookupResult {
    const selectedJibM = jibM ?? crane.loadChart[0]?.jibM ?? 0;

    const row = crane.loadChart.find(
        (candidate) => candidate.jibM === selectedJibM,
    );

    if (row === undefined) {
        return failure(
            { craneId: crane.id, modelId: crane.modelId },
            "INVALID",
            "jib-outside-published-range",
            `Jib ${selectedJibM} m is not a configured load-chart jib for user-supplied crane "${crane.id}".`,
        );
    }

    const points = row.points.map((point) => ({
        radiusM: point.radiusM,
        capacityT: point.capacityT,
    }));

    const core = lookupCapacity({
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: selectedJibM,
        usedDefaultJib: false,
        defaultJibProvenance: null,
        requestedRadiusM: radiusM,
        minRadiusM: row.minRadiusM,
        points,
        supportsDocumentedPlateau: false,
    });

    if (core.status !== "OK") {
        return {
            status: core.status,
            issue: core.issue,
            message: core.message,
            craneId: crane.id,
            modelId: crane.modelId,
            jibM: core.jibM,
            usedDefaultJib: core.usedDefaultJib,
            defaultJibProvenance: core.defaultJibProvenance,
            requestedRadiusM: core.requestedRadiusM,
            chartRadiusM: null,
            capacityT: null,
            method: null,
        };
    }

    const userProvenance: UserSuppliedProvenance = {
        kind: "user",
        basis: "User-supplied load chart",
    };

    return {
        status: "OK",
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: core.jibM,
        usedDefaultJib: core.usedDefaultJib,
        defaultJibProvenance: core.defaultJibProvenance,
        requestedRadiusM: core.requestedRadiusM,
        chartRadiusM: core.chartRadiusM,
        capacityT: core.capacityT,
        method: core.method,
        chartRadiusProvenance: userProvenance,
        capacityProvenance: userProvenance,
        sourceId: null,
        source: null,
    };
}
