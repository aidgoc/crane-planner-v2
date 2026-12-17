import { describe, expect, test } from "vitest";
import {
    STANDARD_GRAVITY_KN_PER_TONNE,
    evaluateGroundBearing,
    evaluateOutriggerGroundBearing,
    kPaToTonnesPerSqM,
    tonnesPerSqMToKPa,
    type GroundBearingInput,
} from "../../src/mobile/groundBearing";

/**
 * M4: Mobile crane ground bearing pressure and stability / uplift verdict.
 *
 * Every calculation case below shows its hand-worked arithmetic in the comment
 * above it. Numeric test inputs (reactions, padAreaM2, q_allow) are TEST INPUTS
 * (per data/mobile/SOURCES.md, not invented soil or crane dimensions).
 */

describe("M4 hand-worked cases: pad bearing pressure and stability verdict", () => {
    // Case 1 (Symmetric passing case):
    //   Test inputs: FL = FR = RL = RR = 30.0 t, padAreaM2 = 2.0 m^2, q_allow = 20.0 t/m^2.
    //   Hand calculation:
    //     p_i = R_i / A = 30.0 / 2.0 = 15.0 t/m^2 on every pad.
    //     p_i (kPa) = 15.0 * 9.80665 = 147.09975 kPa.
    //     q_allow (kPa) = 20.0 * 9.80665 = 196.133 kPa.
    //     utilisation = 15.0 / 20.0 = 0.75 (75%).
    //     All reactions >= 0 -> stabilityVerdict = PASS.
    //     15.0 <= 20.0 -> bearingVerdict = PASS.
    //     Overall verdict = PASS.
    test("symmetric bearing case below allowable soil capacity passes", () => {
        const result = evaluateGroundBearing({
            reactions: { FL: 30, FR: 30, RL: 30, RR: 30 },
            padAreaM2: 2.0,
            allowableBearingTM2: 20.0,
        });

        expect(result.maxPressureTM2).toBeCloseTo(15.0, 9);
        expect(result.maxPressureKPa).toBeCloseTo(147.09975, 5);
        expect(result.allowableBearingKPa).toBeCloseTo(196.133, 5);
        expect(result.utilisation).toBeCloseTo(0.75, 9);
        expect(result.hasUplift).toBe(false);
        expect(result.upliftPads).toEqual([]);
        expect(result.exceedingPads).toEqual([]);
        expect(result.stabilityVerdict).toBe("PASS");
        expect(result.bearingVerdict).toBe("PASS");
        expect(result.verdict).toBe("PASS");
        expect(result.reasons).toEqual([]);
    });

    // Case 2 (Exact allowable boundary vs exceedance):
    //   Test inputs: max R = 40.0 t, A = 2.0 m^2 -> p = 20.0 t/m^2.
    //   At q_allow = 20.0 t/m^2: p === q_allow -> PASS (utilisation = 1.0).
    //   With R_FR = 40.1 t, A = 2.0 m^2 -> p_FR = 20.05 t/m^2 > 20.0 -> FAIL (bearing only).
    test("exact allowable pressure passes and exceeding q_allow fails bearing check", () => {
        const boundary = evaluateGroundBearing({
            reactions: { FL: 40, FR: 40, RL: 20, RR: 20 },
            padAreaM2: 2.0,
            allowableBearingTM2: 20.0,
        });
        expect(boundary.maxPressureTM2).toBeCloseTo(20.0, 9);
        expect(boundary.utilisation).toBeCloseTo(1.0, 9);
        expect(boundary.bearingVerdict).toBe("PASS");
        expect(boundary.verdict).toBe("PASS");

        const exceeded = evaluateGroundBearing({
            reactions: { FL: 39.9, FR: 40.1, RL: 20, RR: 20 },
            padAreaM2: 2.0,
            allowableBearingTM2: 20.0,
        });
        expect(exceeded.governingPad).toBe("FR");
        expect(exceeded.maxPressureTM2).toBeCloseTo(20.05, 9);
        expect(exceeded.utilisation).toBeCloseTo(1.0025, 9);
        expect(exceeded.exceedingPads).toEqual(["FR"]);
        expect(exceeded.hasUplift).toBe(false);
        expect(exceeded.stabilityVerdict).toBe("PASS");
        expect(exceeded.bearingVerdict).toBe("FAIL");
        expect(exceeded.verdict).toBe("FAIL");
        expect(exceeded.reasons).toHaveLength(1);
    });

    // Case 3 (Bearing FAIL on heavily loaded corner without uplift):
    //   Test inputs: FL = 35 t, FR = 55 t, RL = 25 t, RR = 45 t, A = 2.5 m^2, q_allow = 18.0 t/m^2.
    //   Hand calculation:
    //     p_FL = 35 / 2.5 = 14.0 t/m^2 (<= 18)
    //     p_FR = 55 / 2.5 = 22.0 t/m^2 (> 18, FAIL)
    //     p_RL = 25 / 2.5 = 10.0 t/m^2 (<= 18)
    //     p_RR = 45 / 2.5 = 18.0 t/m^2 (<= 18)
    //     governingPad = FR, maxPressure = 22.0 t/m^2 = 215.7463 kPa, utilisation = 22 / 18 = 1.2222...
    test("identifies governing pad and bearing failure when pressure exceeds q_allow", () => {
        const result = evaluateGroundBearing({
            reactions: { FL: 35, FR: 55, RL: 25, RR: 45 },
            padAreaM2: 2.5,
            allowableBearingTM2: 18.0,
        });

        expect(result.governingPad).toBe("FR");
        expect(result.pads.FL.pressureTM2).toBeCloseTo(14.0, 9);
        expect(result.pads.FR.pressureTM2).toBeCloseTo(22.0, 9);
        expect(result.pads.RL.pressureTM2).toBeCloseTo(10.0, 9);
        expect(result.pads.RR.pressureTM2).toBeCloseTo(18.0, 9);
        expect(result.maxPressureTM2).toBeCloseTo(22.0, 9);
        expect(result.maxPressureKPa).toBeCloseTo(22.0 * 9.80665, 9);
        expect(result.utilisation).toBeCloseTo(22 / 18, 9);
        expect(result.exceedingPads).toEqual(["FR"]);
        expect(result.pads.RR.exceedsAllowable).toBe(false);
        expect(result.stabilityVerdict).toBe("PASS");
        expect(result.bearingVerdict).toBe("FAIL");
        expect(result.verdict).toBe("FAIL");
    });

    // Case 4 (Uplift / Tipping FAIL):
    //   Test inputs: FL = 42 t, FR = 22 t, RL = 18 t, RR = -2 t, A = 4.0 m^2, q_allow = 50.0 t/m^2.
    //   Hand calculation:
    //     RR reaction = -2.0 t < 0 -> uplift (loss of contact = incipient overturning).
    //     Uplifted pad applies 0 downward contact pressure (p_RR = 0 t/m^2).
    //     Max pressure = 42 / 4.0 = 10.5 t/m^2 (<= 50), yet stabilityVerdict = FAIL
    //     and bearingVerdict = FAIL because rigid-plate equilibrium is violated on uplift.
    test("detects uplift (negative reaction) and fails stability and overall verdict", () => {
        const result = evaluateGroundBearing({
            reactions: { FL: 42, FR: 22, RL: 18, RR: -2 },
            padAreaM2: 4.0,
            allowableBearingTM2: 50.0,
        });

        expect(result.hasUplift).toBe(true);
        expect(result.upliftPads).toEqual(["RR"]);
        expect(result.pads.RR.isUplift).toBe(true);
        expect(result.pads.RR.pressureTM2).toBe(0);
        expect(result.pads.RR.pressureKPa).toBe(0);
        expect(result.governingPad).toBe("FL");
        expect(result.maxPressureTM2).toBeCloseTo(10.5, 9);
        expect(result.stabilityVerdict).toBe("FAIL");
        expect(result.bearingVerdict).toBe("FAIL");
        expect(result.verdict).toBe("FAIL");
        expect(result.reasons[0]).toContain("RR");
    });
});

