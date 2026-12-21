/**
 * M4: Mobile crane ground bearing pressure and stability / uplift verdict.
 *
 * Units:
 * - Pad reactions (R_i): tonnes (t).
 * - Pad contact area (A): square metres (m^2).
 * - Bearing pressure (p) and allowable soil bearing capacity (q_allow): t/m^2,
 *   with SI kPa conversion using standard gravity g = 9.80665 kN/t.
 *
 * Sources (data/mobile/SOURCES.md):
 * - Ground bearing pressure: p = R / A (STANDARD STATICS).
 * - Allowable bearing capacity q_allow: user-entered parameter in t/m^2 (no invented soil values).
 * - Standard gravity g = 9.80665 kN/t: BIPM / SI definition (VERIFIED).
 * - Tipping / uplift: any pad reaction < 0 indicates loss of contact and incipient overturning
 *   (STANDARD STATICS).
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import {
    calculatePadReactions,
    type OutriggerPadId,
    type PadReactionInput,
    type PadReactionResult,
} from "./outriggers";

/** BIPM / SI standard gravity conversion factor (kN per tonne-force; also t/m^2 -> kPa). */
export const STANDARD_GRAVITY_KN_PER_TONNE = 9.80665;

export type CheckVerdict = "PASS" | "FAIL";

const PAD_IDS: readonly OutriggerPadId[] = ["FL", "FR", "RL", "RR"];

/** Inputs for evaluating ground bearing pressure and uplift stability from pad reactions. */
export interface GroundBearingInput {
    /** Vertical pad reactions in tonnes (t), typically from M3 `calculatePadReactions`. */
    readonly reactions: Readonly<Record<OutriggerPadId, number>>;
    /** Effective bearing area per outrigger pad / mat in m^2 (> 0). */
    readonly padAreaM2: number;
    /** User-supplied allowable soil bearing capacity q_allow in t/m^2 (> 0). */
    readonly allowableBearingTM2: number;
}

/** Combined M3 + M4 input starting from crane weight, outrigger spreads, and eccentricities. */
export interface OutriggerGroundBearingInput extends PadReactionInput {
    /** Effective bearing area per outrigger pad / mat in m^2 (> 0). */
    readonly padAreaM2: number;
    /** User-supplied allowable soil bearing capacity q_allow in t/m^2 (> 0). */
    readonly allowableBearingTM2: number;
}

/** Per-pad bearing pressure and uplift assessment. */
export interface PadBearingAssessment {
    readonly id: OutriggerPadId;
    /** Vertical pad reaction R_i in tonnes (t). Negative indicates uplift. */
    readonly reactionT: number;
    /** Contact bearing pressure p_i = max(0, R_i) / A in t/m^2. */
    readonly pressureTM2: number;
    /** Contact bearing pressure in kPa (p_i * 9.80665). */
    readonly pressureKPa: number;
    /** Ratio p_i / q_allow (0 when pad is in uplift). */
    readonly utilisation: number;
    /** True when p_i > q_allow. */
    readonly exceedsAllowable: boolean;
    /** True when R_i < 0 (loss of contact / incipient overturning). */
    readonly isUplift: boolean;
}

/** Overall M4 ground bearing and stability verdict. */
export interface GroundBearingResult {
    readonly pads: Readonly<Record<OutriggerPadId, PadBearingAssessment>>;
    readonly padAreaM2: number;
    readonly allowableBearingTM2: number;
    readonly allowableBearingKPa: number;
    /** Pad experiencing the highest downward bearing pressure. */
    readonly governingPad: OutriggerPadId;
    readonly maxPressureTM2: number;
    readonly maxPressureKPa: number;
    /** Maximum bearing utilisation (maxPressureTM2 / allowableBearingTM2). */
    readonly utilisation: number;
    readonly upliftPads: readonly OutriggerPadId[];
    readonly exceedingPads: readonly OutriggerPadId[];
    readonly hasUplift: boolean;
    readonly stabilityVerdict: CheckVerdict;
    readonly bearingVerdict: CheckVerdict;
    readonly verdict: CheckVerdict;
    readonly reasons: readonly string[];
}

/** Combined M3 reaction + M4 ground bearing result. */
export interface OutriggerGroundBearingEvaluation extends GroundBearingResult {
    readonly padReactions: PadReactionResult;
}

