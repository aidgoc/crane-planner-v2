/**
 * M7: Swing sweep clearance evaluation across slew angles from pick to set.
 *
 * Samples the crane slew angle every `stepDeg` (2–5 deg per project requirement)
 * between `startSlewDeg` and `endSlewDeg`, calls M6 `evaluateBoomClearance` at each
 * angle, and optionally refines candidate intervals using the `SOURCES.md`
 * between-samples allowance:
 *   allowance = 2 * d_max * sin(gap / 4)
 * so changing the coarse step size (e.g. 2 deg vs 5 deg) changes the reported
 * worst distance by well under 10 cm (0.1 m).
 *
 * Units & conventions:
 * - Distances in metres (m); angles in degrees, CCW from East (+X).
 * - MAX_SWEEP_SAMPLES = 5000 (INDICATIVE / ASSUMPTION in `data/mobile/SOURCES.md`).
 *
 * Scope: only the boom (a flat-ended cylinder) is checked. Carrier body, counterweight and load
 * are not modelled, and buildings are bounding boxes of their footprint (see `data/mobile/SOURCES.md`).
 *
 * Lower-bound semantics (why a PASS can be trusted):
 * - Every obstacle distance is measured from points of the boom that lie within `d_max` of the slew axis.
 *   Turning by `delta` degrees moves such a point by at most `2 * d_max * sin(delta / 2)`, and a distance
 *   cannot change by more than the movement of the point. For a gap between two samples, the pose
 *   furthest (in angle) from both samples is `gap / 2` away from the nearest one, so no pose inside the
 *   gap can be closer than `min(distance at both ends) - 2 * d_max * sin(gap / 4)`.
 * - `guaranteedMarginM` applies this to `distance - limit` for every gap and takes the smallest value
 *   (including the sampled poses). PASS needs it to be >= 0. A sampled pose under its limit is FAIL.
 *   Anything in between is NOT_CHECKED.
 * - `guaranteedLowerBoundM` is the same idea in plain metres for the worst pose's distance.
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

import type { SiteScene } from "../scene/sceneModel";
import {
    evaluateBoomClearance,
    INDICATIVE_BOOM_PIVOT_OFFSET_M,
    type BoomClearanceResult,
    type ClearanceVerdictStatus,
    type MobileBoomPose,
    type ObstacleDistanceResult,
} from "./minDistance";

/** INDICATIVE / ASSUMPTION cap on total slew evaluations in one sweep (`data/mobile/SOURCES.md`). */
export const MAX_SWEEP_SAMPLES = 5000;

/** Target maximum between-sample error (1 cm) for optional interval refinement (< 10 cm M7 bar). */
const REFINEMENT_TARGET_ALLOWANCE_M = 0.01;

export type SweepDirection = "signed" | "ccw" | "cw" | "shortest";

export interface SwingSweepInput {
    readonly scene: SiteScene;
    /** Boom pose without `slewDeg` (varied across the sweep). */
    readonly boom: Omit<MobileBoomPose, "slewDeg">;
    /** Starting (pick) slew angle in degrees, CCW from East (+X). */
    readonly startSlewDeg: number;
    /** Ending (set) slew angle in degrees, CCW from East (+X). */
    readonly endSlewDeg: number;
    /** Coarse slew sampling step in degrees (> 0, throws otherwise). The planner UI limits it to 2–5 deg. Defaults to 2 deg. */
    readonly stepDeg?: number;
    /**
     * Sweep direction. `"signed"` (default) turns exactly `end - start` degrees (350 -> 10 turns -340, the long way);
     * `"ccw"` / `"cw"` force the turning direction (a full 360 if start and end differ by a multiple of 360 but are not equal);
     * `"shortest"` takes the shorter way round (at most 180 deg).
     */
    readonly direction?: SweepDirection;
    /** Required minimum gap to buildings in metres, or null to skip threshold check. */
    readonly buildingClearanceM: number | null;
    /** Fallback required clearance for power lines lacking `clearanceM`, or null. */
    readonly powerLineClearanceM?: number | null;
    /** Whether to refine intervals around candidate minima using the chord allowance. Defaults to true. */
    readonly refine?: boolean;
    /**
     * Upper limit on the total number of pose evaluations (coarse + refinement), 1 to `MAX_SWEEP_SAMPLES`.
     * Defaults to `MAX_SWEEP_SAMPLES`. Mainly lets tests reach the cap; coarse samples are always all evaluated.
     */
    readonly maxEvaluations?: number;
}

