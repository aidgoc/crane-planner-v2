import { describe, expect, test } from "vitest";
import { capacityAtUserChart } from "../../src/tower/capacity";
import { evaluatePickUserChart } from "../../src/tower/pick";
import type { UserSuppliedCrane } from "../../src/tower/types";
import {
    parseCsvLoadChart,
    validateUserSuppliedCrane,
    type ChartValidationResult,
} from "../../src/tower/userLoadChart";

function expectSuccess<T extends { status: string }>(
    result: T,
): T {
    expect(result.status).toBe("OK");

    if (result.status !== "OK") {
        throw new Error(
            `Expected a successful lookup, received ${result.status}`,
        );
    }

    return result;
}

function makeUserCrane(
    points: { radiusM: number; capacityT: number }[],
    jibM = 30,
    minRadiusM = 3,
): UserSuppliedCrane {
    return {
        id: "user-supplied-crane",
        name: "User Supplied Crane",
        modelId: "user-supplied",
        craneType: "trolley-jib",
        loadChart: [
            {
                jibM,
                minRadiusM,
                points,
            },
        ],
    };
}

function validateChart(
    jibM: number | null,
    minRadiusM: number | null,
    points: { radiusM: number | null; capacityT: number | null }[],
): ChartValidationResult {
    return validateUserSuppliedCrane({
        id: "user-supplied",
        name: "Test Crane",
        modelId: "test-model",
        jibM,
        minRadiusM,
        points,
    });
}

describe("user-supplied chart validation", () => {
    test("accepts a single valid point", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
        ]);
        expect(result.ok).toBe(true);
    });

    test("rejects an empty chart", () => {
        const result = validateChart(30, 3, []);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.path === "points")).toBe(true);
        }
    });

    test("accepts strictly increasing radii", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 15, capacityT: 4 },
            { radiusM: 20, capacityT: 3 },
        ]);
        expect(result.ok).toBe(true);
    });

    test("rejects duplicate radii", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 10, capacityT: 4 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.message === "must be strictly greater than the previous radius.")).toBe(true);
        }
    });

    test("rejects decreasing radii", () => {
        const result = validateChart(30, 3, [
            { radiusM: 20, capacityT: 3 },
            { radiusM: 15, capacityT: 4 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.message === "must be strictly greater than the previous radius.")).toBe(true);
        }
    });

    test("accepts positive capacities", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 15, capacityT: 0.5 },
        ]);
        expect(result.ok).toBe(true);
    });

    test("rejects zero capacity", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 0 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.message === "must be greater than zero.")).toBe(true);
        }
    });

    test("rejects negative capacity", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: -1 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.message === "must be greater than zero.")).toBe(true);
        }
    });

    test("accepts non-increasing capacities", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 15, capacityT: 5 },
            { radiusM: 20, capacityT: 3 },
        ]);
        expect(result.ok).toBe(true);
    });

    test("rejects increasing capacity", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 3 },
            { radiusM: 15, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.message === "must not increase as the radius increases.")).toBe(true);
        }
    });

    test("rejects non-numeric radius", () => {
        const result = validateChart(30, 3, [
            { radiusM: null, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.path === "points[0].radiusM")).toBe(true);
        }
    });

    test("rejects non-numeric capacity", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: null },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.path === "points[0].capacityT")).toBe(true);
        }
    });

    test("rejects NaN radius", () => {
        const result = validateChart(30, 3, [
            { radiusM: NaN, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
    });

    test("rejects Infinity radius", () => {
        const result = validateChart(30, 3, [
            { radiusM: Number.POSITIVE_INFINITY, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
    });

    test("rejects Infinity capacity", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: Number.POSITIVE_INFINITY },
        ]);
        expect(result.ok).toBe(false);
    });

    test("rejects invalid jibM", () => {
        const result = validateChart(null, 3, [
            { radiusM: 10, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.path === "jibM")).toBe(true);
        }
    });

    test("rejects invalid minRadiusM", () => {
        const result = validateChart(30, null, [
            { radiusM: 10, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) => e.path === "minRadiusM")).toBe(true);
        }
    });

    test("rejects zero radius", () => {
        const result = validateChart(30, 3, [
            { radiusM: 0, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) =>
                e.path === "points[0].radiusM" &&
                e.message === "must be a finite number greater than zero.",
            )).toBe(true);
        }
    });

    test("rejects negative radius", () => {
        const result = validateChart(30, 3, [
            { radiusM: -5, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) =>
                e.path === "points[0].radiusM" &&
                e.message === "must be a finite number greater than zero.",
            )).toBe(true);
        }
    });

    test("rejects radius below minRadiusM", () => {
        const result = validateChart(30, 10, [
            { radiusM: 5, capacityT: 5 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) =>
                e.path === "points[0].radiusM" &&
                e.message === "must be at least the minimum radius of 10 m.",
            )).toBe(true);
        }
    });

    test("accepts radius exactly at minRadiusM", () => {
        const result = validateChart(30, 10, [
            { radiusM: 10, capacityT: 5 },
        ]);
        expect(result.ok).toBe(true);
    });

    test("rejects later point below minRadiusM", () => {
        const result = validateChart(30, 10, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 8, capacityT: 4 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) =>
                e.path === "points[1].radiusM" &&
                e.message === "must be at least the minimum radius of 10 m.",
            )).toBe(true);
        }
    });

    test("rejects later point below previous radius even when above minRadiusM", () => {
        const result = validateChart(30, 3, [
            { radiusM: 10, capacityT: 5 },
            { radiusM: 8, capacityT: 4 },
        ]);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.errors.some((e) =>
                e.path === "points[1].radiusM" &&
                e.message === "must be strictly greater than the previous radius.",
            )).toBe(true);
        }
    });
});

