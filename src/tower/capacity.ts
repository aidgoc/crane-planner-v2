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
    LoadChartRow,
    ModelId,
    Provenance,
    SourceMetadata,
    SourcedProvenance,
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
    readonly jibM?: number | null;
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

function success(
    crane: CraneCatalogueEntry,
    row: LoadChartRow,
    point: LoadChartPoint,
    requestedRadiusM: number,
    method: CapacityLookupMethod,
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
                usedDefaultJib,
                defaultJibProvenance,
                requestedRadiusM,
            },
        );
    }

    return {
        status: "OK",
        craneId: crane.id,
        modelId: crane.modelId,
        jibM: row.jibM.value,
        usedDefaultJib,
        defaultJibProvenance,
        requestedRadiusM,
        chartRadiusM: point.radiusM.value,
        capacityT: point.capacityT.value,
        method,
        chartRadiusProvenance: point.radiusM.provenance,
        capacityProvenance: point.capacityT.provenance,
        sourceId,
        source,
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
            crane,
            "UNSUPPORTED",
            "unsupported-crane-type",
            `Crane "${crane.id}" is a ${crane.craneType}; the current capacity engine supports trolley-jib cranes only.`,
            {
                jibM: finiteNumberOrNull(jibM),
                requestedRadiusM: finiteNumberOrNull(radiusM),
            },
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
                crane,
                "INVALID",
                "invalid-jib",
                "The jib length must be a finite positive number in metres.",
                {
                    jibM: finiteNumberOrNull(jibM),
                    requestedRadiusM: finiteNumberOrNull(radiusM),
                },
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
                crane,
                "INVALID",
                "default-jib-not-published",
                `Default jib ${selectedJibM} m does not identify a published load-chart row for "${crane.id}".`,
                {
                    jibM: finiteNumberOrNull(selectedJibM),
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
        usedDefaultJib,
        defaultJibProvenance,
    );
}