export interface SweepSample {
    readonly slewDeg: number;
    readonly result: BoomClearanceResult;
}

export interface SwingSweepResult {
    readonly startSlewDeg: number;
    readonly endSlewDeg: number;
    readonly spanDeg: number;
    readonly stepDeg: number;
    readonly coarseSampleCount: number;
    readonly totalEvaluations: number;
    readonly coarseSamples: readonly SweepSample[];
    /** Slew angle of the worst pose = smallest (distance - limit) margin, see `poseMarginM`. */
    readonly worstSlewDeg: number;
    /** 3D distance of the critical obstacle (smallest margin) at the worst pose. With one common limit this is the minimum distance of the swing. */
    readonly worstDistanceM: number | null;
    /** Critical obstacle at the worst pose: the one with the smallest `distance - limit`, not necessarily the nearest. */
    readonly worstObstacle: ObstacleDistanceResult | null;
    readonly worstResult: BoomClearanceResult;
    readonly coarseAllowanceM: number;
    readonly guaranteedLowerBoundM: number | null;
    /**
     * Guaranteed lower bound of `distance - limit` over the whole swing, including gaps between
     * samples. PASS needs this to be >= 0; a negative value with no sampled FAIL gives NOT_CHECKED.
     */
    readonly guaranteedMarginM: number | null;
    /** True when refinement stopped at the evaluation limit (`MAX_SWEEP_SAMPLES` by default) while an interval could still hide a smaller margin. */
    readonly capReached: boolean;
    readonly collides: boolean;
    readonly underClearance: boolean;
    readonly overallStatus: ClearanceVerdictStatus;
}

