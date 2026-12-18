import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import {
    buildMobileBoomGeometry,
    buildingToBox,
    evaluateBoomClearance,
    INDICATIVE_BOOM_PIVOT_HEIGHT_M,
    INDICATIVE_BOOM_PIVOT_OFFSET_M,
    powerLineToBox,
} from "../../src/mobile/minDistance";
import { importSiteFromDxf } from "../../src/site/dxfImporter";

/**
 * M6: Minimum 3D distance from a mobile crane boom solid to site buildings and power lines.
 *
 * Every calculation case below shows its hand-worked arithmetic in the comment above it.
 * Site obstacles come from `data/sample-site/sample-site.dxf`; crane poses, radii, and
 * building clearance thresholds in tests are explicitly labelled TEST INPUTS, while
 * default pivot offset (0.8 m), pivot height (2.5 m), and power-line wall/clearance
 * (6.0 m, Y ±200 m, Z 0–200 m) are INDICATIVE per `data/mobile/SOURCES.md`.
 */

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../../data/sample-site/sample-site.dxf"),
    "utf-8",
);
const sampleScene = importSiteFromDxf(sampleDxf);

describe("M6 power-line wall is centred on the crane (independent of the DXF origin)", () => {
    // Test inputs: sample power line at x = -9 m. Crane slew centre (-20, Y) with boom 12 m,
    // radius 0.5 m, elevation 0, slew 90 deg (North): the boom axis is the line x = -20 m,
    // parallel to the wall, at height 2.5 m (INDICATIVE pivot height), inside the wall Z range.
    // Hand calculation: gap = |-9 - (-20)| - r = 11 - 0.5 = 10.5 m for ANY crane Y,
    // because the wall is centred on the crane Y (Y +-200 m about the slew centre).
    test.each([0, 150, 1000, -5000, 123456])("gives 10.5 m with the crane at Y = %s m", (craneY) => {
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: -20, y: craneY },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 90,
            },
            buildingClearanceM: null,
            powerLineClearanceM: 6,
        });
        const line = result.obstacles.find((item) => item.kind === "power-line");
        expect(line?.distanceM).toBeCloseTo(10.5, 9);
        expect(line?.status).toBe("PASS");
    });

    test("powerLineToBox centres the wall on the given Y", () => {
        expect(powerLineToBox({ ...sampleScene.powerLines[0]! }, 1000)).toEqual({
            min: { x: -9, y: 800, z: 0 },
            max: { x: -9, y: 1200, z: 200 },
        });
    });
});

describe("M6 boom geometry", () => {
    // Test inputs: centre (10, 20) m, boom 20 m, slew 90 deg (North, +Y), elevation 30 deg.
    // Using INDICATIVE defaults: pivotOffsetM = 0.8 m, pivotHeightM = 2.5 m.
    // Hand calculation:
    //   theta = 90 deg -> cos = 0, sin = 1; phi = 30 deg -> cos = sqrt(3)/2, sin = 0.5.
    //   foot = (10 + 0, 20 + 0.8, 2.5) = (10, 20.8, 2.5) m.
    //   tip  = (10, 20.8 + 20 * sqrt(3)/2, 2.5 + 20 * 0.5) = (10, 38.1205, 12.5) m.
    //   horizontalRadius = 20 * sqrt(3)/2 + 0.8 = 18.1205 m.
    test("places boom foot and tip using East/North/Up convention and INDICATIVE defaults", () => {
        const geom = buildMobileBoomGeometry({
            positionM: { x: 10, y: 20 },
            boomLengthM: 20,
            boomRadiusM: 0.5,
            elevationDeg: 30,
            slewDeg: 90,
        });

        expect(geom.pose.pivotOffsetM).toBe(INDICATIVE_BOOM_PIVOT_OFFSET_M);
        expect(geom.pose.pivotHeightM).toBe(INDICATIVE_BOOM_PIVOT_HEIGHT_M);
        expect(geom.pivotOffsetProvenance).toBe("INDICATIVE");
        expect(geom.pivotHeightProvenance).toBe("INDICATIVE");
        expect(geom.footM.x).toBeCloseTo(10, 9);
        expect(geom.footM.y).toBeCloseTo(20.8, 9);
        expect(geom.footM.z).toBeCloseTo(2.5, 9);
        expect(geom.tipM.x).toBeCloseTo(10, 9);
        expect(geom.tipM.y).toBeCloseTo(20.8 + 10 * Math.sqrt(3), 9);
        expect(geom.tipM.z).toBeCloseTo(12.5, 9);
        expect(geom.horizontalRadiusM).toBeCloseTo(10 * Math.sqrt(3) + 0.8, 9);
    });

    test("rejects invalid boom parameters with RangeError", () => {
        const valid = {
            positionM: { x: 0, y: 0 },
            boomLengthM: 20,
            boomRadiusM: 0.5,
            elevationDeg: 30,
            slewDeg: 0,
        };
        expect(() => buildMobileBoomGeometry({ ...valid, boomLengthM: 0 })).toThrow(RangeError);
        expect(() => buildMobileBoomGeometry({ ...valid, boomRadiusM: -0.1 })).toThrow(RangeError);
        expect(() => buildMobileBoomGeometry({ ...valid, elevationDeg: -1 })).toThrow(RangeError);
        expect(() => buildMobileBoomGeometry({ ...valid, elevationDeg: 91 })).toThrow(RangeError);
        expect(() => buildMobileBoomGeometry({ ...valid, positionM: { x: Number.NaN, y: 0 } })).toThrow(RangeError);
        expect(() => buildMobileBoomGeometry({ ...valid, pivotHeightM: -1 })).toThrow(RangeError);
    });
});

