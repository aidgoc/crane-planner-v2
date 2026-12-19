import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
    betweenSamplesAllowanceM,
    MAX_SWEEP_SAMPLES,
    maxSweepRadialReachM,
    sweepBoomClearance,
} from "../../src/mobile/swingSweep";
import type { SiteScene } from "../../src/scene/sceneModel";
import { importSiteFromDxf } from "../../src/site/dxfImporter";

/**
 * M7: Swing sweep clearance tests.
 *
 * Hand-worked arithmetic is shown in comments above each calculation case.
 * Acceptance pose (`pivot (10, 10, 0) m, boom 12 m, radius 0.5 m, Tower A corner (25, 20) m`)
 * and `MAX_SWEEP_SAMPLES = 5000` come from `data/mobile/SOURCES.md`.
 */

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../../data/sample-site/sample-site.dxf"),
    "utf-8",
);
const sampleScene = importSiteFromDxf(sampleDxf);

const towerAOnlyScene: SiteScene = {
    ...sampleScene,
    buildings: sampleScene.buildings.tower_a ? { tower_a: sampleScene.buildings.tower_a } : {},
    powerLines: [],
};

describe("M7 hand-worked acceptance case: 0 to 90 deg swing vs Tower A", () => {
    // From data/mobile/SOURCES.md (M7 acceptance pose):
    //   pivot = (10, 10, 0) m (pivotOffsetM = 0, pivotHeightM = 0 test input),
    //   boomLengthM = 12 m, boomRadiusM = 0.5 m, elevationDeg = 0 deg.
    //   Tower A: [25, 20] to [65, 42], height 75 m. Nearest corner is (25, 20).
    // Hand calculation:
    //   D = sqrt((25 - 10)^2 + (20 - 10)^2) = sqrt(225 + 100) = sqrt(325) = 18.027756 m.
    //   Rim distance from pivot = sqrt(L^2 + r^2) = sqrt(144 + 0.25) = sqrt(144.25) = 12.010412 m.
    //   Worst distance = D - sqrt(L^2 + r^2) = 18.027756 - 12.010412 = 6.017344 m (~6.017 m).
    //   By symmetry of the circular end disc, BOTH rim edges give the same exact minimum:
    //     rimAngleMinus = atan2(10, 15) - atan2(0.5, 12) = 33.6901 - 2.3859 = 31.3041 deg,
    //     rimAnglePlus  = atan2(10, 15) + atan2(0.5, 12) = 33.6901 + 2.3859 = 36.0760 deg.
    test("reports worst distance ~6.017 m and worst angle (~31.3 deg or ~36.1 deg) across 2–5 deg steps (< 10 cm spread)", () => {
        const expectedDist = Math.sqrt(325) - Math.sqrt(12 ** 2 + 0.5 ** 2);
        const towardCornerDeg = (Math.atan2(10, 15) * 180) / Math.PI;
        const rimOffsetDeg = (Math.atan2(0.5, 12) * 180) / Math.PI;
        const rimAngleMinus = towardCornerDeg - rimOffsetDeg;
        const rimAnglePlus = towardCornerDeg + rimOffsetDeg;

        const results = [2, 3, 4, 5].map((stepDeg) =>
            sweepBoomClearance({
                scene: towerAOnlyScene,
                boom: {
                    positionM: { x: 10, y: 10 },
                    boomLengthM: 12,
                    boomRadiusM: 0.5,
                    elevationDeg: 0,
                    pivotOffsetM: 0,
                    pivotHeightM: 0,
                },
                startSlewDeg: 0,
                endSlewDeg: 90,
                stepDeg,
                buildingClearanceM: 2.0,
            }),
        );

        const distances = results.map((r) => {
            if (r.worstDistanceM === null) throw new Error("Expected worstDistanceM.");
            return r.worstDistanceM;
        });

        for (const r of results) {
            expect(r.worstDistanceM).toBeCloseTo(expectedDist, 2);
            expect(r.worstDistanceM).toBeCloseTo(6.017, 2);
            const angleErrorDeg = Math.min(
                Math.abs(r.worstSlewDeg - rimAngleMinus),
                Math.abs(r.worstSlewDeg - rimAnglePlus),
            );
            expect(angleErrorDeg).toBeLessThan(0.1);
            expect(r.worstObstacle?.id).toBe("tower_a");
            expect(r.overallStatus).toBe("PASS");
            expect(r.guaranteedLowerBoundM).toBeLessThanOrEqual((r.worstDistanceM ?? 0) + 1e-9);
            expect(r.guaranteedLowerBoundM).toBeGreaterThanOrEqual(expectedDist - 0.02);
        }

        const spread = Math.max(...distances) - Math.min(...distances);
        expect(spread).toBeLessThan(0.1);
    });

    // Full sample site (all buildings + power line) with 20 m boom from 0 to 90 deg:
    // Changing step size between 2 deg and 5 deg must change worst distance by < 0.10 m (10 cm).
    test("full sample-site sweep (0 to 90 deg) varies by less than 10 cm between 2 deg and 5 deg steps", () => {
        const at2Deg = sweepBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 10, y: 10 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg: 30,
            },
            startSlewDeg: 0,
            endSlewDeg: 90,
            stepDeg: 2,
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });
        const at5Deg = sweepBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 10, y: 10 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg: 30,
            },
            startSlewDeg: 0,
            endSlewDeg: 90,
            stepDeg: 5,
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });

        expect(at2Deg.coarseSampleCount).toBe(46);
        expect(at5Deg.coarseSampleCount).toBe(19);
        expect(at2Deg.worstDistanceM).not.toBeNull();
        expect(at5Deg.worstDistanceM).not.toBeNull();
        expect(Math.abs((at2Deg.worstDistanceM ?? 0) - (at5Deg.worstDistanceM ?? 0))).toBeLessThan(0.1);
        expect(at2Deg.overallStatus).toBe("FAIL");
        expect(at5Deg.overallStatus).toBe("FAIL");
    });
});