function assertFiniteNumber(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

/**
 * Computes the largest horizontal distance `d_max` (in metres) from the vertical
 * crane slew axis `(cx, cy)` to any point on the boom cylinder solid.
 *
 * When `pivotOffsetM = 0` and `elevationDeg = 0`, this simplifies to
 * `sqrt(L^2 + r^2)`, matching `data/mobile/SOURCES.md`.
 */
export function maxSweepRadialReachM(boom: Omit<MobileBoomPose, "slewDeg">): number {
    const pivotOffsetM = boom.pivotOffsetM ?? INDICATIVE_BOOM_PIVOT_OFFSET_M;
    const phiRad = (boom.elevationDeg * Math.PI) / 180;
    const horizontalReach = pivotOffsetM + boom.boomLengthM * Math.cos(phiRad);
    const tipRimProjection = boom.boomRadiusM * Math.sin(phiRad);
    return Math.hypot(horizontalReach + tipRimProjection, boom.boomRadiusM);
}

/**
 * Between-samples chord allowance from `data/mobile/SOURCES.md`:
 *   `2 * d_max * sin(gap / 4)`
 * where `gap` is the angular spacing in degrees between adjacent samples.
 */
export function betweenSamplesAllowanceM(maxRadiusM: number, gapDeg: number): number {
    const absGapRad = (Math.abs(gapDeg) * Math.PI) / 180;
    return 2 * maxRadiusM * Math.sin(absGapRad / 4);
}

function normalizePositiveDeg(deg: number): number {
    const mod = deg % 360;
    return mod < 0 ? mod + 360 : mod;
}

function resolveSignedSpanDeg(startDeg: number, endDeg: number, direction: SweepDirection): number {
    if (direction === "signed") {
        return endDeg - startDeg;
    }
    const ccw = normalizePositiveDeg(endDeg - startDeg);
    if (direction === "ccw") {
        return endDeg !== startDeg && ccw === 0 ? 360 : ccw;
    }
    if (direction === "cw") {
        const cw = normalizePositiveDeg(startDeg - endDeg);
        return endDeg !== startDeg && cw === 0 ? -360 : -cw;
    }
    // "shortest": map difference to (-180, 180]
    return ccw > 180 ? ccw - 360 : ccw;
}

function buildCoarseAngles(startDeg: number, spanDeg: number, stepDeg: number): number[] {
    if (spanDeg === 0) {
        return [startDeg];
    }
    const absSpan = Math.abs(spanDeg);
    const sign = spanDeg >= 0 ? 1 : -1;
    const intervals = Math.ceil(absSpan / stepDeg);
    const sampleCount = intervals + 1;
    if (sampleCount > MAX_SWEEP_SAMPLES) {
        throw new RangeError(
            `Sweep requires ${sampleCount} coarse samples, exceeding MAX_SWEEP_SAMPLES (${MAX_SWEEP_SAMPLES}).`,
        );
    }

    const angles: number[] = [];
    for (let i = 0; i < intervals; i += 1) {
        angles.push(startDeg + sign * i * stepDeg);
    }
    angles.push(startDeg + spanDeg);
    return angles;
}

/**
 * Worst-case margin of one pose: the smallest `distance - required limit` over all checked
 * obstacles (limit counts as 0 m when none is entered). Negative means under a limit.
 * The sweep ranks poses by this margin, not by raw distance, so a power line with a larger
 * limit is not hidden behind a nearer building with a smaller limit. It changes by at most
 * the same amount as the distance, so the between-samples allowance applies to it unchanged.
 * Returns null when there are no obstacles.
 */
function poseMarginM(result: BoomClearanceResult): number | null {
    let margin: number | null = null;
    for (const item of result.obstacles) {
        const m = item.distanceM - (item.requiredClearanceM ?? 0);
        if (margin === null || m < margin) margin = m;
    }
    return margin;
}

function intervalMarginLowerBoundM(
    a: BoomClearanceResult,
    b: BoomClearanceResult,
    allowM: number,
): number | null {
    let lowest: number | null = null;
    const count = Math.min(a.obstacles.length, b.obstacles.length);
    for (let i = 0; i < count; i += 1) {
        const obsA = a.obstacles[i];
        const obsB = b.obstacles[i];
        if (!obsA || !obsB) continue;
        const req = obsA.requiredClearanceM ?? 0;
        const mA = obsA.distanceM - req;
        const mB = obsB.distanceM - (obsB.requiredClearanceM ?? 0);
        // Distance cannot be negative, so per-obstacle margin cannot drop below -req.
        const lbObs = Math.max(-req, Math.min(mA, mB) - allowM);
        if (lowest === null || lbObs < lowest) {
            lowest = lbObs;
        }
    }
    return lowest;
}

interface CandidateInterval {
    readonly aDeg: number;
    readonly bDeg: number;
    readonly aResult: BoomClearanceResult;
    readonly bResult: BoomClearanceResult;
}

/**
 * M7: Sweeps the crane slew angle from `startSlewDeg` to `endSlewDeg` in steps of
 * `stepDeg` (default 2 deg), evaluates M6 clearance at each sample, and optionally
 * refines candidate intervals so step-size choice changes the answer by < 10 cm.
 *
 * @throws RangeError for non-finite inputs, `stepDeg <= 0`, or coarse sample count > `MAX_SWEEP_SAMPLES`.
 */
export function sweepBoomClearance(input: SwingSweepInput): SwingSweepResult {
    assertFiniteNumber("startSlewDeg", input.startSlewDeg);
    assertFiniteNumber("endSlewDeg", input.endSlewDeg);
    const stepDeg = input.stepDeg ?? 2;
    assertFiniteNumber("stepDeg", stepDeg);
    if (stepDeg <= 0) {
        throw new RangeError("stepDeg must be greater than 0.");
    }
    const direction = input.direction ?? "signed";
    const refine = input.refine ?? true;
    const evaluationLimit = input.maxEvaluations ?? MAX_SWEEP_SAMPLES;
    if (!Number.isInteger(evaluationLimit) || evaluationLimit < 1 || evaluationLimit > MAX_SWEEP_SAMPLES) {
        throw new RangeError(`maxEvaluations must be an integer from 1 to ${MAX_SWEEP_SAMPLES}.`);
    }
    const spanDeg = resolveSignedSpanDeg(input.startSlewDeg, input.endSlewDeg, direction);
    const angles = buildCoarseAngles(input.startSlewDeg, spanDeg, stepDeg);

    // The boom is passed through unchanged: when pivot offset/height are left out, M6 applies the
    // INDICATIVE defaults itself and keeps their INDICATIVE provenance (they must not look like USER_INPUT).
    // M6 also validates the pose on every call, even when the scene has no obstacles.
    const evalAt = (slewDeg: number): BoomClearanceResult =>
        evaluateBoomClearance({
            scene: input.scene,
            boom: { ...input.boom, slewDeg },
            buildingClearanceM: input.buildingClearanceM,
            powerLineClearanceM: input.powerLineClearanceM,
        });

    const coarseSamples: SweepSample[] = angles.map((slewDeg) => ({
        slewDeg,
        result: evalAt(slewDeg),
    }));

    let totalEvaluations = coarseSamples.length;
    const first = coarseSamples[0];
    if (!first) {
        throw new Error("Internal error: coarseSamples is empty.");
    }

    let worstSample: SweepSample = first;
    let worstMargin = poseMarginM(first.result);
    // Flags cover EVERY evaluated pose (coarse and refinement), not only the final worst one.
    let anyCollides = false;
    let anyUnderClearance = false;
    let anyNotChecked = false;
    const noteFlags = (r: BoomClearanceResult): void => {
        if (r.collides) anyCollides = true;
        if (r.underClearance) anyUnderClearance = true;
        if (r.overallStatus === "NOT_CHECKED") anyNotChecked = true;
    };
    for (const sample of coarseSamples) {
        noteFlags(sample.result);
        const m = poseMarginM(sample.result);
        if (m !== null && (worstMargin === null || m < worstMargin)) {
            worstSample = sample;
            worstMargin = m;
        }
    }

    const dMax = maxSweepRadialReachM(input.boom);
    const coarseAllowanceM =
        coarseSamples.length <= 1 ? 0 : betweenSamplesAllowanceM(dMax, Math.min(stepDeg, Math.abs(spanDeg)));

    let remainingAllowanceM = coarseAllowanceM;

    // Every gap between neighbouring samples is an interval that may still hide a smaller margin.
    const queue: CandidateInterval[] = [];
    for (let i = 0; i < coarseSamples.length - 1; i += 1) {
        const left = coarseSamples[i];
        const right = coarseSamples[i + 1];
        if (!left || !right) continue;
        if (left.result.obstacles.length === 0 || right.result.obstacles.length === 0) continue;
        queue.push({
            aDeg: left.slewDeg,
            bDeg: right.slewDeg,
            aResult: left.result,
            bResult: right.result,
        });
    }

    if (refine && worstMargin !== null && coarseSamples.length > 1) {
        while (queue.length > 0 && totalEvaluations < evaluationLimit) {
            const currentWorst = worstMargin ?? Number.POSITIVE_INFINITY;
            // Pick the interval with the lowest possible lower bound so we converge on the global minimum quickly.
            let bestIdx = -1;
            let lowestBound = Number.POSITIVE_INFINITY;
            for (let i = 0; i < queue.length; i += 1) {
                const iv = queue[i];
                if (!iv) continue;
                const allow = betweenSamplesAllowanceM(dMax, iv.bDeg - iv.aDeg);
                if (allow <= REFINEMENT_TARGET_ALLOWANCE_M) continue;
                const lb = intervalMarginLowerBoundM(iv.aResult, iv.bResult, allow);
                if (lb !== null && lb < currentWorst && lb < lowestBound) {
                    lowestBound = lb;
                    bestIdx = i;
                }
            }

            if (bestIdx < 0) {
                break;
            }

            const iv = queue.splice(bestIdx, 1)[0];
            if (!iv) break;
            const midDeg = (iv.aDeg + iv.bDeg) / 2;
            const midResult = evalAt(midDeg);
            totalEvaluations += 1;
            noteFlags(midResult);
            const midDist = poseMarginM(midResult);
            if (midDist === null) continue;

            if (midDist < (worstMargin ?? Number.POSITIVE_INFINITY)) {
                worstSample = { slewDeg: midDeg, result: midResult };
                worstMargin = midDist;
            }

            queue.push({ aDeg: iv.aDeg, bDeg: midDeg, aResult: iv.aResult, bResult: midResult });
            queue.push({ aDeg: midDeg, bDeg: iv.bDeg, aResult: midResult, bResult: iv.bResult });
        }

        // Compute the tightest remaining interval allowance across all active intervals.
        let maxIntervalGapDeg = 0;
        const finalWorst = worstMargin ?? Number.POSITIVE_INFINITY;
        for (const iv of queue) {
            const allow = betweenSamplesAllowanceM(dMax, iv.bDeg - iv.aDeg);
            const lb = intervalMarginLowerBoundM(iv.aResult, iv.bResult, allow);
            if (lb !== null && lb < finalWorst) {
                maxIntervalGapDeg = Math.max(maxIntervalGapDeg, Math.abs(iv.bDeg - iv.aDeg));
            }
        }
        remainingAllowanceM = betweenSamplesAllowanceM(dMax, maxIntervalGapDeg);
    }

    // Guaranteed lower bound of the margin over the WHOLE swing: the worst sampled margin, or the
    // lower bound of any interval that is still unresolved, whichever is smaller (1-Lipschitz bound).
    let guaranteedMarginM: number | null = worstMargin;
    let capReached = false;
    if (worstMargin !== null) {
        for (const iv of queue) {
            const allow = betweenSamplesAllowanceM(dMax, iv.bDeg - iv.aDeg);
            const lb = intervalMarginLowerBoundM(iv.aResult, iv.bResult, allow);
            if (lb === null) continue;
            if (guaranteedMarginM === null || lb < guaranteedMarginM) guaranteedMarginM = lb;
            if (refine && allow > REFINEMENT_TARGET_ALLOWANCE_M && lb < worstMargin) capReached = true;
        }
    }

    // Critical obstacle = smallest margin (distance - limit) at the worst pose, not just the nearest one.
    let criticalObstacle: ObstacleDistanceResult | null = null;
    for (const item of worstSample.result.obstacles) {
        const m = item.distanceM - (item.requiredClearanceM ?? 0);
        const best = criticalObstacle
            ? criticalObstacle.distanceM - (criticalObstacle.requiredClearanceM ?? 0)
            : Number.POSITIVE_INFINITY;
        if (m < best) criticalObstacle = item;
    }
    const worstDistanceM = criticalObstacle ? criticalObstacle.distanceM : null;
    const guaranteedLowerBoundM =
        worstDistanceM === null ? null : Math.max(0, worstDistanceM - remainingAllowanceM);

    const collides = anyCollides;
    const underClearance = anyUnderClearance;

    // PASS only when clearance is guaranteed over the whole swing, including between samples.
    // If a gap between samples could still hide a pose under the limit, the verdict is NOT_CHECKED.
    const overallStatus: ClearanceVerdictStatus = underClearance
        ? "FAIL"
        : worstDistanceM === null || anyNotChecked || guaranteedMarginM === null || guaranteedMarginM < 0
          ? "NOT_CHECKED"
          : "PASS";

    return {
        startSlewDeg: input.startSlewDeg,
        endSlewDeg: input.endSlewDeg,
        spanDeg,
        stepDeg,
        coarseSampleCount: coarseSamples.length,
        totalEvaluations,
        coarseSamples,
        worstSlewDeg: worstSample.slewDeg,
        worstDistanceM,
        worstObstacle: criticalObstacle,
        worstResult: worstSample.result,
        coarseAllowanceM,
        guaranteedLowerBoundM,
        guaranteedMarginM,
        capReached,
        collides,
        underClearance,
        overallStatus,
    };
}
