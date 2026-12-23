/**
 * M6: Minimum 3D distance from a mobile crane boom solid to site buildings and power lines.
 *
 * Units & coordinate convention (architecture.md / B2):
 * - All distances, coordinates, and dimensions are in metres (m).
 * - World axes: +X East, +Y North, +Z Up.
 * - Slew angle: degrees counter-clockwise from East (+X); 0 deg = East, 90 deg = North.
 * - Boom elevation angle: degrees above horizontal; 0 deg = horizontal, 90 deg = vertical up.
 *
 * Sources (data/mobile/SOURCES.md):
 * - 3D solid distance kernel: M5 `distanceCylinderBox` (flat-ended solid cylinder vs axis-aligned box).
 * - Clearance verdict comparison: T6 `checkClearance`.
 * - Boom pivot offset 0.8 m and boom pivot height 2.5 m: INDICATIVE defaults (not manufacturer dimensions).
 * - Power-line vertical wall extents (Y ±200 m about the slew centre, Z 0–200 m): INDICATIVE / ASSUMPTION.
 * - Building clearance limit and boom radius: user-supplied parameters (no invented defaults).
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import { checkClearance } from "../geometry/clearance2d";
import { distanceCylinderBox, type Box, type Cylinder, type Vec3 } from "../geometry/distance";
import type { BuildingModel, PowerLineHazardModel, SiteScene } from "../scene/sceneModel";
import type { Point2DM } from "../scene/units";

/** INDICATIVE horizontal distance from slew centre to boom foot along the slew direction (m). */
export const INDICATIVE_BOOM_PIVOT_OFFSET_M = 0.8;

/** INDICATIVE height of the boom foot pivot above ground level z = 0 (m). */
export const INDICATIVE_BOOM_PIVOT_HEIGHT_M = 2.5;

/** INDICATIVE / ASSUMPTION half-extent along North-South for the power-line wall box (m). */
export const INDICATIVE_POWER_LINE_HALF_EXTENT_Y_M = 200;

/** INDICATIVE / ASSUMPTION vertical height for the power-line wall box (m). */
export const INDICATIVE_POWER_LINE_HEIGHT_M = 200;

export type ValueProvenance = "INDICATIVE" | "USER_INPUT" | "SOURCED" | "UNKNOWN";

export type ClearanceVerdictStatus = "PASS" | "FAIL" | "NOT_CHECKED";

/** Input pose and geometry for the mobile crane boom. */
export interface MobileBoomPose {
    /** Crane slew centre (cx, cy) in world coordinates (m). */
    readonly positionM: Point2DM;
    /** Boom length from foot pivot to tip (m, > 0). */
    readonly boomLengthM: number;
    /**
     * Boom cylinder radius (m, >= 0; user-supplied parameter). Here 0 is allowed and
     * behaves like a line, as in the M5 kernel. The planner screen and the M8
     * placement module require a radius above 0.
     */
    readonly boomRadiusM: number;
    /** Boom elevation above horizontal (degrees, 0..90). */
    readonly elevationDeg: number;
    /** Slew angle counter-clockwise from East +X (degrees). */
    readonly slewDeg: number;
    /** Horizontal offset from slew centre to boom foot (m, >= 0). Defaults to INDICATIVE 0.8 m. */
    readonly pivotOffsetM?: number;
    /** Height of boom foot above ground z = 0 (m, >= 0). Defaults to INDICATIVE 2.5 m. */
    readonly pivotHeightM?: number;
}

/** Resolved 3D cylinder geometry and provenance for the boom pose. */
export interface MobileBoomGeometry {
    readonly pose: {
        readonly positionM: Point2DM;
        readonly boomLengthM: number;
        readonly boomRadiusM: number;
        readonly elevationDeg: number;
        readonly slewDeg: number;
        readonly pivotOffsetM: number;
        readonly pivotHeightM: number;
    };
    readonly footM: Vec3;
    readonly tipM: Vec3;
    /** Horizontal working radius from slew centre to boom tip: L * cos(phi) + pivotOffsetM (m). */
    readonly horizontalRadiusM: number;
    readonly cylinder: Cylinder;
    readonly pivotOffsetProvenance: "INDICATIVE" | "USER_INPUT";
    readonly pivotHeightProvenance: "INDICATIVE" | "USER_INPUT";
}