describe("M3 -> M4 combined evaluation and SI unit conversions", () => {
    // Combined hand-worked case:
    //   Test inputs: W = 160 t, L = 8 m, B = 8 m, ex = +0.5 m, ey = -1.0 m,
    //                padAreaM2 = 2.0 m^2, q_allow = 30.0 t/m^2.
    //   From M3: R_FL = 35 t, R_FR = 55 t, R_RL = 25 t, R_RR = 45 t.
    //   From M4:
    //     p_FR = 55 / 2.0 = 27.5 t/m^2 (269.682875 kPa) <= 30.0 t/m^2 -> PASS.
    //     utilisation = 27.5 / 30.0 = 11 / 12 = 0.916667.
    test("evaluateOutriggerGroundBearing chains M3 statics into M4 assessment", () => {
        const result = evaluateOutriggerGroundBearing({
            totalWeight: 160,
            lengthSpread: 8,
            widthSpread: 8,
            eccentricityX: 0.5,
            eccentricityY: -1.0,
            padAreaM2: 2.0,
            allowableBearingTM2: 30.0,
        });

        expect(result.padReactions.reactions).toEqual({
            FL: 35,
            FR: 55,
            RL: 25,
            RR: 45,
        });
        expect(result.governingPad).toBe("FR");
        expect(result.maxPressureTM2).toBeCloseTo(27.5, 9);
        expect(result.maxPressureKPa).toBeCloseTo(27.5 * STANDARD_GRAVITY_KN_PER_TONNE, 9);
        expect(result.utilisation).toBeCloseTo(27.5 / 30.0, 9);
        expect(result.verdict).toBe("PASS");
    });

    // Standard gravity BIPM check: 1 t/m^2 = 9.80665 kPa.
    test("converts accurately between t/m^2 and kPa using standard gravity 9.80665", () => {
        expect(STANDARD_GRAVITY_KN_PER_TONNE).toBe(9.80665);
        expect(tonnesPerSqMToKPa(10)).toBeCloseTo(98.0665, 9);
        expect(kPaToTonnesPerSqM(98.0665)).toBeCloseTo(10, 9);
    });
});

