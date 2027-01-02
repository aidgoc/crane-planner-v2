import loadChart from "../../data/mobile/gmk5250l-1-load-chart.json";

export interface MobileCraneConfiguration {
    readonly crane: string;
    readonly counterweightT: number;
    readonly outriggerWidthM: number;
    readonly outriggers: string;
    readonly workingSectorDeg: number;
    readonly standard: string;
}

export interface MobileCraneChartSource {
    readonly document: string;
    readonly publisher: string;
    readonly page: number;
    readonly url: string;
}

interface MobileCraneLoadChart {
    readonly schemaVersion: number;
    readonly configuration: MobileCraneConfiguration;
    readonly source: MobileCraneChartSource;
    readonly boomLengthsM: readonly number[];
    readonly radiiM: readonly number[];
    readonly capacitiesT: Readonly<Record<string, readonly (number | null)[]>>;
}

const CHART: MobileCraneLoadChart = loadChart;

export const GMK5250L_1_CHART_CONFIGURATION = CHART.configuration;
export const MOBILE_CRANE_CHART_SOURCE = CHART.source;
export const MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M = 1e-9;

export function describeMobileCraneChartConfiguration(): string {
    const configuration = CHART.configuration;
    return `${configuration.counterweightT} t counterweight, ${configuration.outriggerWidthM} m outrigger width, ${configuration.outriggers} outriggers, ${configuration.workingSectorDeg}° working sector`;
}

export function getMobileCraneChartSource(): MobileCraneChartSource {
    return CHART.source;
}

/** Read-only radii and boom lengths published in the loaded chart. */
export function getMobileCraneChartDimensions(): { readonly radiiM: readonly number[]; readonly boomLengthsM: readonly number[] } {
    return { radiiM: CHART.radiiM, boomLengthsM: CHART.boomLengthsM };
}

/** Read-only published capacity at an exact chart cell, or null for a blank cell. */
export function getMobileCraneChartCell(boomLengthM: number, radiusM: number): number | null {
    const boomIndex = CHART.boomLengthsM.indexOf(boomLengthM);
    const radiusIndex = CHART.radiiM.findIndex((listed) => Math.abs(listed - radiusM) <= MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M);
    if (boomIndex < 0 || radiusIndex < 0) return null;
    return CHART.capacitiesT[CHART.boomLengthsM[boomIndex]!.toFixed(1)]?.[radiusIndex] ?? null;
}

export type CapacityUnavailableReason =
    | "unsupported-configuration"
    | "unlisted-boom-length"
    | "unlisted-radius"
    | "blank-cell";

interface CapacityLookupResultBase {
    readonly configuration: MobileCraneConfiguration;
    readonly requestedConfiguration: MobileCraneConfiguration;
    readonly source: MobileCraneChartSource;
    readonly boomLengthM: number;
    readonly radiusM: number;
}

export interface AvailableCapacityResult extends CapacityLookupResultBase {
    readonly status: "available";
    readonly capacityT: number;
}

export interface CapacityNotAvailableResult extends CapacityLookupResultBase {
    readonly status: "not-available";
    readonly reason: CapacityUnavailableReason;
    readonly message: string;
    readonly capacityT: null;
}

export type MobileCapacityLookupResult =
    | AvailableCapacityResult
    | CapacityNotAvailableResult;

export interface MobileCapacityLookupInput {
    readonly boomLengthM: number;
    readonly radiusM: number;
    readonly configuration?: MobileCraneConfiguration;
}

function assertFiniteNonNegative(name: string, value: number): void {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new RangeError(`${name} must be a finite number that is 0 or greater.`);
    }
}

function matchesConfiguration(
    requested: MobileCraneConfiguration,
    supported: MobileCraneConfiguration,
): boolean {
    return (
        requested.crane === supported.crane &&
        requested.counterweightT === supported.counterweightT &&
        requested.outriggerWidthM === supported.outriggerWidthM &&
        requested.outriggers === supported.outriggers &&
        requested.workingSectorDeg === supported.workingSectorDeg &&
        requested.standard === supported.standard
    );
}

function notAvailable(
    requestedConfiguration: MobileCraneConfiguration,
    boomLengthM: number,
    radiusM: number,
    reason: CapacityUnavailableReason,
    message: string,
): CapacityNotAvailableResult {
    return {
        status: "not-available",
        reason,
        message,
        capacityT: null,
        configuration: CHART.configuration,
        requestedConfiguration,
        source: CHART.source,
        boomLengthM,
        radiusM,
    };
}

/**
 * Looks up a published mobile-crane capacity at an exact boom-length/radius
 * cell. Working radius is horizontal distance from the rotation axis to the
 * load line; the caller supplies the coordinates and no 0.8 m offset is used.
 *
 * This general Product Guide reference does not replace the actual crane's
 * operating load chart or operating instructions.
 *
 * @throws RangeError when boom length or radius is non-finite or negative.
 */
export function lookupMobileCraneCapacity(
    input: MobileCapacityLookupInput,
): MobileCapacityLookupResult {
    assertFiniteNonNegative("boomLengthM", input.boomLengthM);
    assertFiniteNonNegative("radiusM", input.radiusM);

    const requestedConfiguration = input.configuration ?? CHART.configuration;
    const resultContext = {
        requestedConfiguration,
        boomLengthM: input.boomLengthM,
        radiusM: input.radiusM,
    };

    if (!matchesConfiguration(requestedConfiguration, CHART.configuration)) {
        return notAvailable(
            requestedConfiguration,
            input.boomLengthM,
            input.radiusM,
            "unsupported-configuration",
            "The requested crane configuration is not available in this chart.",
        );
    }

    const boomIndex = CHART.boomLengthsM.indexOf(input.boomLengthM);
    if (boomIndex < 0) {
        return notAvailable(
            requestedConfiguration,
            input.boomLengthM,
            input.radiusM,
            "unlisted-boom-length",
            `Boom length ${input.boomLengthM} m is not listed in this chart.`,
        );
    }

    const selectedBoomM = CHART.boomLengthsM[boomIndex];
    if (selectedBoomM === undefined) {
        throw new Error(`Load-chart data is missing the boom at index ${boomIndex}.`);
    }

    const radiusIndex = CHART.radiiM.findIndex(
        (listedRadiusM) =>
            Math.abs(input.radiusM - listedRadiusM) <=
            MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M,
    );
    if (radiusIndex < 0) {
        return notAvailable(
            requestedConfiguration,
            input.boomLengthM,
            input.radiusM,
            "unlisted-radius",
            `Working radius ${input.radiusM} m is not listed in this chart.`,
        );
    }

    const boomKey = selectedBoomM.toFixed(1);
    const row = CHART.capacitiesT[boomKey];
    if (row === undefined) {
        throw new Error(`Load-chart data is missing the ${boomKey} m boom row.`);
    }

    const capacityT = row[radiusIndex];
    if (capacityT === undefined) {
        throw new Error(
            `Load-chart data is missing the ${input.radiusM} m radius cell for the ${boomKey} m boom.`,
        );
    }

    if (capacityT === null) {
        return notAvailable(
            requestedConfiguration,
            input.boomLengthM,
            input.radiusM,
            "blank-cell",
            `No capacity is published for a ${input.boomLengthM} m boom at ${input.radiusM} m radius.`,
        );
    }

    return {
        status: "available",
        capacityT,
        ...resultContext,
        configuration: CHART.configuration,
        source: CHART.source,
    };
}