export interface BoomClearanceInput {
    readonly scene: SiteScene;
    readonly boom: MobileBoomPose;
    /** Required minimum gap to buildings in metres, or null to skip threshold verdict. */
    readonly buildingClearanceM: number | null;
    /** Fallback required clearance for power lines lacking `clearanceM` in the scene, or null. */
    readonly powerLineClearanceM?: number | null;
}

export interface ObstacleDistanceResult {
    readonly kind: "building" | "power-line";
    readonly id: string;
    readonly label: string;
    readonly box: Box;
    readonly distanceM: number;
    readonly collides: boolean;
    readonly requiredClearanceM: number | null;
    readonly shortfallM: number;
    readonly status: ClearanceVerdictStatus;
    /** True when the obstacle collides or falls below its required clearance limit. */
    readonly highlightRed: boolean;
    readonly provenance: ValueProvenance;
    readonly note: string;
}

export interface SkippedBuilding {
    readonly id: string;
    readonly label: string;
    readonly reason: "height unknown";
}

export interface BoomClearanceResult {
    readonly boom: MobileBoomGeometry;
    readonly obstacles: readonly ObstacleDistanceResult[];
    readonly skippedBuildings: readonly SkippedBuilding[];
    readonly minimumDistanceM: number | null;
    readonly nearestObstacle: ObstacleDistanceResult | null;
    readonly collides: boolean;
    readonly underClearance: boolean;
    readonly overallStatus: ClearanceVerdictStatus;
}