describe("CSV parsing", () => {
    test("parses valid CSV", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\n10,5\n15,4\n20,3");
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.points).toEqual([
                { radiusM: 10, capacityT: 5 },
                { radiusM: 15, capacityT: 4 },
                { radiusM: 20, capacityT: 3 },
            ]);
        }
    });

    test("rejects empty CSV", () => {
        const result = parseCsvLoadChart("");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("empty");
        }
    });

    test("rejects incorrect headers", () => {
        const result = parseCsvLoadChart("radius,capacity\n10,5");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("header");
        }
    });

    test("rejects reordered headers", () => {
        const result = parseCsvLoadChart("capacityT,radiusM\n5,10");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("header");
        }
    });

    test("rejects extra columns in a data row", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\n10,5,x");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("columns");
        }
    });

    test("rejects missing columns", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\n10");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("columns");
        }
    });

    test("rejects empty values", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\n,5\n10,");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("empty");
        }
    });

    test("rejects non-numeric values", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\nabc,5");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("not a finite number");
        }
    });

    test("rejects non-finite values", () => {
        const result = parseCsvLoadChart("radiusM,capacityT\nInfinity,5");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("not a finite number");
        }
    });

    test("rejects no data rows", () => {
        const result = parseCsvLoadChart("radiusM,capacityT");
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("no data rows");
        }
    });
});