describe("M6 hand-worked sample site acceptance cases", () => {
    // Case 1 (20 m boom on sample site against Tower A and Podium, INDICATIVE 0.8 m / 2.5 m):
    //   Test inputs: crane at (30, 58.8) m, slew = -90 deg (South, -Y),
    //   elevation = acos(0.6) ≈ 53.13010235 deg (3-4-5 triangle: cos = 0.6, sin = 0.8),
    //   boomLengthM = 20 m, boomRadiusM = 0.5 m, buildingClearanceM = 2.5 m.
    //   Hand calculation:
    //     foot = (30, 58.8 - 0.8, 2.5) = (30, 58.0, 2.5) m
    //     tip  = (30, 58.0 - 20*0.6, 2.5 + 20*0.8) = (30, 46.0, 18.5) m
    //     Tower A: x in [25, 65], y in [20, 42], z in [0, 75].
    //       Flat end-disc minimum y at tip = 46.0 - 0.5 * 0.8 = 45.6 m.
    //       Distance to Tower A north face (y = 42) = 45.6 - 42 = 3.600 m (PASS >= 2.5 m).
    //     Podium: x in [15, 75], y in [12, 50], z in [0, 9].
    //       Boom axis passes over Podium north-top edge (y = 50, z = 9).
    //       Perpendicular distance from (50, 9) to line from (58, 2.5) along (-0.6, 0.8):
    //         |(58 - 50)*0.8 - (9 - 2.5)*0.6| = |6.4 - 3.9| = 2.500 m.
    //       Subtract boom radius 0.5 m -> distance to Podium = 2.5 - 0.5 = 2.000 m (FAIL < 2.5 m).
    //     Minimum site distance = 2.000 m (Podium), highlighted red.
    test("20 m boom on sample site matches hand-worked Tower A and Podium distances", () => {
        const elevationDeg = (Math.acos(0.6) * 180) / Math.PI;
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 30, y: 58.8 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg,
                slewDeg: -90,
            },
            buildingClearanceM: 2.5,
        });

        const towerA = result.obstacles.find((item) => item.id === "tower_a");
        const podium = result.obstacles.find((item) => item.id === "podium");
        if (!towerA || !podium) throw new Error("Expected Tower A and Podium in sample site.");

        expect(towerA.distanceM).toBeCloseTo(3.6, 6);
        expect(towerA.status).toBe("PASS");
        expect(towerA.highlightRed).toBe(false);

        expect(podium.distanceM).toBeCloseTo(2.0, 6);
        expect(podium.status).toBe("FAIL");
        expect(podium.shortfallM).toBeCloseTo(0.5, 6);
        expect(podium.highlightRed).toBe(true);

        expect(result.minimumDistanceM).toBeCloseTo(2.0, 6);
        expect(result.nearestObstacle?.id).toBe("podium");
        expect(result.underClearance).toBe(true);
        expect(result.collides).toBe(false);
        expect(result.overallStatus).toBe("FAIL");
    });

    // Case 2 (20 m boom where Tower A is the nearest and highlighted obstacle):
    //   Test inputs: crane at (1, 30) m, slew = 0 deg (East, +X), elevation = 0 deg,
    //   boomLengthM = 20 m, boomRadiusM = 0.5 m, pivotOffsetM = 0.8 m,
    //   pivotHeightM = 15 m (test input above 9 m Podium), buildingClearanceM = 4.0 m.
    //   Hand calculation:
    //     foot = (1.8, 30, 15) m, tip = (21.8, 30, 15) m.
    //     Tower A west face at x = 25 (z in [0, 75]): gap = 25 - 21.8 = 3.200 m (< 4.0 m -> FAIL).
    //     Podium roof at z = 9: gap = 15 - 0.5 - 9 = 5.500 m (PASS).
    //     Power line at x = -9: gap = 1.8 - (-9) = 10.800 m (>= 6.0 m -> PASS).
    test("20 m boom reports Tower A as nearest obstacle within 0.1 m and flags red under limit", () => {
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 1, y: 30 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 0,
                pivotHeightM: 15,
            },
            buildingClearanceM: 4.0,
        });

        expect(result.minimumDistanceM).toBeCloseTo(3.2, 6);
        expect(result.nearestObstacle?.id).toBe("tower_a");
        expect(result.nearestObstacle?.highlightRed).toBe(true);
        expect(result.nearestObstacle?.shortfallM).toBeCloseTo(0.8, 6);
        expect(result.overallStatus).toBe("FAIL");
    });

    // Case 3 (Power line 6.0 m INDICATIVE clearance boundary):
    //   Power line in sample-site.dxf is at x = -9.0 m (clearanceM = null in DXF,
    //   so caller passes 6.0 m INDICATIVE from sample-site.json / SOURCES.md).
    //   Test inputs: slew = 180 deg (West, -X), elevation = 0 deg, boomLengthM = 2.2 m,
    //   boomRadiusM = 0.5 m, pivotOffsetM = 0.8 m, pivotHeightM = 2.5 m.
    //   - Crane at x = -1.0, y = 30 -> tip.x = -1.0 - 0.8 - 2.2 = -4.0 m.
    //     Gap to x = -9.0 m is (-4.0) - (-9.0) = 5.000 m (< 6.0 m -> FAIL, shortfall 1.0 m).
    //   - Crane at x = 0.0, y = 30 -> tip.x = 0.0 - 0.8 - 2.2 = -3.0 m.
    //     Gap to x = -9.0 m is (-3.0) - (-9.0) = 6.000 m (=== 6.0 m -> PASS).
    test("checks INDICATIVE 6.0 m power-line clearance and highlights violations red", () => {
        const failResult = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: -1, y: 30 },
                boomLengthM: 2.2,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 180,
            },
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });
        const failLine = failResult.obstacles.find((item) => item.kind === "power-line");
        expect(failLine?.distanceM).toBeCloseTo(5.0, 6);
        expect(failLine?.requiredClearanceM).toBe(6);
        expect(failLine?.shortfallM).toBeCloseTo(1.0, 6);
        expect(failLine?.status).toBe("FAIL");
        expect(failLine?.highlightRed).toBe(true);

        const passResult = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 0, y: 30 },
                boomLengthM: 2.2,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 180,
            },
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });
        const passLine = passResult.obstacles.find((item) => item.kind === "power-line");
        expect(passLine?.distanceM).toBeCloseTo(6.0, 6);
        expect(passLine?.status).toBe("PASS");
        expect(passLine?.highlightRed).toBe(false);

        const uncheckedLineResult = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 0, y: 30 },
                boomLengthM: 2.2,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 180,
            },
            buildingClearanceM: 2.0,
        });
        const uncheckedLine = uncheckedLineResult.obstacles.find((item) => item.kind === "power-line");
        expect(uncheckedLine?.requiredClearanceM).toBeNull();
        expect(uncheckedLine?.status).toBe("NOT_CHECKED");
    });
});