function assertFiniteNumber(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertNonNegativeNumber(name: string, value: number): void {
    assertFiniteNumber(name, value);
    if (value < 0) {
        throw new RangeError(`${name} must be 0 or greater.`);
    }
}

function assertPositiveNumber(name: string, value: number): void {
    assertFiniteNumber(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than 0.`);
    }
}

/**
 * Converts a mobile crane boom pose into a flat-ended 3D cylinder in world metres.
 *
 * Uses `pivotOffsetM = 0.8 m` (INDICATIVE) and `pivotHeightM = 2.5 m` (INDICATIVE)
 * unless overridden by caller-supplied values.
 *
 * @throws RangeError for non-finite numbers, negative radius/offsets, boomLengthM <= 0,
 *         or elevationDeg outside [0, 90].
 */
export function buildMobileBoomGeometry(pose: MobileBoomPose): MobileBoomGeometry {
    assertFiniteNumber("boom.positionM.x", pose.positionM.x);
    assertFiniteNumber("boom.positionM.y", pose.positionM.y);
    assertPositiveNumber("boom.boomLengthM", pose.boomLengthM);
    assertNonNegativeNumber("boom.boomRadiusM", pose.boomRadiusM);
    assertFiniteNumber("boom.elevationDeg", pose.elevationDeg);
    if (pose.elevationDeg < 0 || pose.elevationDeg > 90) {
        throw new RangeError("boom.elevationDeg must be between 0 and 90 degrees.");
    }
    assertFiniteNumber("boom.slewDeg", pose.slewDeg);

    const pivotOffsetM = pose.pivotOffsetM ?? INDICATIVE_BOOM_PIVOT_OFFSET_M;
    const pivotHeightM = pose.pivotHeightM ?? INDICATIVE_BOOM_PIVOT_HEIGHT_M;
    assertNonNegativeNumber("boom.pivotOffsetM", pivotOffsetM);
    assertNonNegativeNumber("boom.pivotHeightM", pivotHeightM);

    const thetaRad = (pose.slewDeg * Math.PI) / 180;
    const phiRad = (pose.elevationDeg * Math.PI) / 180;
    const cosTheta = Math.cos(thetaRad);
    const sinTheta = Math.sin(thetaRad);
    const cosPhi = Math.cos(phiRad);
    const sinPhi = Math.sin(phiRad);

    const footM: Vec3 = {
        x: pose.positionM.x + pivotOffsetM * cosTheta,
        y: pose.positionM.y + pivotOffsetM * sinTheta,
        z: pivotHeightM,
    };
    const tipM: Vec3 = {
        x: footM.x + pose.boomLengthM * cosPhi * cosTheta,
        y: footM.y + pose.boomLengthM * cosPhi * sinTheta,
        z: footM.z + pose.boomLengthM * sinPhi,
    };
    const horizontalRadiusM = pose.boomLengthM * cosPhi + pivotOffsetM;

    return {
        pose: {
            positionM: { x: pose.positionM.x, y: pose.positionM.y },
            boomLengthM: pose.boomLengthM,
            boomRadiusM: pose.boomRadiusM,
            elevationDeg: pose.elevationDeg,
            slewDeg: pose.slewDeg,
            pivotOffsetM,
            pivotHeightM,
        },
        footM,
        tipM,
        horizontalRadiusM,
        cylinder: {
            a: footM,
            b: tipM,
            radius: pose.boomRadiusM,
        },
        pivotOffsetProvenance: pose.pivotOffsetM === undefined ? "INDICATIVE" : "USER_INPUT",
        pivotHeightProvenance: pose.pivotHeightM === undefined ? "INDICATIVE" : "USER_INPUT",
    };
}

/**
 * Converts a building with a known height into an axis-aligned 3D bounding box [min, max]
 * in metres, grounded at z = 0.
 *
 * @throws RangeError if the building polygon has fewer than 3 points or non-finite values,
 *         or if a non-null height is negative or non-finite.
 */
export function buildingToBox(building: BuildingModel): Box | null {
    if (building.heightM === null) {
        return null;
    }
    assertNonNegativeNumber(`building(${building.id}).heightM`, building.heightM);
    if (building.polygonM.length < 3) {
        throw new RangeError(`building(${building.id}).polygonM must have at least 3 points.`);
    }

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;

    for (let i = 0; i < building.polygonM.length; i += 1) {
        const pt = building.polygonM[i];
        if (pt === undefined) continue;
        assertFiniteNumber(`building(${building.id}).polygonM[${i}].x`, pt.x);
        assertFiniteNumber(`building(${building.id}).polygonM[${i}].y`, pt.y);
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
    }

    return {
        min: { x: minX, y: minY, z: 0 },
        max: { x: maxX, y: maxY, z: building.heightM },
    };
}

/**
 * Converts a vertical power-line hazard at `xM` into the INDICATIVE bounding wall box
 * (Y ±200 m about `centreYM`, Z 0–200 m) documented in `data/mobile/SOURCES.md`.
 *
 * `centreYM` is the crane slew-centre Y. The wall is centred on the crane (not on the
 * drawing origin) so the result does not depend on where the DXF origin happens to be.
 */
export function powerLineToBox(line: PowerLineHazardModel, centreYM = 0): Box {
    assertFiniteNumber("powerLine.xM", line.xM);
    assertFiniteNumber("powerLine.centreYM", centreYM);
    return {
        min: { x: line.xM, y: centreYM - INDICATIVE_POWER_LINE_HALF_EXTENT_Y_M, z: 0 },
        max: { x: line.xM, y: centreYM + INDICATIVE_POWER_LINE_HALF_EXTENT_Y_M, z: INDICATIVE_POWER_LINE_HEIGHT_M },
    };
}

function evaluateObstacle(
    kind: "building" | "power-line",
    id: string,
    label: string,
    box: Box,
    cylinder: Cylinder,
    requiredClearanceM: number | null,
    provenance: ValueProvenance,
    note: string,
): ObstacleDistanceResult {
    const { distance, collides } = distanceCylinderBox(cylinder, box);

    if (requiredClearanceM === null) {
        // Collision is always a failure even when no extra clearance margin was configured.
        const status: ClearanceVerdictStatus = collides ? "FAIL" : "NOT_CHECKED";
        return {
            kind,
            id,
            label,
            box,
            distanceM: distance,
            collides,
            requiredClearanceM: null,
            shortfallM: 0,
            status,
            highlightRed: collides,
            provenance,
            note,
        };
    }

    const verdict = checkClearance(distance, requiredClearanceM);
    const passes = !collides && verdict.passes;
    const status: ClearanceVerdictStatus = passes ? "PASS" : "FAIL";

    return {
        kind,
        id,
        label,
        box,
        distanceM: distance,
        collides,
        requiredClearanceM,
        shortfallM: verdict.violation,
        status,
        highlightRed: status === "FAIL",
        provenance,
        note,
    };
}

/**
 * M6: Evaluates 3D minimum distance from the mobile crane boom to every building with
 * known height and every power-line hazard in `scene`.
 *
 * Buildings with `heightM === null` are skipped and listed in `skippedBuildings`
 * with reason `"height unknown"` (no fallback height is invented). A skipped building
 * means the site was not fully checked, so `overallStatus` is never PASS in that case
 * (FAIL still wins if a checked obstacle is under its limit).
 */
export function evaluateBoomClearance(input: BoomClearanceInput): BoomClearanceResult {
    if (input.buildingClearanceM !== null) {
        assertNonNegativeNumber("buildingClearanceM", input.buildingClearanceM);
    }
    const fallbackPowerClearance = input.powerLineClearanceM ?? null;
    if (fallbackPowerClearance !== null) {
        assertNonNegativeNumber("powerLineClearanceM", fallbackPowerClearance);
    }

    const boom = buildMobileBoomGeometry(input.boom);
    const obstacles: ObstacleDistanceResult[] = [];
    const skippedBuildings: SkippedBuilding[] = [];

    for (const building of Object.values(input.scene.buildings)) {
        const box = buildingToBox(building);
        if (box === null) {
            skippedBuildings.push({
                id: building.id,
                label: building.label,
                reason: "height unknown",
            });
            continue;
        }
        obstacles.push(
            evaluateObstacle(
                "building",
                building.id,
                building.label,
                box,
                boom.cylinder,
                input.buildingClearanceM,
                building.provenance,
                building.citation,
            ),
        );
    }

    input.scene.powerLines.forEach((line, index) => {
        const box = powerLineToBox(line, boom.pose.positionM.y);
        const required = line.clearanceM ?? fallbackPowerClearance;
        const label =
            line.voltageKv === null
                ? `Power line ${index + 1} (x = ${line.xM} m)`
                : `Power line ${index + 1} (${line.voltageKv} kV, x = ${line.xM} m)`;
        obstacles.push(
            evaluateObstacle(
                "power-line",
                `power-line:${index}`,
                label,
                box,
                boom.cylinder,
                required,
                line.clearanceM === null && fallbackPowerClearance !== null ? "INDICATIVE" : line.provenance,
                `${line.citation} (INDICATIVE wall Y ±${INDICATIVE_POWER_LINE_HALF_EXTENT_Y_M} m, Z 0–${INDICATIVE_POWER_LINE_HEIGHT_M} m)`,
            ),
        );
    });

    let nearestObstacle: ObstacleDistanceResult | null = null;
    let collides = false;
    let underClearance = false;
    let anyUnchecked = false;

    for (const item of obstacles) {
        if (nearestObstacle === null || item.distanceM < nearestObstacle.distanceM) {
            nearestObstacle = item;
        }
        if (item.collides) collides = true;
        if (item.highlightRed) underClearance = true;
        if (item.status === "NOT_CHECKED") anyUnchecked = true;
    }

    const overallStatus: ClearanceVerdictStatus = underClearance
        ? "FAIL"
        : obstacles.length === 0 || anyUnchecked || skippedBuildings.length > 0
          ? "NOT_CHECKED"
          : "PASS";

    return {
        boom,
        obstacles,
        skippedBuildings,
        minimumDistanceM: nearestObstacle === null ? null : nearestObstacle.distanceM,
        nearestObstacle,
        collides,
        underClearance,
        overallStatus,
    };
}
