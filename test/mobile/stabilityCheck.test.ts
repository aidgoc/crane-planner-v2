import { describe, expect, it } from "vitest";
import { evaluateMobileStability, type MobileStabilityInput } from "../../src/mobile/stabilityCheck";

/**
 * Hand case. Crane at (0, 0), pick (10, 0), set (6, 8): both radii are 10 m.
 * Crane 60 t, load 8 t, rigging 1 t: lift 9 t, total W = 69 t.
 * Combined eccentricity e = 9 * 10 / 69 = 1.304348 m.
 * Spreads L = 6 m, B = 8 m: sqrt(1/L^2 + 1/B^2) = sqrt(25/576) = 5/24.
 * Worst direction: change in a pad reaction = W e / 2 * 5/24 = 90 / 2 * 5/24 = 9.375 t.
 * R_max = 69 / 4 + 9.375 = 26.625 t, R_min = 17.25 - 9.375 = 7.875 t.
 * Pad area 2 m^2: p_max = 13.3125 t/m^2 = 130.55 kPa (x 9.80665).
 */
const base: MobileStabilityInput = {
    craneM: { x: 0, y: 0 },
    pickM: { x: 10, y: 0 },
    setM: { x: 6, y: 8 },
    craneWeightT: 60,
    loadT: 8,
    riggingT: 1,
    lengthSpreadM: 6,
    widthSpreadM: 8,
    padAreaM2: 2,
    allowableBearingTM2: 15,
};

describe("mobile ground bearing and stability check", () => {
    it("matches the hand-worked pad reactions and pressure, and passes", () => {
        const result = evaluateMobileStability(base);
        expect(result.status).toBe("PASS");
        expect(result.loadRadiusM).toBeCloseTo(10, 12);
        expect(result.totalWeightT).toBeCloseTo(69, 12);
        expect(result.eccentricityM).toBeCloseTo(9 * 10 / 69, 12);
        expect(result.maxReactionT).toBeCloseTo(26.625, 9);
        expect(result.minReactionT).toBeCloseTo(7.875, 9);
        expect(result.maxPressureKPa).toBeCloseTo(13.3125 * 9.80665, 9);
        expect(result.allowableKPa).toBeCloseTo(15 * 9.80665, 9);
        expect(result.utilisation).toBeCloseTo(13.3125 / 15, 12);
        expect(result.upliftPads).toEqual([]);
    });

    it("uses the larger of the pick and set radii", () => {
        const result = evaluateMobileStability({ ...base, pickM: { x: 3, y: 4 }, setM: { x: 0, y: 12 } });
        expect(result.loadRadiusM).toBeCloseTo(12, 12);
    });

    it("fails when a pad is over the allowable ground pressure", () => {
        const result = evaluateMobileStability({ ...base, allowableBearingTM2: 10 });
        expect(result.status).toBe("FAIL");
        expect(result.message).toContain("above the allowable ground pressure");
        expect(result.utilisation).toBeCloseTo(1.33125, 9);
    });

    it("fails when a pad lifts off (negative reaction)", () => {
        // Crane 20 t, load 30 t, rigging 1 t: W = 51 t, W e = 31 * 10 = 310 t m.
        // Change per pad = 310 / 2 * 5/24 = 32.2917 t, R_min = 12.75 - 32.2917 = -19.5417 t.
        const result = evaluateMobileStability({ ...base, craneWeightT: 20, loadT: 30 });
        expect(result.status).toBe("FAIL");
        expect(result.minReactionT).toBeCloseTo(12.75 - (310 / 2) * (5 / 24), 9);
        expect(result.upliftPads.length).toBeGreaterThan(0);
        expect(result.message).toContain("lift off the ground");
    });

    it("gives the same answer for any carrier direction it could face (worst direction is built in)", () => {
        // Rotating the load point around the crane must not change the result.
        const a = evaluateMobileStability(base);
        const b = evaluateMobileStability({ ...base, pickM: { x: 0, y: -10 }, setM: { x: -10, y: 0 } });
        expect(b.maxPressureKPa).toBeCloseTo(a.maxPressureKPa!, 12);
        expect(b.minReactionT).toBeCloseTo(a.minReactionT!, 12);
    });

    it("never reports PASS for invalid input", () => {
        for (const patch of [
            { craneWeightT: 0 }, { craneWeightT: -1 }, { loadT: 0 }, { riggingT: -1 },
            { lengthSpreadM: 0 }, { widthSpreadM: -2 }, { padAreaM2: 0 }, { allowableBearingTM2: 0 },
            { craneWeightT: Number.NaN }, { padAreaM2: Number.POSITIVE_INFINITY },
            { pickM: { x: Number.NaN, y: 0 } },
        ]) {
            const result = evaluateMobileStability({ ...base, ...patch });
            expect(result.status).toBe("INVALID");
            expect(result.maxPressureKPa).toBeNull();
        }
    });

    it("stays finite and decided for extreme but valid inputs", () => {
        for (const patch of [
            { craneWeightT: 1e-9 }, { craneWeightT: 1e12 }, { lengthSpreadM: 1e-9 }, { widthSpreadM: 1e9 },
            { padAreaM2: 1e-12 }, { allowableBearingTM2: 1e-12 }, { loadT: 1e12 },
        ]) {
            const result = evaluateMobileStability({ ...base, ...patch });
            expect(["PASS", "FAIL"]).toContain(result.status);
            expect(Number.isFinite(result.maxPressureKPa!)).toBe(true);
        }
    });
});
