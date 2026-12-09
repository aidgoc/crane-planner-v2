import { describe, expect, test } from "vitest";
import {
    INDICATIVE_OUTRIGGER_VISUAL_DIMENSIONS,
    calculatePadReactions,
    getOutriggerFootprint,
    type OutriggerFootprintInput,
    type PadReactionInput,
} from "../../src/mobile/outriggers";

/**
 * M3: Mobile crane outrigger footprint and rigid-plate pad reactions.
 *
 * Every calculation case below shows its hand-worked arithmetic in the comment
 * above it. Numeric test inputs (W, L, B, ex, ey) are TEST INPUTS (per
 * data/mobile/SOURCES.md, not invented crane dimensions).
 */

describe("M3 hand-worked acceptance cases: pad reactions", () => {
    // Case 1 (BRIEF.md Check-in 1: symmetric W/4 case):
    //   Test inputs: W = 120 t, L = 10 m, B = 8 m, ex = 0 m, ey = 0 m.
    //   Hand calculation:
    //     R_i = W/4 ± W*ex/(2L) ± W*ey/(2B)
    //         = 120/4 ± 0 ± 0
    //         = 30.0 t on every pad (FL = FR = RL = RR = 30.0 t).
    //     sum(R_i) = 4 * 30.0 = 120.0 t = W.
    //     moments: M_x = 0 t·m, M_y = 0 t·m.
    test("symmetric W/4 case distributes load equally across all four pads", () => {
        const result = calculatePadReactions({
            totalWeight: 120,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 0,
            eccentricityY: 0,
        });

        expect(result.reactions.FL).toBeCloseTo(30.0, 9);
        expect(result.reactions.FR).toBeCloseTo(30.0, 9);
        expect(result.reactions.RL).toBeCloseTo(30.0, 9);
        expect(result.reactions.RR).toBeCloseTo(30.0, 9);
        expect(result.totalReaction).toBeCloseTo(120.0, 9);
        expect(result.maxReaction).toBeCloseTo(30.0, 9);
        expect(result.minReaction).toBeCloseTo(30.0, 9);
        expect(result.hasUplift).toBe(false);
        expect(result.momentX).toBeCloseTo(0, 9);
        expect(result.momentY).toBeCloseTo(0, 9);
    });

    // Case 2 (BRIEF.md Check-in 1: offset moment case, single-axis longitudinal offset):
    //   Test inputs: W = 100 t, L = 10 m (pads at x = ±5 m), B = 8 m (pads at y = ±4 m),
    //   ex = +1.0 m (toward Front), ey = 0 m.
    //   Hand calculation:
    //     W/4 = 25.0 t
    //     W * ex / (2 * L) = (100 * 1.0) / (2 * 10) = 5.0 t
    //     W * ey / (2 * B) = 0 t
    //     R_FL = 25 + 5 = 30.0 t,  R_FR = 25 + 5 = 30.0 t
    //     R_RL = 25 - 5 = 20.0 t,  R_RR = 25 - 5 = 20.0 t
    //     Equilibrium check:
    //       sum(R_i) = 30 + 30 + 20 + 20 = 100.0 t = W
    //       sum(x_i * R_i) = 5*(30 + 30) - 5*(20 + 20) = 300 - 200 = 100.0 t·m = W * ex
    test("offset moment case: longitudinal eccentricity shifts load to front pads", () => {
        const result = calculatePadReactions({
            totalWeight: 100,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 1.0,
            eccentricityY: 0,
        });

        expect(result.reactions.FL).toBeCloseTo(30.0, 9);
        expect(result.reactions.FR).toBeCloseTo(30.0, 9);
        expect(result.reactions.RL).toBeCloseTo(20.0, 9);
        expect(result.reactions.RR).toBeCloseTo(20.0, 9);
        expect(result.totalReaction).toBeCloseTo(100.0, 9);
        expect(result.momentY).toBeCloseTo(100.0, 9);
        expect(result.hasUplift).toBe(false);
    });

    // Case 3 (Biaxial offset moment case):
    //   Test inputs: W = 160 t, L = 8 m (pads at x = ±4 m), B = 8 m (pads at y = ±4 m),
    //   ex = +0.5 m, ey = -1.0 m.
    //   Hand calculation:
    //     W/4 = 160 / 4 = 40.0 t
    //     dxTerm = W * ex / (2 * L) = (160 * 0.5) / (2 * 8) = 80 / 16 = +5.0 t
    //     dyTerm = W * ey / (2 * B) = (160 * -1.0) / (2 * 8) = -160 / 16 = -10.0 t
    //     R_FL (+1, +1) = 40 + 5 - 10 = 35.0 t
    //     R_FR (+1, -1) = 40 + 5 + 10 = 55.0 t
    //     R_RL (-1, +1) = 40 - 5 - 10 = 25.0 t
    //     R_RR (-1, -1) = 40 - 5 + 10 = 45.0 t
    //     Equilibrium check:
    //       sum(R_i) = 35 + 55 + 25 + 45 = 160.0 t = W
    //       sum(x_i * R_i) = 4*(35 + 55) - 4*(25 + 45) = 360 - 280 = +80.0 t·m = W * ex
    //       sum(y_i * R_i) = 4*(35 + 25) - 4*(55 + 45) = 240 - 400 = -160.0 t·m = W * ey
    test("biaxial offset moment case satisfies vertical and moment equilibrium", () => {
        const input: PadReactionInput = {
            totalWeight: 160,
            lengthSpread: 8,
            widthSpread: 8,
            eccentricityX: 0.5,
            eccentricityY: -1.0,
        };
        const result = calculatePadReactions(input);
        const footprint = getOutriggerFootprint({
            center: { x: 0, y: 0 },
            lengthSpread: input.lengthSpread,
            widthSpread: input.widthSpread,
        });

        expect(result.reactions.FL).toBeCloseTo(35.0, 9);
        expect(result.reactions.FR).toBeCloseTo(55.0, 9);
        expect(result.reactions.RL).toBeCloseTo(25.0, 9);
        expect(result.reactions.RR).toBeCloseTo(45.0, 9);
        expect(result.maxReaction).toBeCloseTo(55.0, 9);
        expect(result.minReaction).toBeCloseTo(25.0, 9);
        expect(result.hasUplift).toBe(false);

        // Verify equilibrium directly from pad local coordinates
        const sumRz = (["FL", "FR", "RL", "RR"] as const).reduce(
            (acc, id) => acc + result.reactions[id],
            0,
        );
        const sumMx = (["FL", "FR", "RL", "RR"] as const).reduce(
            (acc, id) => acc + footprint.pads[id].localOffset.y * result.reactions[id],
            0,
        );
        const sumMy = (["FL", "FR", "RL", "RR"] as const).reduce(
            (acc, id) => acc + footprint.pads[id].localOffset.x * result.reactions[id],
            0,
        );

        expect(sumRz).toBeCloseTo(input.totalWeight, 9);
        expect(sumMx).toBeCloseTo(input.totalWeight * input.eccentricityY, 9);
        expect(sumMy).toBeCloseTo(input.totalWeight * input.eccentricityX, 9);
    });

    // Case 4 (Incipient uplift and negative reaction):
    //   At |ex|/L + |ey|/B = 0.5, the opposite pad reaction is exactly 0:
    //     W = 80 t, L = 10 m, B = 8 m, ex = 2.5 m (ex/L = 0.25), ey = 2.0 m (ey/B = 0.25).
    //     W/4 = 20 t, dxTerm = (80*2.5)/(20) = 10 t, dyTerm = (80*2.0)/(16) = 10 t.
    //     R_RR = 20 - 10 - 10 = 0 t (no uplift yet).
    //   With ex = 3.0 m: dxTerm = (80*3.0)/20 = 12 t -> R_RR = 20 - 12 - 10 = -2 t (uplift).
    test("detects uplift when eccentricity exceeds the core stability diamond", () => {
        const boundary = calculatePadReactions({
            totalWeight: 80,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 2.5,
            eccentricityY: 2.0,
        });
        expect(boundary.reactions.RR).toBeCloseTo(0, 9);
        expect(boundary.hasUplift).toBe(false);

        const tipped = calculatePadReactions({
            totalWeight: 80,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 3.0,
            eccentricityY: 2.0,
        });
        expect(tipped.reactions.RR).toBeCloseTo(-2.0, 9);
        expect(tipped.minReaction).toBeCloseTo(-2.0, 9);
        expect(tipped.hasUplift).toBe(true);
        // Equilibrium sum still equals W in rigid-plate linear model
        expect(tipped.totalReaction).toBeCloseTo(80.0, 9);
    });

    test("zero total weight yields zero reactions without uplift", () => {
        const result = calculatePadReactions({
            totalWeight: 0,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 1,
            eccentricityY: 1,
        });
        expect(result.reactions).toEqual({ FL: 0, FR: 0, RL: 0, RR: 0 });
        expect(result.hasUplift).toBe(false);
    });
});

