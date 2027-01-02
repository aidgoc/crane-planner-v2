import {
    getMobileCraneChartCell,
    getMobileCraneChartDimensions,
    lookupMobileCraneCapacity,
    MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M,
} from "./capacity";
import { calculateHorizontalDistance, type PlanPoint } from "./radius";

export type MobileLiftCheckStatus = "PASS" | "FAIL" | "OUT_OF_RANGE" | "NOT_CHECKED" | "INVALID";
export interface MobileLiftCheckInput {
    readonly chartSetupConfirmed: boolean;
    readonly craneM: PlanPoint;
    readonly pickM: PlanPoint;
    readonly setM: PlanPoint;
    readonly boomLengthM: number;
    readonly loadT: number;
    readonly riggingT: number;
}
export interface MobileLiftCheckResult {
    readonly status: MobileLiftCheckStatus;
    readonly message: string;
    readonly pickRadiusM: number | null;
    readonly setRadiusM: number | null;
    readonly requiredRadiusM: number | null;
    readonly governingPoint: "pick" | "set" | null;
    readonly chartRadiusM: number | null;
    readonly method: "EXACT" | "NEXT_LARGER" | null;
    readonly capacityT: number | null;
    readonly totalT: number | null;
    readonly utilisation: number | null;
    readonly source: { readonly document: string; readonly publisher: string; readonly page: number };
}

const dimensions = getMobileCraneChartDimensions();
const chartSource = lookupMobileCraneCapacity({ boomLengthM: dimensions.boomLengthsM[0]!, radiusM: dimensions.radiiM[0]! }).source;
const source = { document: chartSource.document, publisher: chartSource.publisher, page: chartSource.page };

function result(status: MobileLiftCheckStatus, message: string, values: Partial<MobileLiftCheckResult> = {}): MobileLiftCheckResult {
    return { status, message, pickRadiusM: null, setRadiusM: null, requiredRadiusM: null, governingPoint: null, chartRadiusM: null, method: null, capacityT: null, totalT: null, utilisation: null, source, ...values };
}

export function evaluateMobileLift(input: MobileLiftCheckInput): MobileLiftCheckResult {
    const values = [input?.craneM?.x, input?.craneM?.y, input?.pickM?.x, input?.pickM?.y, input?.setM?.x, input?.setM?.y, input?.boomLengthM, input?.loadT, input?.riggingT];
    if (values.some((value) => typeof value !== "number" || !Number.isFinite(value)) || input.loadT <= 0 || input.riggingT < 0 || input.boomLengthM <= 0) {
        return result("INVALID", "Enter finite coordinates, a boom length above 0 m, a load above 0 t and rigging of 0 t or more.");
    }
    if (input.chartSetupConfirmed !== true) {
        return result("NOT_CHECKED", "Confirm the crane is set up as the chart states to check capacity.");
    }
    const pickRadiusM = calculateHorizontalDistance(input.craneM, input.pickM);
    const setRadiusM = calculateHorizontalDistance(input.craneM, input.setM);
    const governingPoint: "pick" | "set" = pickRadiusM >= setRadiusM ? "pick" : "set";
    const requiredRadiusM = Math.max(pickRadiusM, setRadiusM);
    const totalT = input.loadT + input.riggingT;
    // Distance along a straight path is convex, so its maximum occurs at an endpoint.
    const base = { pickRadiusM, setRadiusM, requiredRadiusM, governingPoint, totalT };
    if (!dimensions.boomLengthsM.includes(input.boomLengthM)) {
        return result("NOT_CHECKED", `Boom length ${input.boomLengthM} m is not listed. Listed boom lengths: ${dimensions.boomLengthsM.join(", ")} m.`, base);
    }
    const nonBlank = dimensions.radiiM.filter((radiusM) => getMobileCraneChartCell(input.boomLengthM, radiusM) !== null);
    const smallest = nonBlank[0];
    const largest = dimensions.radiiM[dimensions.radiiM.length - 1]!;
    if (requiredRadiusM > largest + MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M || (smallest !== undefined && requiredRadiusM < smallest - MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M)) {
        return result("OUT_OF_RANGE", `Radius is outside the published chart for the ${input.boomLengthM} m boom.`, base);
    }
    const matched = dimensions.radiiM.find((radiusM) => Math.abs(radiusM - requiredRadiusM) <= MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M);
    const chartRadiusM = matched ?? dimensions.radiiM.find((radiusM) => radiusM >= requiredRadiusM)!;
    const method = matched === undefined ? "NEXT_LARGER" : "EXACT";
    const capacity = lookupMobileCraneCapacity({ boomLengthM: input.boomLengthM, radiusM: chartRadiusM });
    if (capacity.status !== "available") return result("OUT_OF_RANGE", `Radius is outside the published chart for the ${input.boomLengthM} m boom.`, { ...base, chartRadiusM, method });
    const utilisation = totalT / capacity.capacityT;
    const status = totalT <= capacity.capacityT ? "PASS" : "FAIL";
    return result(status, `${totalT} t against ${capacity.capacityT} t: ${(utilisation * 100).toFixed(1)}% used.`, { ...base, chartRadiusM, method, capacityT: capacity.capacityT, totalT, utilisation });
}