describe("user-supplied capacity lookup", () => {
    const chart = makeUserCrane([
        { radiusM: 10, capacityT: 5 },
        { radiusM: 15, capacityT: 4 },
        { radiusM: 20, capacityT: 3 },
        { radiusM: 25, capacityT: 2 },
    ]);

    test("returns exact match at published radius", () => {
        const result = expectSuccess(capacityAtUserChart(chart, 20, 30));
        expect(result.chartRadiusM).toBe(20);
        expect(result.capacityT).toBe(3);
        expect(result.method).toBe("EXACT");
    });

    test("selects next larger radius between published points", () => {
        const result = expectSuccess(capacityAtUserChart(chart, 22, 30));
        expect(result.chartRadiusM).toBe(25);
        expect(result.capacityT).toBe(2);
        expect(result.method).toBe("NEXT_LARGER");
    });

    test("does not interpolate", () => {
        // 22 m lies between 20 m (3 t) and 25 m (2 t). No interpolation:
        // the next larger published radius (25 m) is used, giving 2 t,
        // not an interpolated 2.6 t.
        const result = expectSuccess(capacityAtUserChart(chart, 22, 30));
        expect(result.capacityT).toBe(2);
        expect(result.capacityT).not.toBe(2.6);
    });

    test("returns exact match at first point", () => {
        const result = expectSuccess(capacityAtUserChart(chart, 10, 30));
        expect(result.chartRadiusM).toBe(10);
        expect(result.capacityT).toBe(5);
        expect(result.method).toBe("EXACT");
    });

    test("returns exact match at last point", () => {
        const result = expectSuccess(capacityAtUserChart(chart, 25, 30));
        expect(result.chartRadiusM).toBe(25);
        expect(result.capacityT).toBe(2);
        expect(result.method).toBe("EXACT");
    });

    test("rejects radius below minimum", () => {
        const result = capacityAtUserChart(chart, 2, 30);
        expect(result.status).toBe("OUT_OF_RANGE");
        if (result.status !== "OK") {
            expect(result.issue).toBe("radius-below-minimum");
            expect(result.jibM).toBe(30);
        }
    });

    test("rejects radius beyond last chart point", () => {
        const result = capacityAtUserChart(chart, 28, 30);
        expect(result.status).toBe("OUT_OF_RANGE");
        if (result.status !== "OK") {
            expect(result.issue).toBe("radius-beyond-last-chart-point");
            expect(result.jibM).toBe(30);
        }
    });

    test("rejects radius above jib length", () => {
        const result = capacityAtUserChart(chart, 31, 30);
        expect(result.status).toBe("OUT_OF_RANGE");
        if (result.status !== "OK") {
            expect(result.issue).toBe("radius-above-jib");
            expect(result.jibM).toBe(30);
        }
    });

    test("rejects invalid radius", () => {
        const result = capacityAtUserChart(chart, 0, 30);
        expect(result.status).toBe("INVALID");
        if (result.status !== "OK") {
            expect(result.issue).toBe("invalid-radius");
            expect(result.jibM).toBe(30);
        }
    });

    test("rejects invalid jib", () => {
        const result = capacityAtUserChart(chart, 20, 999);
        expect(result.status).toBe("INVALID");
        if (result.status !== "OK") {
            expect(result.issue).toBe("jib-outside-published-range");
        }
    });

    test("returns null capacity and radius for out-of-range radius (no fabricated zeros)", () => {
        const result = capacityAtUserChart(chart, 28, 30);
        expect(result.status).toBe("OUT_OF_RANGE");
        if (result.status !== "OK") {
            expect(result.capacityT).toBeNull();
            expect(result.chartRadiusM).toBeNull();
            expect(result.method).toBeNull();
        }
    });

    test("returns null capacity and radius for radius below minimum", () => {
        const result = capacityAtUserChart(chart, 2, 30);
        expect(result.status).toBe("OUT_OF_RANGE");
        if (result.status !== "OK") {
            expect(result.capacityT).toBeNull();
            expect(result.chartRadiusM).toBeNull();
            expect(result.method).toBeNull();
        }
    });

    test("returns null capacity and radius for invalid radius", () => {
        const result = capacityAtUserChart(chart, 0, 30);
        expect(result.status).toBe("INVALID");
        if (result.status !== "OK") {
            expect(result.capacityT).toBeNull();
            expect(result.chartRadiusM).toBeNull();
            expect(result.method).toBeNull();
        }
    });

    test("retains USER_INPUT provenance", () => {
        const result = capacityAtUserChart(chart, 20, 30);
        expect(result.status).toBe("OK");
        if (result.status === "OK") {
            expect(result.capacityProvenance.kind).toBe("user");
            expect(result.chartRadiusProvenance.kind).toBe("user");
            expect(result.sourceId).toBeNull();
            expect(result.source).toBeNull();
        }
    });
});

describe("user-supplied pick evaluation", () => {
    const chart = makeUserCrane([
        { radiusM: 10, capacityT: 5 },
        { radiusM: 20, capacityT: 3 },
    ]);

    test("PASS when load is within capacity", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 20,
            loadT: 2,
            windKmh: null,
        });
        expect(result.status).toBe("PASS");
    });

    test("FAIL when load exceeds capacity", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 20,
            loadT: 4,
            windKmh: null,
        });
        expect(result.status).toBe("FAIL");
    });

    test("applies wind derating", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 20,
            loadT: 2.5,
            windKmh: 20,
        });
        expect(result.status).toBe("FAIL");
        // 3 t capacity * 0.8 wind factor = 2.4 t adjusted; 2.5 t load > 2.4 t
        expect(result.adjustedCapacityT).toBeCloseTo(2.4);
    });

    test("retains USER_INPUT provenance after wind derating", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 20,
            loadT: 2,
            windKmh: 20,
        });
        expect(result.status).toBe("PASS");
        if (result.status === "PASS") {
            expect(result.capacityProvenance.kind).toBe("user");
            expect(result.sourceId).toBeNull();
        }
    });

    test("invalid load is rejected", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 20,
            loadT: 0,
            windKmh: null,
        });
        expect(result.status).toBe("INVALID");
    });

    test("out-of-range radius produces failed pick with no capacity", () => {
        const result = evaluatePickUserChart(chart, {
            radiusM: 28,
            loadT: 2,
            windKmh: null,
        });
        expect(result.status).toBe("OUT_OF_RANGE");
        expect(result.capacityT).toBeNull();
        expect(result.chartRadiusM).toBeNull();
    });
});