describe("M3 outrigger footprint geometry", () => {
    // Hand-worked footprint at centre (20, 15) m, L = 10 m, B = 8 m, heading = 0:
    //   halfL = 5 m, halfB = 4 m.
    //   FL = (25, 19), FR = (25, 11), RL = (15, 19), RR = (15, 11).
    test("computes cx ± L/2, cy ± B/2 pad positions and bounding polygon at heading 0", () => {
        const footprint = getOutriggerFootprint({
            center: { x: 20, y: 15 },
            lengthSpread: 10,
            widthSpread: 8,
        });

        expect(footprint.pads.FL.position).toEqual({ x: 25, y: 19 });
        expect(footprint.pads.FR.position).toEqual({ x: 25, y: 11 });
        expect(footprint.pads.RL.position).toEqual({ x: 15, y: 19 });
        expect(footprint.pads.RR.position).toEqual({ x: 15, y: 11 });

        expect(footprint.bounds).toEqual({
            minX: 15,
            maxX: 25,
            minY: 11,
            maxY: 19,
        });

        // Counter-clockwise shoelace area = L * B = 10 * 8 = 80 m^2
        const poly = footprint.polygon;
        let signedArea2 = 0;
        for (let i = 0; i < poly.length; i += 1) {
            const p1 = poly[i]!;
            const p2 = poly[(i + 1) % poly.length]!;
            signedArea2 += p1.x * p2.y - p2.x * p1.y;
        }
        expect(signedArea2 / 2).toBeCloseTo(80, 9);
    });

    // Hand-worked rotated footprint: centre (10, 10) m, L = 10 m, B = 6 m, heading = +90 deg (pi/2).
    //   Rotation by +90 deg maps local (lx, ly) -> (-ly, lx):
    //   FL local (+5, +3) -> (-3, +5) -> world (7, 15)
    //   FR local (+5, -3) -> (+3, +5) -> world (13, 15)
    //   RL local (-5, +3) -> (-3, -5) -> world (7, 5)
    //   RR local (-5, -3) -> (+3, -5) -> world (13, 5)
    test("rotates pad coordinates accurately by headingRad", () => {
        const footprint = getOutriggerFootprint({
            center: { x: 10, y: 10 },
            lengthSpread: 10,
            widthSpread: 6,
            headingRad: Math.PI / 2,
        });

        expect(footprint.pads.FL.position.x).toBeCloseTo(7, 9);
        expect(footprint.pads.FL.position.y).toBeCloseTo(15, 9);
        expect(footprint.pads.FR.position.x).toBeCloseTo(13, 9);
        expect(footprint.pads.FR.position.y).toBeCloseTo(15, 9);
        expect(footprint.pads.RL.position.x).toBeCloseTo(7, 9);
        expect(footprint.pads.RL.position.y).toBeCloseTo(5, 9);
        expect(footprint.pads.RR.position.x).toBeCloseTo(13, 9);
        expect(footprint.pads.RR.position.y).toBeCloseTo(5, 9);

        expect(footprint.bounds.minX).toBeCloseTo(7, 9);
        expect(footprint.bounds.maxX).toBeCloseTo(13, 9);
        expect(footprint.bounds.minY).toBeCloseTo(5, 9);
        expect(footprint.bounds.maxY).toBeCloseTo(15, 9);
    });
});

