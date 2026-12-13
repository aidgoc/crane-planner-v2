import { describe, expect, test } from "vitest";
import { calculateHorizontalDistance } from "../../src/mobile/radius";

describe("M1 horizontal distance", () => {
    test("calculates the distance from (0, 0) to (3, 4) as 5 m", () => {
        expect(calculateHorizontalDistance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    });

    test("calculates the distance from (10, -2) to (4, 6) as 10 m", () => {
        expect(calculateHorizontalDistance({ x: 10, y: -2 }, { x: 4, y: 6 })).toBe(10);
    });

    test("returns 0 m for identical points", () => {
        expect(calculateHorizontalDistance({ x: 2, y: -3 }, { x: 2, y: -3 })).toBe(0);
    });

    test("rejects NaN coordinates with RangeError", () => {
        expect(() =>
            calculateHorizontalDistance({ x: Number.NaN, y: 0 }, { x: 3, y: 4 }),
        ).toThrow(RangeError);
    });

    test("rejects infinite coordinates with RangeError", () => {
        expect(() =>
            calculateHorizontalDistance({ x: 0, y: 0 }, { x: 3, y: Number.POSITIVE_INFINITY }),
        ).toThrow(RangeError);
    });
});