describe("M4 input validation and immutability", () => {
    const validInput: GroundBearingInput = {
        reactions: { FL: 25, FR: 25, RL: 25, RR: 25 },
        padAreaM2: 2.0,
        allowableBearingTM2: 20.0,
    };

    test("rejects non-positive pad area or allowable capacity with RangeError", () => {
        expect(() => evaluateGroundBearing({ ...validInput, padAreaM2: 0 })).toThrow(RangeError);
        expect(() => evaluateGroundBearing({ ...validInput, padAreaM2: -1 })).toThrow(RangeError);
        expect(() =>
            evaluateGroundBearing({ ...validInput, allowableBearingTM2: 0 }),
        ).toThrow(RangeError);
        expect(() =>
            evaluateGroundBearing({ ...validInput, allowableBearingTM2: Number.NaN }),
        ).toThrow(RangeError);
    });

    test("rejects non-finite pad reactions and unit conversion inputs with RangeError", () => {
        expect(() =>
            evaluateGroundBearing({
                ...validInput,
                reactions: { FL: Number.NaN, FR: 25, RL: 25, RR: 25 },
            }),
        ).toThrow(RangeError);
        expect(() =>
            evaluateGroundBearing({
                ...validInput,
                reactions: { FL: 25, FR: Number.POSITIVE_INFINITY, RL: 25, RR: 25 },
            }),
        ).toThrow(RangeError);
        expect(() => tonnesPerSqMToKPa(Number.NaN)).toThrow(RangeError);
        expect(() => kPaToTonnesPerSqM(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
    });

    test("does not mutate input objects", () => {
        const before = JSON.stringify(validInput);
        evaluateGroundBearing(validInput);
        expect(JSON.stringify(validInput)).toBe(before);
    });
});