describe("M3 visual constants and input validation", () => {
    test("indicative visual dimensions carry explicit INDICATIVE status", () => {
        expect(INDICATIVE_OUTRIGGER_VISUAL_DIMENSIONS).toEqual({
            status: "INDICATIVE",
            padPlateThicknessM: 0.1,
            beamWidthM: 0.3,
            beamHeightM: 0.4,
        });
    });

    test("rejects invalid footprint inputs with RangeError", () => {
        const base: OutriggerFootprintInput = {
            center: { x: 0, y: 0 },
            lengthSpread: 8,
            widthSpread: 7.8,
        };
        expect(() => getOutriggerFootprint({ ...base, lengthSpread: 0 })).toThrow(RangeError);
        expect(() => getOutriggerFootprint({ ...base, widthSpread: -2 })).toThrow(RangeError);
        expect(() =>
            getOutriggerFootprint({ ...base, center: { x: Number.NaN, y: 0 } }),
        ).toThrow(RangeError);
        expect(() =>
            getOutriggerFootprint({ ...base, headingRad: Number.POSITIVE_INFINITY }),
        ).toThrow(RangeError);
    });

    test("rejects invalid reaction inputs with RangeError", () => {
        const base: PadReactionInput = {
            totalWeight: 100,
            lengthSpread: 8,
            widthSpread: 7.8,
            eccentricityX: 0,
            eccentricityY: 0,
        };
        expect(() => calculatePadReactions({ ...base, totalWeight: -1 })).toThrow(RangeError);
        expect(() => calculatePadReactions({ ...base, lengthSpread: 0 })).toThrow(RangeError);
        expect(() => calculatePadReactions({ ...base, widthSpread: 0 })).toThrow(RangeError);
        expect(() =>
            calculatePadReactions({ ...base, eccentricityX: Number.NaN }),
        ).toThrow(RangeError);
        expect(() =>
            calculatePadReactions({ ...base, eccentricityY: Number.POSITIVE_INFINITY }),
        ).toThrow(RangeError);
    });

    test("does not mutate input objects", () => {
        const footprintInput: OutriggerFootprintInput = {
            center: { x: 5, y: 10 },
            lengthSpread: 10,
            widthSpread: 8,
        };
        const reactionInput: PadReactionInput = {
            totalWeight: 120,
            lengthSpread: 10,
            widthSpread: 8,
            eccentricityX: 0.4,
            eccentricityY: -0.2,
        };
        const fBefore = JSON.stringify(footprintInput);
        const rBefore = JSON.stringify(reactionInput);
        getOutriggerFootprint(footprintInput);
        calculatePadReactions(reactionInput);
        expect(JSON.stringify(footprintInput)).toBe(fBefore);
        expect(JSON.stringify(reactionInput)).toBe(rBefore);
    });
});