describe("M7 between-samples allowance, directions, and guardrails", () => {
    // Hand calculation for L = 12 m, r = 0.5 m, pivotOffsetM = 0, elevationDeg = 0, gap = 5 deg:
    //   d_max = sqrt(12^2 + 0.5^2) = sqrt(144.25) = 12.010412 m.
    //   allowance = 2 * sqrt(144.25) * sin(5 deg / 4) = 2 * 12.010412 * sin(1.25 deg) = 0.524002 m.
    test("computes exact SOURCES.md between-samples allowance", () => {
        const dMax = maxSweepRadialReachM({
            positionM: { x: 0, y: 0 },
            boomLengthM: 12,
            boomRadiusM: 0.5,
            elevationDeg: 0,
            pivotOffsetM: 0,
            pivotHeightM: 0,
        });
        expect(dMax).toBeCloseTo(Math.sqrt(144.25), 9);

        const allowance = betweenSamplesAllowanceM(dMax, 5);
        const expected = 2 * Math.sqrt(144.25) * Math.sin((5 * Math.PI) / 720);
        expect(allowance).toBeCloseTo(expected, 9);
        expect(allowance).toBeCloseTo(0.524, 3);
    });

    test("supports shortest wrap-around sweeps across 0/360 deg", () => {
        const res = sweepBoomClearance({
            scene: towerAOnlyScene,
            boom: {
                positionM: { x: 10, y: 10 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                pivotOffsetM: 0,
                pivotHeightM: 0,
            },
            startSlewDeg: 350,
            endSlewDeg: 40,
            stepDeg: 5,
            direction: "shortest",
            buildingClearanceM: 2.0,
        });

        expect(res.spanDeg).toBeCloseTo(50, 9);
        expect(res.coarseSampleCount).toBe(11);
        expect(res.worstDistanceM).toBeCloseTo(Math.sqrt(325) - Math.sqrt(144.25), 2);
    });

    test("rejects invalid steps and enforces MAX_SWEEP_SAMPLES = 5000", () => {
        const base = {
            scene: towerAOnlyScene,
            boom: {
                positionM: { x: 10, y: 10 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
            },
            startSlewDeg: 0,
            endSlewDeg: 90,
            buildingClearanceM: 2.0,
        };

        expect(() => sweepBoomClearance({ ...base, stepDeg: 0 })).toThrow(RangeError);
        expect(() => sweepBoomClearance({ ...base, stepDeg: -2 })).toThrow(RangeError);
        expect(() => sweepBoomClearance({ ...base, startSlewDeg: Number.NaN })).toThrow(RangeError);
        expect(MAX_SWEEP_SAMPLES).toBe(5000);
        expect(() => sweepBoomClearance({ ...base, stepDeg: 0.01 })).toThrow(RangeError);
    });

    // Test inputs (own scene, NOT the sample site): crane centre (0, 0), boom 12 m, r 0.5 m,
    // elevation 0, INDICATIVE pivot offset 0.8 m / height 2.5 m, sweep 0 -> 90 deg (East -> North).
    //   Block B: footprint x -1..1, y 16..20, height 10 m, limit 2 m (test input).
    //   Power line at x = 18.7 m, limit 6 m (test input).
    // Hand calculation:
    //   Block B at 90 deg: flat end centre y = 0.8 + 12 = 12.8, face y = 16 -> gap 3.2 m -> margin 3.2 - 2 = +1.2 m.
    //   Power line: best reach x = 0.8 + sqrt(12^2 + 0.5^2) = 0.8 + 12.010412 = 12.810412
    //   (rim of the flat end, at slew = atan(0.5 / 12) = 2.386 deg) -> gap 18.7 - 12.810412 = 5.889588 m
    //   -> margin 5.889588 - 6 = -0.110412 m (FAIL by about 11 cm).
    // The power line is the worst pose even though Block B is nearer in plain metres (3.2 m < 5.89 m).
    test("ranks poses by margin to the limit, so a power-line FAIL is not hidden behind a nearer building", () => {
        const sampleTower = sampleScene.buildings.tower_a;
        const sampleLine = sampleScene.powerLines[0];
        if (!sampleTower || !sampleLine) throw new Error("sample site must contain Tower A and a power line");
        const mixedScene: SiteScene = {
            ...sampleScene,
            buildings: {
                block_b: {
                    ...sampleTower,
                    id: "block_b",
                    label: "Block B",
                    polygonM: [
                        { x: -1, y: 16 },
                        { x: 1, y: 16 },
                        { x: 1, y: 20 },
                        { x: -1, y: 20 },
                    ],
                    heightM: 10,
                },
            },
            powerLines: [{ ...sampleLine, xM: 18.7, clearanceM: null }],
            noGoZones: [],
        };

        const result = sweepBoomClearance({
            scene: mixedScene,
            boom: { positionM: { x: 0, y: 0 }, boomLengthM: 12, boomRadiusM: 0.5, elevationDeg: 0 },
            startSlewDeg: 0,
            endSlewDeg: 90,
            stepDeg: 5,
            buildingClearanceM: 2,
            powerLineClearanceM: 6,
        });

        expect(result.overallStatus).toBe("FAIL");
        expect(result.underClearance).toBe(true);
        expect(result.worstObstacle?.kind).toBe("power-line");
        expect(result.worstObstacle?.highlightRed).toBe(true);
        expect(result.worstDistanceM).toBeCloseTo(5.889588, 2);
        expect(result.worstSlewDeg).toBeCloseTo(2.386, 0);
        // The red highlight of the shown pose must include the failing obstacle.
        expect(result.worstResult.obstacles.some((item) => item.highlightRed)).toBe(true);
    });

    // ---- Regression tests for review points 1-3 (own scene, NOT the sample site) -----------------
    // Crane centre (0, 0), boom 12 m, r 0.5 m, elevation 0, INDICATIVE pivot 0.8 m / 2.5 m.
    const makeScene = (lineXM: number): SiteScene => {
        const sampleTower = sampleScene.buildings.tower_a;
        const sampleLine = sampleScene.powerLines[0];
        if (!sampleTower || !sampleLine) throw new Error("sample site must contain Tower A and a power line");
        return {
            ...sampleScene,
            buildings: {
                block_b: {
                    ...sampleTower,
                    id: "block_b",
                    label: "Block B",
                    polygonM: [
                        { x: -1, y: 16 },
                        { x: 1, y: 16 },
                        { x: 1, y: 20 },
                        { x: -1, y: 20 },
                    ],
                    heightM: 10,
                },
            },
            powerLines: [{ ...sampleLine, xM: lineXM, clearanceM: null }],
            noGoZones: [],
        };
    };
    const boom = { positionM: { x: 0, y: 0 }, boomLengthM: 12, boomRadiusM: 0.5, elevationDeg: 0 } as const;

    // Review point 1: the verdict must include the uncertainty between samples.
    // Power line only at x = 18.7 m, limit 5.895 m (test input), sweep 0 -> 5 deg, step 5 deg.
    // Hand calculation (gap = 18.7 - 0.8 - (12 cos a + 0.5 sin a)):
    //   a = 0 deg: 17.9 - 12.000000 = 5.900000 m   (margin +0.005 m)
    //   a = 5 deg: 17.9 - (11.954336 + 0.043578) = 5.902086 m (margin +0.007 m)
    //   true minimum at a = atan(0.5 / 12) = 2.386 deg: 17.9 - sqrt(12^2 + 0.5^2) = 5.889588 m (margin -0.005 m)
    // Both samples pass, but the true minimum is under the limit. Allowance for a 5 deg gap is
    // 2 * 12.010412 * sin(1.25 deg) = 0.524 m, far larger than the margin.
    describe("verdict includes uncertainty between samples", () => {
        const scene = { ...makeScene(18.7), buildings: {} } as SiteScene;
        const base = { scene, boom, startSlewDeg: 0, endSlewDeg: 5, stepDeg: 5, buildingClearanceM: null, powerLineClearanceM: 5.895 };

        test("without refinement: both samples pass but clearance is not guaranteed -> NOT_CHECKED, never PASS", () => {
            const result = sweepBoomClearance({ ...base, refine: false });
            expect(result.underClearance).toBe(false);
            expect(result.guaranteedMarginM).not.toBeNull();
            expect(result.guaranteedMarginM ?? 0).toBeLessThan(0);
            expect(result.overallStatus).toBe("NOT_CHECKED");
        });

        test("with refinement: the hidden dip is found -> FAIL at about 2.386 deg, 5.8896 m", () => {
            const result = sweepBoomClearance({ ...base, refine: true });
            expect(result.overallStatus).toBe("FAIL");
            expect(result.worstDistanceM).toBeCloseTo(5.889588, 2);
            expect(result.worstSlewDeg).toBeCloseTo(2.386, 0);
        });

        // Limit 5.0 m: margin at least 5.8896 - 5.0 = 0.8896 m, larger than the 0.524 m allowance.
        test("clearly safe swing still gives PASS, with and without refinement", () => {
            for (const refine of [false, true]) {
                const result = sweepBoomClearance({ ...base, powerLineClearanceM: 5, refine });
                expect(result.overallStatus).toBe("PASS");
                expect(result.guaranteedMarginM ?? -1).toBeGreaterThanOrEqual(0);
                expect(result.capReached).toBe(false);
            }
        });
    });

    // Review point 2: worstObstacle / worstDistanceM follow the critical margin, not the nearest obstacle.
    // Single pose, slew 90 deg (North). Block B face at y = 16: gap = 16 - (0.8 + 12) = 3.2 m, limit 2 m -> margin +1.2 m.
    // Power line at x = 18.7 m: boom axis is x = 0, so gap = 18.7 - 0.5 = 18.2 m, limit 19 m -> margin -0.8 m.
    // Block B is nearer (3.2 m < 18.2 m), but the power line is the critical obstacle.
    test("reports the critical obstacle (smallest margin), not the geometrically nearest one", () => {
        const result = sweepBoomClearance({
            scene: makeScene(18.7),
            boom,
            startSlewDeg: 90,
            endSlewDeg: 90,
            buildingClearanceM: 2,
            powerLineClearanceM: 19,
        });
        expect(result.worstResult.nearestObstacle?.kind).toBe("building");
        expect(result.worstObstacle?.kind).toBe("power-line");
        expect(result.worstDistanceM).toBeCloseTo(18.2, 9);
        expect(result.overallStatus).toBe("FAIL");
        expect(result.worstObstacle?.highlightRed).toBe(true);
    });

    // Review point 3: default pivot values keep INDICATIVE provenance; only values the caller passes are USER_INPUT.
    test("keeps INDICATIVE provenance for default pivot values in every sample", () => {
        const defaults = sweepBoomClearance({
            scene: makeScene(18.7),
            boom,
            startSlewDeg: 0,
            endSlewDeg: 20,
            stepDeg: 5,
            buildingClearanceM: 2,
            powerLineClearanceM: 6,
        });
        expect(defaults.coarseSamples.length).toBeGreaterThan(1);
        for (const sample of [...defaults.coarseSamples.map((item) => item.result), defaults.worstResult]) {
            expect(sample.boom.pivotOffsetProvenance).toBe("INDICATIVE");
            expect(sample.boom.pivotHeightProvenance).toBe("INDICATIVE");
        }

        const explicit = sweepBoomClearance({
            scene: makeScene(18.7),
            boom: { ...boom, pivotOffsetM: 0.8, pivotHeightM: 2.5 },
            startSlewDeg: 0,
            endSlewDeg: 20,
            stepDeg: 5,
            buildingClearanceM: 2,
            powerLineClearanceM: 6,
        });
        expect(explicit.worstResult.boom.pivotOffsetProvenance).toBe("USER_INPUT");
        expect(explicit.worstResult.boom.pivotHeightProvenance).toBe("USER_INPUT");
    });

    // ---- Cap and boundary coverage ---------------------------------------------------------------
    // Power line only at x = 18.7 m, sweep 0 -> 5 deg, step 5 deg (same hand numbers as above):
    //   margins at the two samples for a 5.0 m limit: 5.900000 - 5 = +0.900000 and 5.902086 - 5 = +0.902086.
    //   d_max = hypot(0.8 + 12, 0.5) = 12.809763 m, allowance for a 5 deg gap = 2 * 12.809763 * sin(1.25 deg) = 0.558866 m.
    //   Guaranteed margin without refinement = 0.9 - 0.558866 = 0.341134 m (>= 0, so PASS).
    describe("evaluation cap", () => {
        const scene = { ...makeScene(18.7), buildings: {} } as SiteScene;
        const base = { scene, boom, startSlewDeg: 0, endSlewDeg: 5, stepDeg: 5, buildingClearanceM: null };

        test("reaching the cap sets capReached and keeps the guaranteed margin from the unresolved gap", () => {
            const result = sweepBoomClearance({ ...base, powerLineClearanceM: 5, maxEvaluations: 2 });
            expect(result.totalEvaluations).toBe(2);
            expect(result.capReached).toBe(true);
            expect(result.guaranteedMarginM).toBeCloseTo(0.341134, 3);
            expect(result.overallStatus).toBe("PASS");
        });

        test("a capped sweep that cannot guarantee clearance is NOT_CHECKED, never PASS", () => {
            // Limit 5.895 m: both samples pass by 5 mm and 7 mm but the allowance is 0.559 m.
            const result = sweepBoomClearance({ ...base, powerLineClearanceM: 5.895, maxEvaluations: 2 });
            expect(result.capReached).toBe(true);
            expect(result.underClearance).toBe(false);
            expect(result.overallStatus).toBe("NOT_CHECKED");
        });

        test("with the default cap the same sweep is refined (no warning) and finds the dip", () => {
            const result = sweepBoomClearance({ ...base, powerLineClearanceM: 5.895 });
            expect(result.capReached).toBe(false);
            expect(result.totalEvaluations).toBeGreaterThan(2);
            expect(result.overallStatus).toBe("FAIL");
        });

        test.each([0, 1.5, -1, 5001, Number.NaN])("rejects maxEvaluations = %s", (maxEvaluations) => {
            expect(() => sweepBoomClearance({ ...base, powerLineClearanceM: 5, maxEvaluations })).toThrow(RangeError);
        });
    });

    // Boundary cases (own scene without power line). Single pose at slew 90 deg:
    // Block B face y = 16, boom flat end centre y = 0.8 + 12 = 12.8 -> gap = 3.2 m exactly.
    describe("clearance boundary", () => {
        const scene = { ...makeScene(18.7), powerLines: [] } as SiteScene;
        const single = (buildingClearanceM: number) =>
            sweepBoomClearance({ scene, boom, startSlewDeg: 90, endSlewDeg: 90, buildingClearanceM });

        test("a gap just above the limit passes and just below it fails (limit 3.2 m -/+ 1 micrometre)", () => {
            expect(single(3.2 - 1e-6).overallStatus).toBe("PASS");
            expect(single(3.2 + 1e-6).overallStatus).toBe("FAIL");
            expect(single(3.2).worstDistanceM).toBeCloseTo(3.2, 9);
        });

        test("start = end gives exactly one evaluation and no refinement", () => {
            const result = single(2);
            expect(result.coarseSampleCount).toBe(1);
            expect(result.totalEvaluations).toBe(1);
            expect(result.capReached).toBe(false);
        });

        test("a span that is not a multiple of the step ends exactly on the end angle (last gap is shorter)", () => {
            // 0 -> 7 deg with 5 deg step: samples 0, 5, 7. No gap is larger than the step.
            const result = sweepBoomClearance({ scene, boom, startSlewDeg: 0, endSlewDeg: 7, stepDeg: 5, buildingClearanceM: 2, refine: false });
            expect(result.coarseSamples.map((sample) => sample.slewDeg)).toEqual([0, 5, 7]);
        });

        test("no limit entered: NOT_CHECKED unless a collision makes it FAIL", () => {
            const result = sweepBoomClearance({ scene, boom, startSlewDeg: 90, endSlewDeg: 90, buildingClearanceM: null });
            expect(result.overallStatus).toBe("NOT_CHECKED");
            expect(result.underClearance).toBe(false);
        });
    });
});