describe("M6 unknown heights, null thresholds, and obstacle conversions", () => {
    test("skips buildings whose heightM is null instead of inventing a height", () => {
        const missingHeightScene = importSiteFromDxf(
            sampleDxf.replace("TOWER A  G+24  75.0 m", "TOWER A  G+24"),
        );
        const result = evaluateBoomClearance({
            scene: missingHeightScene,
            boom: {
                positionM: { x: 10, y: 30 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 45,
                slewDeg: 0,
            },
            buildingClearanceM: 2.0,
        });

        expect(result.obstacles.some((item) => item.id === "tower_a")).toBe(false);
        expect(result.skippedBuildings).toEqual([
            expect.objectContaining({ id: "tower_a", reason: "height unknown" }),
        ]);
    });

    // Test inputs: Tower A height removed (skipped); crane far from every checked obstacle
    // (boom axis x = -20 m, 11 m from the power line, Podium > 900 m away), limits 2 m / 6 m.
    // Every checked obstacle passes, but Tower A was NOT checked -> overall must be NOT_CHECKED, not PASS.
    test("never reports PASS while a building was skipped", () => {
        const missingHeightScene = importSiteFromDxf(
            sampleDxf.replace("TOWER A  G+24  75.0 m", "TOWER A  G+24"),
        );
        const result = evaluateBoomClearance({
            scene: missingHeightScene,
            boom: {
                positionM: { x: -20, y: 1000 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 90,
            },
            buildingClearanceM: 2,
            powerLineClearanceM: 6,
        });
        expect(result.skippedBuildings).toHaveLength(1);
        expect(result.obstacles.every((item) => item.status === "PASS")).toBe(true);
        expect(result.underClearance).toBe(false);
        expect(result.overallStatus).toBe("NOT_CHECKED");
    });

    // Test inputs: Tower A height removed (skipped); boom at (10, 30), 12 m, r 0.5 m, elevation 0,
    // slew 0 (East) at z = 2.5 m. Podium limit is set to 100 m (test input), far above any
    // possible gap here, so Podium is under its limit -> FAIL must win over the skipped Tower A.
    test("FAIL from a checked obstacle still wins when another building is skipped", () => {
        const missingHeightScene = importSiteFromDxf(
            sampleDxf.replace("TOWER A  G+24  75.0 m", "TOWER A  G+24"),
        );
        const result = evaluateBoomClearance({
            scene: missingHeightScene,
            boom: {
                positionM: { x: 10, y: 30 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 0,
            },
            buildingClearanceM: 100,
        });
        expect(result.skippedBuildings).toHaveLength(1);
        expect(result.underClearance).toBe(true);
        expect(result.overallStatus).toBe("FAIL");
    });

    test("keeps threshold status NOT_CHECKED when buildingClearanceM is null, unless colliding", () => {
        const separated = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 30, y: 58.8 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg: (Math.acos(0.6) * 180) / Math.PI,
                slewDeg: -90,
            },
            buildingClearanceM: null,
        });
        const podium = separated.obstacles.find((item) => item.id === "podium");
        expect(podium?.status).toBe("NOT_CHECKED");
        expect(podium?.highlightRed).toBe(false);
        expect(separated.overallStatus).toBe("NOT_CHECKED");

        // Boom intersecting Tower A at z = 2.5 m still fails with collision even with null clearance.
        const colliding = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 20, y: 30 },
                boomLengthM: 15,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 0,
            },
            buildingClearanceM: null,
        });
        expect(colliding.collides).toBe(true);
        expect(colliding.overallStatus).toBe("FAIL");
        expect(colliding.obstacles.find((item) => item.id === "tower_a")?.highlightRed).toBe(true);
    });

    test("converts building and power-line models cleanly", () => {
        const towerA = sampleScene.buildings.tower_a;
        if (!towerA) throw new Error("Missing tower_a");
        expect(buildingToBox(towerA)).toEqual({
            min: { x: 25, y: 20, z: 0 },
            max: { x: 65, y: 42, z: 75 },
        });
        const line = sampleScene.powerLines[0];
        if (!line) throw new Error("Missing power line");
        expect(powerLineToBox(line)).toEqual({
            min: { x: -9, y: -200, z: 0 },
            max: { x: -9, y: 200, z: 200 },
        });
    });
});