function assertFiniteNumber(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertPositiveNumber(name: string, value: number): void {
    assertFiniteNumber(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than 0.`);
    }
}

/** Converts bearing pressure from tonnes/m^2 to kPa using BIPM standard gravity. */
export function tonnesPerSqMToKPa(pressureTM2: number): number {
    assertFiniteNumber("pressureTM2", pressureTM2);
    return pressureTM2 * STANDARD_GRAVITY_KN_PER_TONNE;
}

/** Converts bearing pressure from kPa to tonnes/m^2 using BIPM standard gravity. */
export function kPaToTonnesPerSqM(pressureKPa: number): number {
    assertFiniteNumber("pressureKPa", pressureKPa);
    return pressureKPa / STANDARD_GRAVITY_KN_PER_TONNE;
}

/**
 * Evaluates M4 pad ground bearing pressures (`p = R / A`) against user-supplied
 * allowable soil bearing capacity (`q_allow`), and checks for uplift / tipping (`R < 0`).
 *
 * When any pad is in uplift (`R < 0`), `stabilityVerdict`, `bearingVerdict`, and overall
 * `verdict` are all `"FAIL"` because the rigid-plate linear distribution cannot safely pass
 * once a pad loses ground contact.
 *
 * @throws RangeError if reactions are non-finite or `padAreaM2` / `allowableBearingTM2` <= 0.
 */
export function evaluateGroundBearing(input: GroundBearingInput): GroundBearingResult {
    assertPositiveNumber("padAreaM2", input.padAreaM2);
    assertPositiveNumber("allowableBearingTM2", input.allowableBearingTM2);

    for (const id of PAD_IDS) {
        assertFiniteNumber(`reactions.${id}`, input.reactions[id]);
    }

    const { padAreaM2, allowableBearingTM2 } = input;
    const allowableBearingKPa = tonnesPerSqMToKPa(allowableBearingTM2);

    const assessments = {} as Record<OutriggerPadId, PadBearingAssessment>;
    const upliftPads: OutriggerPadId[] = [];
    const exceedingPads: OutriggerPadId[] = [];

    let governingPad: OutriggerPadId = "FL";
    let maxPressureTM2 = Number.NEGATIVE_INFINITY;

    for (const id of PAD_IDS) {
        const reactionT = input.reactions[id];
        const isUplift = reactionT < 0;
        // Uplifted pads lose ground contact and apply zero downward contact pressure.
        const pressureTM2 = isUplift ? 0 : reactionT / padAreaM2;
        const pressureKPa = tonnesPerSqMToKPa(pressureTM2);
        const utilisation = pressureTM2 / allowableBearingTM2;
        const exceedsAllowable = pressureTM2 > allowableBearingTM2;

        if (isUplift) {
            upliftPads.push(id);
        }
        if (exceedsAllowable) {
            exceedingPads.push(id);
        }
        if (pressureTM2 > maxPressureTM2) {
            maxPressureTM2 = pressureTM2;
            governingPad = id;
        }

        assessments[id] = {
            id,
            reactionT,
            pressureTM2,
            pressureKPa,
            utilisation,
            exceedsAllowable,
            isUplift,
        };
    }

    const hasUplift = upliftPads.length > 0;
    const stabilityVerdict: CheckVerdict = hasUplift ? "FAIL" : "PASS";
    const bearingVerdict: CheckVerdict =
        !hasUplift && exceedingPads.length === 0 ? "PASS" : "FAIL";
    const verdict: CheckVerdict =
        stabilityVerdict === "PASS" && bearingVerdict === "PASS" ? "PASS" : "FAIL";

    const reasons: string[] = [];
    if (hasUplift) {
        reasons.push(
            `Uplift / incipient overturning detected on pad(s): ${upliftPads.join(", ")} (reaction < 0).`,
        );
    }
    if (exceedingPads.length > 0) {
        reasons.push(
            `Bearing pressure exceeds allowable ${allowableBearingTM2} t/m^2 on pad(s): ${exceedingPads.join(", ")}.`,
        );
    }

    return {
        pads: assessments,
        padAreaM2,
        allowableBearingTM2,
        allowableBearingKPa,
        governingPad,
        maxPressureTM2,
        maxPressureKPa: tonnesPerSqMToKPa(maxPressureTM2),
        utilisation: maxPressureTM2 / allowableBearingTM2,
        upliftPads,
        exceedingPads,
        hasUplift,
        stabilityVerdict,
        bearingVerdict,
        verdict,
        reasons,
    };
}

/**
 * Convenience pipeline chaining M3 (`calculatePadReactions`) into M4 (`evaluateGroundBearing`).
 */
export function evaluateOutriggerGroundBearing(
    input: OutriggerGroundBearingInput,
): OutriggerGroundBearingEvaluation {
    const padReactions = calculatePadReactions({
        totalWeight: input.totalWeight,
        lengthSpread: input.lengthSpread,
        widthSpread: input.widthSpread,
        eccentricityX: input.eccentricityX,
        eccentricityY: input.eccentricityY,
    });
    const groundBearing = evaluateGroundBearing({
        reactions: padReactions.reactions,
        padAreaM2: input.padAreaM2,
        allowableBearingTM2: input.allowableBearingTM2,
    });

    return {
        ...groundBearing,
        padReactions,
    };
}
