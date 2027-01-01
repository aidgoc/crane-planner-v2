import { evaluateOutriggerGroundBearing } from "./groundBearing";
import type { OutriggerPadId } from "./outriggers";
import { calculateHorizontalDistance, type PlanPoint } from "./radius";

export type MobileStabilityStatus = "PASS" | "FAIL" | "NOT_CHECKED" | "INVALID";

/**
 * Inputs for the mobile ground bearing and outrigger stability check (BRIEF M3 and M4).
 * The crane weight, outrigger spreads, pad area and allowable ground pressure are USER INPUTS:
 * the project has no sourced values for them.
 */
export interface MobileStabilityInput {
    readonly craneM: PlanPoint;
    readonly pickM: PlanPoint;
    readonly setM: PlanPoint;
    /** Crane weight in working order, including counterweight, in tonnes. */
    readonly craneWeightT: number;
    readonly loadT: number;
    /** Rigging and hook block, in tonnes. */
    readonly riggingT: number;
    readonly lengthSpreadM: number;
    readonly widthSpreadM: number;
    readonly padAreaM2: number;
    readonly allowableBearingTM2: number;
}

export interface MobileStabilityResult {
    readonly status: MobileStabilityStatus;
    readonly message: string;
    /** The larger of the pick and set radii, in metres. */
    readonly loadRadiusM: number | null;
    readonly totalWeightT: number | null;
    /** Eccentricity of the combined centre of gravity from the outrigger centre, in metres. */
    readonly eccentricityM: number | null;
    readonly governingPad: OutriggerPadId | null;
    readonly minReactionT: number | null;
    readonly maxReactionT: number | null;
    readonly maxPressureKPa: number | null;
    readonly allowableKPa: number | null;
    readonly utilisation: number | null;
    readonly upliftPads: readonly OutriggerPadId[];
}

function result(
    status: MobileStabilityStatus,
    message: string,
    values: Partial<MobileStabilityResult> = {},
): MobileStabilityResult {
    return {
        status,
        message,
        loadRadiusM: null,
        totalWeightT: null,
        eccentricityM: null,
        governingPad: null,
        minReactionT: null,
        maxReactionT: null,
        maxPressureKPa: null,
        allowableKPa: null,
        utilisation: null,
        upliftPads: [],
        ...values,
    };
}

/**
 * Checks outrigger pad reactions, ground bearing pressure and uplift for the lift.
 *
 * Model (ASSUMPTIONS, stated in the panel):
 * - The crane's own weight acts at the outrigger centre (the slew centre).
 * - The lifted load and rigging act at the larger of the pick and set radii.
 * - The carrier heading is not modelled, so the load is placed in the worst direction
 *   relative to the pads. With a = 1/L and b = 1/B, the pad reaction change is
 *   (W e / 2) (|cos t| a + |sin t| b), which is largest at tan t = b / a and equals
 *   (W e / 2) sqrt(a^2 + b^2). Passing here therefore holds for any carrier heading.
 * The pad reactions and pressures come from the M3 and M4 modules (STANDARD STATICS).
 *
 * A PASS covers pad lift-off and ground pressure only. It is not the manufacturer's tipping
 * stability or load-chart rating. Wind and dynamic effects are not modelled, and taking the crane
 * weight at the outrigger centre can be non-conservative.
 */
export function evaluateMobileStability(input: MobileStabilityInput): MobileStabilityResult {
    const numbers = [
        input?.craneM?.x, input?.craneM?.y, input?.pickM?.x, input?.pickM?.y, input?.setM?.x, input?.setM?.y,
        input?.craneWeightT, input?.loadT, input?.riggingT, input?.lengthSpreadM, input?.widthSpreadM,
        input?.padAreaM2, input?.allowableBearingTM2,
    ];
    if (numbers.some((value) => typeof value !== "number" || !Number.isFinite(value))) {
        return result("INVALID", "Enter numbers for every field of the ground and outrigger check.");
    }
    if (input.craneWeightT <= 0) return result("INVALID", "Enter a crane weight above 0 t.");
    if (input.loadT <= 0 || input.riggingT < 0) {
        return result("INVALID", "Enter a load above 0 t and rigging of 0 t or more.");
    }
    if (input.lengthSpreadM <= 0 || input.widthSpreadM <= 0) {
        return result("INVALID", "Enter outrigger spreads above 0 m.");
    }
    if (input.padAreaM2 <= 0) return result("INVALID", "Enter a pad area above 0 m².");
    if (input.allowableBearingTM2 <= 0) return result("INVALID", "Enter an allowable ground pressure above 0 t/m².");

    const loadRadiusM = Math.max(
        calculateHorizontalDistance(input.craneM, input.pickM),
        calculateHorizontalDistance(input.craneM, input.setM),
    );
    const liftT = input.loadT + input.riggingT;
    const totalWeightT = input.craneWeightT + liftT;
    const eccentricityM = (liftT * loadRadiusM) / totalWeightT;
    const angleRad = Math.atan2(1 / input.widthSpreadM, 1 / input.lengthSpreadM);

    const evaluation = evaluateOutriggerGroundBearing({
        totalWeight: totalWeightT,
        lengthSpread: input.lengthSpreadM,
        widthSpread: input.widthSpreadM,
        eccentricityX: eccentricityM * Math.cos(angleRad),
        eccentricityY: eccentricityM * Math.sin(angleRad),
        padAreaM2: input.padAreaM2,
        allowableBearingTM2: input.allowableBearingTM2,
    });

    const values: Partial<MobileStabilityResult> = {
        loadRadiusM,
        totalWeightT,
        eccentricityM,
        governingPad: evaluation.governingPad,
        minReactionT: evaluation.padReactions.minReaction,
        maxReactionT: evaluation.padReactions.maxReaction,
        maxPressureKPa: evaluation.maxPressureKPa,
        allowableKPa: evaluation.allowableBearingKPa,
        utilisation: evaluation.utilisation,
        upliftPads: evaluation.upliftPads,
    };
    if (evaluation.verdict === "PASS") {
        return result("PASS", "No pad lifts off and the largest pad pressure is within the allowable ground pressure.", values);
    }
    const reasons: string[] = [];
    if (evaluation.hasUplift) {
        reasons.push(`Pad ${evaluation.upliftPads.join(", ")} would lift off the ground (negative reaction).`);
    }
    if (evaluation.exceedingPads.length > 0) {
        reasons.push(`Pad ${evaluation.exceedingPads.join(", ")} is above the allowable ground pressure.`);
    }
    return result("FAIL", reasons.join(" "), values);
}
