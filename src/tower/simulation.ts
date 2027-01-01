/**
 * T5 — Tower Crane Motion Calculation.
 *
 * Pure kinematics simulation for slew, trolley, and hoist axes.
 * Uses trapezoidal velocity profiles with INDICATIVE acceleration/deceleration limits.
 * All calculations in SI units: metres, radians, seconds.
 *
 * Coordinate convention (application world, B2):
 * - X = East, Y = North, Z = Up
 * - Slew angle: 0 = North, positive = clockwise (toward East)
 * - Trolley radius: horizontal distance from slew centre to hook
 * - Hook height: vertical distance from ground to hook
 *
 * Velocity/acceleration limits are INDICATIVE project assumptions.
 * Manufacturer catalogues do not publish kinematic limits for MCT 88, MCT 85 F5, or JASO.
 */
import { isIssue33Model, resolveJibM } from "./modelRules";
import type {
    CraneCatalogueEntry,
} from "./types";
import type {
    AxisLimits,
    CraneMotionLimits,
    CranePose,
    CraneSimulationState,
    SimulationStepInput,
    SimulationStepOutcome,
    SimulationStepFailure,
    SimulationBoundaryImpactFailure,
    SimulationIssue,
} from "./simulationTypes";
import {
    DEFAULT_MOTION_LIMITS,
    normalizeAngle,
    shortestAngularDistance,
} from "./simulationTypes";

/** Numerical tolerance for position comparisons (metres or radians). */
const POSITION_TOLERANCE = 1e-6;

/**
 * Residual-velocity threshold below which a travel-boundary contact is
 * treated as coming to rest (metres per second).
 *
 * The boundary-contact rest check in step1DAxis previously compared the
 * contact velocity against a machine-epsilon-derived tolerance of roughly
 * 1e-15 m/s (Number.EPSILON * max(...) * 8). Repeated integration steps can
 * leave residual velocities of the order 1e-8 m/s, which are far above
 * 1e-15 m/s but numerically insignificant as motion. Those residuals caused
 * feasible boundary stops to be misreported as integration failures.
 *
 * A threshold of 1e-6 m/s is position-consistent: over a one-second timestep
 * it corresponds to a 1e-6 m position error, matching POSITION_TOLERANCE.
 *
 * The threshold is deliberately local to this boundary-contact rest
 * condition. It does not widen POSITION_TOLERANCE or any other tolerance, and
 * it does not mask genuine boundary impacts: those are filtered upstream by
 * the stopping-distance feasibility check (requiredStoppingDistance >
 * availableStoppingDistance + distanceEpsilon) and involve far larger residual
 * velocities, which still exceed 1e-6 m/s and are correctly reported.
 */
const VELOCITY_REST_TOLERANCE = 1e-6;

/**
 * Validates a crane simulation state for finite, reasonable values.
 */
function validateState(
    state: CraneSimulationState,
    label: string,
    trolleyRangeM: Readonly<[number, number]>,
    hookHeightRangeM: Readonly<[number, number]>,
): SimulationStepFailure | null {
    const isCurrent = label === "Current";
    const issuePrefix = isCurrent ? "current" : "target";
    if (
        typeof state.pose.slewRad !== "number" ||
        !Number.isFinite(state.pose.slewRad) ||
        typeof state.pose.trolleyRadiusM !== "number" ||
        !Number.isFinite(state.pose.trolleyRadiusM) ||
        typeof state.pose.hookHeightM !== "number" ||
        !Number.isFinite(state.pose.hookHeightM) ||
        typeof state.pose.timestampS !== "number" ||
        !Number.isFinite(state.pose.timestampS) ||
        typeof state.slewVelocityRadPerS !== "number" ||
        !Number.isFinite(state.slewVelocityRadPerS) ||
        typeof state.trolleyVelocityMPerS !== "number" ||
        !Number.isFinite(state.trolleyVelocityMPerS) ||
        typeof state.hoistVelocityMPerS !== "number" ||
        !Number.isFinite(state.hoistVelocityMPerS)
    ) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} state contains non-finite values.`,
        };
    }
    if (state.pose.trolleyRadiusM < trolleyRangeM[0] || state.pose.trolleyRadiusM > trolleyRangeM[1]) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} trolley radius ${state.pose.trolleyRadiusM} is outside travel range [${trolleyRangeM[0]}, ${trolleyRangeM[1]}].`,
        };
    }
    if (state.pose.hookHeightM < hookHeightRangeM[0] || state.pose.hookHeightM > hookHeightRangeM[1]) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} hook height ${state.pose.hookHeightM} is outside travel range [${hookHeightRangeM[0]}, ${hookHeightRangeM[1]}].`,
        };
    }
    // Velocity limit validation is done in stepSimulation with the input limits
    // This function only validates the state structure
    return null;
}

/**
 * Validates that initial velocities are within configured limits.
 */
function validateVelocities(
    state: CraneSimulationState,
    limits: CraneMotionLimits,
    label: string,
): SimulationStepFailure | null {
    const isCurrent = label === "Current";
    const issuePrefix = isCurrent ? "current" : "target";
    if (!Number.isFinite(state.slewVelocityRadPerS) || Math.abs(state.slewVelocityRadPerS) > limits.slew.maxVelocity + 1e-12) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} slew velocity ${state.slewVelocityRadPerS} exceeds maximum ${limits.slew.maxVelocity}.`,
        };
    }
    if (!Number.isFinite(state.trolleyVelocityMPerS) || Math.abs(state.trolleyVelocityMPerS) > limits.trolley.maxVelocity + 1e-12) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} trolley velocity ${state.trolleyVelocityMPerS} exceeds maximum ${limits.trolley.maxVelocity}.`,
        };
    }
    if (!Number.isFinite(state.hoistVelocityMPerS) || Math.abs(state.hoistVelocityMPerS) > limits.hoist.maxVelocity + 1e-12) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} hoist velocity ${state.hoistVelocityMPerS} exceeds maximum ${limits.hoist.maxVelocity}.`,
        };
    }
    return null;
}

/**
 * Validates a crane pose for finite, reasonable values.
 */
function validatePose(pose: CranePose, label: string): SimulationStepFailure | null {
    const isCurrent = label === "Current";
    const issuePrefix = isCurrent ? "current" : "target";
    if (
        typeof pose.slewRad !== "number" ||
        !Number.isFinite(pose.slewRad) ||
        typeof pose.trolleyRadiusM !== "number" ||
        !Number.isFinite(pose.trolleyRadiusM) ||
        typeof pose.hookHeightM !== "number" ||
        !Number.isFinite(pose.hookHeightM) ||
        typeof pose.timestampS !== "number" ||
        !Number.isFinite(pose.timestampS)
    ) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} pose contains non-finite values.`,
        };
    }
    if (pose.trolleyRadiusM < 0 || pose.hookHeightM < 0) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} pose has negative radius or height.`,
        };
    }
    return null;
}

/**
 * Validates motion limits for positive, finite values.
 */
function validateLimits(limits: CraneMotionLimits): SimulationStepFailure | null {
    const axes: Array<[string, AxisLimits]> = [
        ["slew", limits.slew],
        ["trolley", limits.trolley],
        ["hoist", limits.hoist],
    ];
    for (const [name, axis] of axes) {
        if (
            typeof axis.maxVelocity !== "number" ||
            !Number.isFinite(axis.maxVelocity) ||
            axis.maxVelocity <= 0 ||
            typeof axis.maxAcceleration !== "number" ||
            !Number.isFinite(axis.maxAcceleration) ||
            axis.maxAcceleration <= 0
        ) {
            return {
                status: "INVALID",
                issue: "invalid-limits",
                message: `${name} limits must be finite positive numbers.`,
            };
        }
        if (
            axis.provenance.kind !== "indicative" ||
            typeof axis.provenance.basis !== "string" ||
            axis.provenance.basis.trim().length === 0
        ) {
            return {
                status: "INVALID",
                issue: "invalid-limits",
                message: `${name} limits must have indicative provenance with a basis.`,
            };
        }
    }
    return null;
}

/**
 * Validates trolley and hook height ranges.
 */
function validateRanges(
    trolleyRangeM: Readonly<[number, number]>,
    hookHeightRangeM: Readonly<[number, number]>,
): SimulationStepFailure | null {
    if (
        trolleyRangeM[0] < 0 ||
        trolleyRangeM[1] < trolleyRangeM[0] ||
        !Number.isFinite(trolleyRangeM[0]) ||
        !Number.isFinite(trolleyRangeM[1])
    ) {
        return {
            status: "INVALID",
            issue: "invalid-ranges",
            message: "Trolley range must be finite with min >= 0 and max >= min.",
        };
    }
    if (
        hookHeightRangeM[0] < 0 ||
        hookHeightRangeM[1] < hookHeightRangeM[0] ||
        !Number.isFinite(hookHeightRangeM[0]) ||
        !Number.isFinite(hookHeightRangeM[1])
    ) {
        return {
            status: "INVALID",
            issue: "invalid-ranges",
            message: "Hook height range must be finite with min >= 0 and max >= min.",
        };
    }
    return null;
}

/**
 * Validates the time step.
 */
function validateDt(dt: number): SimulationStepFailure | null {
    if (
        typeof dt !== "number" ||
        !Number.isFinite(dt) ||
        dt <= 0
    ) {
        return {
            status: "INVALID",
            issue: "invalid-dt",
            message: "Time step dt must be a finite positive number.",
        };
    }
    return null;
}

/**
 * Clamps a value to a range.
 */
function clamp(value: number, min: number, max: number): number {
    return Math.max(min, Math.min(max, value));
}

/**
 * Computes the stopping distance for a given velocity and max acceleration.
 * This is the distance needed to decelerate from current velocity to zero.
 */
function stoppingDistance(velocity: number, maxAcceleration: number): number {
    const v = Math.abs(velocity);
    return (v * v) / (2 * maxAcceleration);
}

/** Floating-point slack for comparing two independently computed distances. */
function distanceRoundoffTolerance(...values: number[]): number {
    return Number.EPSILON * Math.max(1, ...values.map(Math.abs)) * 8;
}

/**
 * Computes the time at which a trajectory reaches a boundary, solving:
 *   position + velocity * t + 0.5 * acceleration * t^2 = boundary
 *
 * Returns the smallest positive time t, or null if the boundary is never
 * reached for t > 0.
 */
function timeToBoundaryContact(
    position: number,
    velocity: number,
    acceleration: number,
    boundary: number,
): number | null {
    const a = 0.5 * acceleration;
    const b = velocity;
    const c = position - boundary;

    if (Math.abs(a) < 1e-15) {
        if (Math.abs(b) < 1e-15) return null;
        const t = -c / b;
        return t > TIME_EPSILON ? t : null;
    }

    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;

    const sqrtDisc = Math.sqrt(disc);
    const t1 = (-b - sqrtDisc) / (2 * a);
    const t2 = (-b + sqrtDisc) / (2 * a);

    let minT: number | null = null;
    for (const t of [t1, t2]) {
        if (t > TIME_EPSILON && (minT === null || t < minT)) {
            minT = t;
        }
    }
    return minT;
}

/**
 * Result of a successful 1D integration step.
 */
interface Step1DOkResult {
    readonly status: "ok";
    readonly newPos: number;
    readonly newVel: number;
    readonly complete: boolean;
    readonly distance: number;
    readonly averageVelocity: number;
}

/**
 * Result of a failed 1D integration step (iteration budget exhausted or
 * non-progressing state detected). Callers must treat this as an explicit
 * integration failure, not a partial valid state.
 */
interface Step1DFailureResult {
    readonly status: "integration-failure";
    readonly axis: string;
    readonly eventCount: number;
    readonly remainingDt: number;
    readonly position: number;
    readonly velocity: number;
    readonly target: number;
    readonly message: string;
}

interface Step1DBoundaryImpactResult extends Omit<Step1DOkResult, "status"> {
    readonly status: "boundary-impact";
    readonly boundaryPositionM: number;
    readonly requiredStoppingDistanceM: number;
    readonly availableStoppingDistanceM: number;
}

type Step1DResult = Step1DOkResult | Step1DFailureResult | Step1DBoundaryImpactResult;
type LinearAxisName = "trolley" | "hoist";

/**
 * Maximum number of event-loop iterations allowed per integration call.
 *
 * Reasoning: In a single timestep, a 1D axis can meaningfully transition
 * through at most a small number of phases:
 *   1. Brake to zero (moving away from target or within stopping distance)
 *   2. Accelerate from rest toward target
 *   3. Accelerate to max velocity
 *   4. Cruise at max velocity
 *   5. Decelerate to stop at target
 * Each phase transition consumes a strictly positive amount of remaining
 * timestep or moves the axis to a new qualitative state (stopped, at vmax,
 * at target). A target crossing can add at most one additional brake/reverse
 * cycle. Ten iterations is therefore more than enough for any physically
 * meaningful scenario; 100 provides a large safety margin while still
 * guaranteeing termination.
 */
const MAX_EVENT_ITERATIONS = 100;

/**
 * Numerical threshold below which remaining timestep is considered exhausted.
 */
const TIME_EPSILON = 1e-12;

/**
 * Shared event-based 1D motion integrator.
 *
 * Models acceleration, cruise, braking, and exact stopping at a target along
 * a single axis. All physics use SI units (metres or radians, seconds).
 *
 * The integrator is bounded: it performs at most MAX_EVENT_ITERATIONS loop
 * iterations per call. Each iteration either consumes a strictly positive
 * amount of remaining timestep or performs a legitimate state transition
 * that guarantees progress. Zero-duration or repeated non-progressing
 * transitions are detected. If the iteration budget is exhausted before the
 * timestep is fully processed, an explicit integration failure is returned
 * instead of hanging or returning a partial state as valid.
 *
 * Physics:
 *   - Deceleration always opposes velocity: a = -sign(v) * amax
 *   - Stopping distance: d_stop = v^2 / (2 * amax)
 *   - Time to stop: t_stop = |v| / amax
 *   - Acceleration toward target: a = dir * amax (dir = sign(target - pos))
 *   - Velocity is never allowed to exceed vmax in magnitude
 *   - Acceleration magnitude never exceeds amax
 *
 * @param pos - Current position
 * @param vel - Current velocity (signed)
 * @param target - Target position
 * @param dt - Time step (must be positive and finite)
 * @param vmax - Maximum velocity magnitude
 * @param amax - Maximum acceleration magnitude
 * @param tolerance - Position and velocity tolerance for completion
 * @param axis - Axis name used in diagnostic messages
 * @returns a successful 1D state, an explicit boundary-impact result when a
 *          finite-amax stop is infeasible, or an integration-failure result
 */
export function step1DAxis(
    pos: number,
    vel: number,
    target: number,
    dt: number,
    vmax: number,
    amax: number,
    tolerance: number,
    axis: string,
    minPos?: number,
    maxPos?: number,
): Step1DResult {
    let remaining = dt;
    let position = pos;
    let velocity = vel;
    let totalDistance = 0;
    let iterations = 0;

    /**
     * Integrates one constant-acceleration event, splitting at a travel-boundary
     * collision when necessary. `snapVelocity` is used only when this segment
     * reaches a mathematically calculated event (stop, vmax, or braking switch).
     */
    const boundaryImpactResult = (
        boundary: number,
        startPosition: number,
        startVelocity: number,
    ): Step1DBoundaryImpactResult => ({
        status: "boundary-impact",
        newPos: boundary,
        newVel: 0,
        complete: false,
        distance: totalDistance,
        averageVelocity: totalDistance / dt,
        boundaryPositionM: boundary,
        requiredStoppingDistanceM: stoppingDistance(startVelocity, amax),
        availableStoppingDistanceM: Math.max(0, Math.abs(boundary - startPosition)),
    });

    const advance = (
        acceleration: number,
        eventTime: number,
        snapVelocity?: number,
    ): Step1DOkResult | Step1DFailureResult | Step1DBoundaryImpactResult | null => {
        const duration = Math.min(eventTime, remaining);
        if (duration <= 0) return null;

        const segmentStartPosition = position;
        const segmentStartVelocity = velocity;
        const movingDirection = velocity > 0
            ? 1
            : velocity < 0
                ? -1
                : acceleration >= 0
                    ? 1
                    : -1;
        const boundary = movingDirection < 0 ? minPos : maxPos;
        if (boundary !== undefined) {
            const contactTime = timeToBoundaryContact(position, velocity, acceleration, boundary);
            if (contactTime !== null && contactTime <= duration) {
                const displacement = velocity * contactTime + 0.5 * acceleration * contactTime * contactTime;
                const contactVelocity = velocity + acceleration * contactTime;
                totalDistance += Math.abs(displacement);

                const requiredStoppingDistance = stoppingDistance(segmentStartVelocity, amax);
                const availableStoppingDistance = Math.abs(boundary - segmentStartPosition);
                const distanceEpsilon = distanceRoundoffTolerance(
                    requiredStoppingDistance,
                    availableStoppingDistance,
                    boundary,
                );
                if (requiredStoppingDistance > availableStoppingDistance + distanceEpsilon) {
                    return boundaryImpactResult(boundary, segmentStartPosition, segmentStartVelocity);
                }

                // Reaching the boundary at numerical rest is a feasible amax-limited stop.
                // Use a localized residual-velocity tolerance (~1e-6 m/s) rather than a
                // machine-epsilon threshold (~1e-15 m/s): integration roundoff can leave
                // residual velocities of order 1e-8 m/s, which are insignificant as motion
                // but far above 1e-15 m/s. Genuine boundary impacts involve much larger
                // residual velocities and are still reported by the branches below.
                if (Math.abs(contactVelocity) <= VELOCITY_REST_TOLERANCE) {
                    return {
                        status: "ok",
                        newPos: boundary,
                        newVel: 0,
                        complete: false,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }

                return {
                    status: "integration-failure",
                    axis,
                    eventCount: iterations,
                    remainingDt: remaining,
                    position,
                    velocity,
                    target,
                    message: `${axis} reached travel boundary ${boundary} with residual velocity ` +
                        `${contactVelocity} despite sufficient stopping distance.`,
                };
            }
        }

        const displacement = velocity * duration + 0.5 * acceleration * duration * duration;
        position += displacement;
        velocity += acceleration * duration;
        remaining -= duration;
        totalDistance += Math.abs(displacement);

        if (snapVelocity !== undefined && duration === eventTime) {
            velocity = snapVelocity;
        }

        // If tolerance-level proximity leaves insufficient distance to brake,
        // report the same explicit impact as a mathematically detected contact.
        if (minPos !== undefined && position <= minPos + tolerance && velocity < -tolerance) {
            const availableNow = Math.max(0, position - minPos);
            const requiredNow = stoppingDistance(velocity, amax);
            if (requiredNow > availableNow + distanceRoundoffTolerance(requiredNow, availableNow, minPos)) {
                return boundaryImpactResult(minPos, position, velocity);
            }
            if (position <= minPos) {
                return {
                    status: "integration-failure",
                    axis,
                    eventCount: iterations,
                    remainingDt: remaining,
                    position,
                    velocity,
                    target,
                    message: `${axis} reached its minimum travel limit with residual outward velocity despite sufficient stopping distance.`,
                };
            }
        }
        if (maxPos !== undefined && position >= maxPos - tolerance && velocity > tolerance) {
            const availableNow = Math.max(0, maxPos - position);
            const requiredNow = stoppingDistance(velocity, amax);
            if (requiredNow > availableNow + distanceRoundoffTolerance(requiredNow, availableNow, maxPos)) {
                return boundaryImpactResult(maxPos, position, velocity);
            }
            if (position >= maxPos) {
                return {
                    status: "integration-failure",
                    axis,
                    eventCount: iterations,
                    remainingDt: remaining,
                    position,
                    velocity,
                    target,
                    message: `${axis} reached its maximum travel limit with residual outward velocity despite sufficient stopping distance.`,
                };
            }
        }
        return null;
    };

    while (remaining > TIME_EPSILON && iterations < MAX_EVENT_ITERATIONS) {
        iterations += 1;

        // A state already at the target is complete only when it is also at rest.
        const distToTarget = target - position;
        const absDist = Math.abs(distToTarget);
        if (absDist <= tolerance && Math.abs(velocity) <= tolerance) {
            return {
                status: "ok",
                newPos: target,
                newVel: 0,
                complete: true,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }

        // An input already on a travel limit and moving outward cannot stop
        // within the zero distance available; return an explicit impact failure.
        if (minPos !== undefined && position <= minPos && velocity < 0) {
            return boundaryImpactResult(minPos, position, velocity);
        }
        if (maxPos !== undefined && position >= maxPos && velocity > 0) {
            return boundaryImpactResult(maxPos, position, velocity);
        }

        // At the target with residual speed, first brake in the direction
        // opposite velocity. Recompute target direction after reaching rest.
        if (absDist <= tolerance && velocity !== 0) {
            const stopTime = Math.abs(velocity) / amax;
            const acceleration = velocity > 0 ? -amax : amax;
            const stopVelocity = advance(acceleration, stopTime, 0);
            if (stopVelocity) return stopVelocity;
            continue;
        }

        const direction = distToTarget > 0 ? 1 : -1;
        const velocityTowardTarget = velocity * direction;

        // If moving away, apply target-directed acceleration only until the
        // velocity reaches zero. The next event recalculates the new distance.
        if (velocityTowardTarget < 0) {
            const stopTime = -velocityTowardTarget / amax;
            const stopVelocity = advance(direction * amax, stopTime, 0);
            if (stopVelocity) return stopVelocity;
            continue;
        }

        const stoppingDist = stoppingDistance(velocityTowardTarget, amax);
        if (absDist <= stoppingDist + tolerance) {
            // Brake at amax. If the target is inside the current stopping
            // distance, crossing it is unavoidable; continue braking through
            // the crossing, then re-plan from the actual stop position.
            const stopTime = velocityTowardTarget / amax;
            const stopVelocity = advance(-direction * amax, stopTime, 0);
            if (stopVelocity) return stopVelocity;
            continue;
        }

        // Outside the braking region, solve the exact acceleration-to-braking
        // switch. For a triangular profile:
        //   d = (vPeak²-v0²)/(2a) + vPeak²/(2a)
        //   vPeak² = (v0² + 2ad)/2
        const peakVelocity = Math.sqrt(
            Math.max(0, (velocityTowardTarget * velocityTowardTarget + 2 * amax * absDist) / 2),
        );

        if (peakVelocity <= vmax) {
            const switchTime = Math.max(0, (peakVelocity - velocityTowardTarget) / amax);
            if (switchTime > 0) {
                const switchVelocity = direction * peakVelocity;
                const boundaryStop = advance(direction * amax, switchTime, switchVelocity);
                if (boundaryStop) return boundaryStop;
                continue;
            }

            // Equality at the switching curve means braking begins now.
            const stopTime = velocityTowardTarget / amax;
            const stopVelocity = advance(-direction * amax, stopTime, 0);
            if (stopVelocity) return stopVelocity;
            continue;
        }

        // A trapezoidal profile reaches vmax first, then cruises exactly until
        // the vmax stopping distance remains. Each is a separate event so a
        // timestep that straddles either event is split rather than overrun.
        if (velocityTowardTarget < vmax) {
            const maxVelocityTime = (vmax - velocityTowardTarget) / amax;
            const boundaryStop = advance(direction * amax, maxVelocityTime, direction * vmax);
            if (boundaryStop) return boundaryStop;
            continue;
        }

        const cruiseStopDistance = stoppingDistance(vmax, amax);
        const cruiseTime = Math.max(0, (absDist - cruiseStopDistance) / vmax);
        if (cruiseTime > 0) {
            const boundaryStop = advance(0, cruiseTime, direction * vmax);
            if (boundaryStop) return boundaryStop;
            continue;
        }

        // Round-off can leave the state infinitesimally beyond the switch.
        // Enter the braking event without consuming an artificial extra phase.
        const stopTime = velocityTowardTarget / amax;
        const stopVelocity = advance(-direction * amax, stopTime, 0);
        if (stopVelocity) return stopVelocity;
    }

    if (iterations >= MAX_EVENT_ITERATIONS && remaining > TIME_EPSILON) {
        return {
            status: "integration-failure",
            axis,
            eventCount: iterations,
            remainingDt: remaining,
            position,
            velocity,
            target,
            message: `Integration failed to converge on ${axis} axis after ${iterations} events. ` +
                `remainingDt=${remaining.toPrecision(6)}, position=${position.toPrecision(6)}, ` +
                `velocity=${velocity.toPrecision(6)}, target=${target.toPrecision(6)}`,
        };
    }

    const complete = Math.abs(target - position) <= tolerance && Math.abs(velocity) <= tolerance;
    return {
        status: "ok",
        newPos: complete ? target : position,
        newVel: complete ? 0 : velocity,
        complete,
        distance: totalDistance,
        averageVelocity: totalDistance / dt,
    };
}

/**
 * Steps a single linear axis (trolley or hoist) using the shared 1D integrator.
 * Handles acceleration, cruising, deceleration, and direction reversal within a timestep.
 * Position is clamped to [minPos, maxPos]; outward velocity at a hard boundary
 * is reported by the caller (stepSimulation).
 *
 * @param currentPos - Current position
 * @param targetPos - Target position (already clamped to valid range)
 * @param currentVel - Current velocity (signed)
 * @param dt - Time step
 * @param limits - Axis limits (maxVelocity, maxAcceleration)
 * @param minPos - Minimum allowed position
 * @param maxPos - Maximum allowed position
 * @returns { newPos, newVel, complete, distance, averageVelocity } on success,
 *          or an integration-failure result
 */
function stepLinearAxis(
    currentPos: number,
    targetPos: number,
    currentVel: number,
    dt: number,
    limits: AxisLimits,
    minPos: number,
    maxPos: number,
    axisName: LinearAxisName,
): Step1DResult {
    const result = step1DAxis(
        currentPos,
        currentVel,
        targetPos,
        dt,
        limits.maxVelocity,
        limits.maxAcceleration,
        POSITION_TOLERANCE,
        axisName,
        minPos,
        maxPos,
    );

    if (result.status === "integration-failure" || result.status === "boundary-impact") {
        return result;
    }

    // Safety clamp: boundary-aware integration should already keep position
    // within bounds, but clamp as a final safety net.
    const clampedPos = clamp(result.newPos, minPos, maxPos);

    return {
        status: "ok",
        newPos: clampedPos,
        newVel: result.newVel,
        complete: result.complete,
        distance: result.distance,
        averageVelocity: result.averageVelocity,
    };
}

/**
 * Steps the slew axis using the shared 1D integrator with angular wrapping.
 *
 * Computes the shortest angular path from currentRad to targetRad, adjusts the
 * target to lie on that path, runs the shared 1D integrator, and normalizes the
 * resulting angle to [0, 2π).
 *
 * T5 angle convention: 0 = North, positive = clockwise (toward East).
 * This differs from B2/M6/M8 which use 0 = East, counter-clockwise positive.
 * The T5 convention is preserved here and is not changed.
 *
 * @param currentRad - Current slew angle in radians [0, 2π)
 * @param targetRad - Target slew angle in radians [0, 2π)
 * @param currentVel - Current angular velocity (signed, rad/s)
 * @param dt - Time step
 * @param limits - Axis limits (maxVelocity, maxAcceleration)
 * @returns { newRad, newVel, complete, distance, averageVelocity } on success,
 *          or an integration-failure result
 */
function stepSlewAxis(
    currentRad: number,
    targetRad: number,
    currentVel: number,
    dt: number,
    limits: AxisLimits,
): Step1DResult {
    // Shortest signed angular distance from current to target.
    const angularDistance = shortestAngularDistance(currentRad, targetRad);
    const absDistance = Math.abs(angularDistance);

    // Fast path: already at target with zero velocity.
    if (absDistance <= POSITION_TOLERANCE && Math.abs(currentVel) <= POSITION_TOLERANCE) {
        return {
            status: "ok",
            newPos: targetRad,
            newVel: 0,
            complete: true,
            distance: 0,
            averageVelocity: 0,
        };
    }

    // Adjust the target to lie on the shortest angular path from currentRad.
    // The integrator works on a linear axis; we map angular motion to a
    // virtual linear position where target = currentRad + angularDistance.
    const adjustedTarget = currentRad + angularDistance;

    const result = step1DAxis(
        currentRad,
        currentVel,
        adjustedTarget,
        dt,
        limits.maxVelocity,
        limits.maxAcceleration,
        POSITION_TOLERANCE,
        "slew",
    );

    if (result.status !== "ok") {
        return result;
    }

    // Normalize the resulting angle to [0, 2π).
    let newPos = normalizeAngle(result.newPos);

    // Snap near-zero raw positions to exactly 0 to avoid floating-point
    // wraparound to 2π (e.g., -1e-17 normalizes to 2π - 1e-17). Only snap
    // tiny negative values; legitimate small positive angles must be preserved.
    if (result.newPos < 0 && Math.abs(result.newPos) <= POSITION_TOLERANCE) {
        newPos = 0;
    }

    // Snap to target when within angular tolerance.
    const distToTarget = shortestAngularDistance(newPos, targetRad);
    if (Math.abs(distToTarget) <= POSITION_TOLERANCE) {
        newPos = targetRad;
    }

    return {
        status: "ok",
        newPos,
        newVel: result.newVel,
        complete: result.complete,
        distance: result.distance,
        averageVelocity: result.averageVelocity,
    };
}

function createBoundaryImpactFailure(
    current: CraneSimulationState,
    axis: LinearAxisName,
    impact: Step1DBoundaryImpactResult,
): SimulationBoundaryImpactFailure {
    const state: CraneSimulationState = axis === "trolley"
        ? {
            ...current,
            pose: { ...current.pose, trolleyRadiusM: impact.boundaryPositionM },
            trolleyVelocityMPerS: 0,
        }
        : {
            ...current,
            pose: { ...current.pose, hookHeightM: impact.boundaryPositionM },
            hoistVelocityMPerS: 0,
        };
    const label = axis === "trolley" ? "Trolley" : "Hoist";

    return {
        status: "BOUNDARY_IMPACT",
        issue: "infeasible-stop",
        state,
        slewComplete: false,
        trolleyComplete: false,
        hoistComplete: false,
        axis,
        boundaryPositionM: impact.boundaryPositionM,
        requiredStoppingDistanceM: impact.requiredStoppingDistanceM,
        availableStoppingDistanceM: impact.availableStoppingDistanceM,
        message: `${label} cannot stop before its travel boundary: ` +
            `required stopping distance ${impact.requiredStoppingDistanceM} m, ` +
            `available distance ${impact.availableStoppingDistanceM} m.`,
    };
}

/**
 * Performs a single simulation time step for all three axes.
 *
 * @param input - Current simulation state, target pose, dt, limits, and travel ranges
 * @returns Updated simulation state, completion flags
 */
export function stepSimulation(input: SimulationStepInput): SimulationStepOutcome {
    // Validate inputs
    const dtError = validateDt(input.dt);
    if (dtError) return dtError;

    const rangesError = validateRanges(input.trolleyRangeM, input.hookHeightRangeM);
    if (rangesError) return rangesError;

    const currentError = validateState(input.current, "Current", input.trolleyRangeM, input.hookHeightRangeM);
    if (currentError) return currentError;

    const targetError = validatePose(input.target, "Target");
    if (targetError) return targetError;

    const limitsError = validateLimits(input.limits);
    if (limitsError) return limitsError;

    // Validate initial velocities against configured limits
    const velocityError = validateVelocities(input.current, input.limits, "Current");
    if (velocityError) return velocityError;

    // Clamp target to allowed ranges
    const clampedTarget: CranePose = {
        slewRad: normalizeAngle(input.target.slewRad),
        trolleyRadiusM: clamp(input.target.trolleyRadiusM, input.trolleyRangeM[0], input.trolleyRangeM[1]),
        hookHeightM: clamp(input.target.hookHeightM, input.hookHeightRangeM[0], input.hookHeightRangeM[1]),
        timestampS: input.target.timestampS,
    };

    // Step each axis. Check for integration failures before using results.
    const slewResult = stepSlewAxis(
        input.current.pose.slewRad,
        clampedTarget.slewRad,
        input.current.slewVelocityRadPerS,
        input.dt,
        input.limits.slew,
    );
    if (slewResult.status === "integration-failure") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: slewResult.message,
        };
    }
    if (slewResult.status === "boundary-impact") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: "Slew axis cannot produce a linear travel-boundary impact.",
        };
    }

    const trolleyResult = stepLinearAxis(
        input.current.pose.trolleyRadiusM,
        clampedTarget.trolleyRadiusM,
        input.current.trolleyVelocityMPerS,
        input.dt,
        input.limits.trolley,
        input.trolleyRangeM[0],
        input.trolleyRangeM[1],
        "trolley",
    );
    if (trolleyResult.status === "integration-failure") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: trolleyResult.message,
        };
    }
    if (trolleyResult.status === "boundary-impact") {
        return createBoundaryImpactFailure(input.current, "trolley", trolleyResult);
    }

    const hoistResult = stepLinearAxis(
        input.current.pose.hookHeightM,
        clampedTarget.hookHeightM,
        input.current.hoistVelocityMPerS,
        input.dt,
        input.limits.hoist,
        input.hookHeightRangeM[0],
        input.hookHeightRangeM[1],
        "hoist",
    );
    if (hoistResult.status === "integration-failure") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: hoistResult.message,
        };
    }
    if (hoistResult.status === "boundary-impact") {
        return createBoundaryImpactFailure(input.current, "hoist", hoistResult);
    }

    // C1: A travel-boundary stop that lands exactly on the (unclamped)
    // target with zero velocity counts as completion. This only applies when
    // the target was not clamped to the boundary (i.e. the target naturally
    // equals min/max), distinguishing a target stop from a physical hard stop
    // at a clamped target beyond which the crane cannot travel.
    const trolleyNotClamped = clampedTarget.trolleyRadiusM === input.target.trolleyRadiusM;
    const hoistNotClamped = clampedTarget.hookHeightM === input.target.hookHeightM;
    const trolleyAtBoundary =
        Math.abs(trolleyResult.newPos - input.trolleyRangeM[0]) <= POSITION_TOLERANCE ||
        Math.abs(trolleyResult.newPos - input.trolleyRangeM[1]) <= POSITION_TOLERANCE;
    const hoistAtBoundary =
        Math.abs(hoistResult.newPos - input.hookHeightRangeM[0]) <= POSITION_TOLERANCE ||
        Math.abs(hoistResult.newPos - input.hookHeightRangeM[1]) <= POSITION_TOLERANCE;

    const trolleyComplete = trolleyResult.complete ||
        (!trolleyResult.complete &&
            trolleyNotClamped &&
            Math.abs(trolleyResult.newPos - clampedTarget.trolleyRadiusM) <= POSITION_TOLERANCE &&
            Math.abs(trolleyResult.newVel) <= POSITION_TOLERANCE &&
            trolleyAtBoundary);

    const hoistComplete = hoistResult.complete ||
        (!hoistResult.complete &&
            hoistNotClamped &&
            Math.abs(hoistResult.newPos - clampedTarget.hookHeightM) <= POSITION_TOLERANCE &&
            Math.abs(hoistResult.newVel) <= POSITION_TOLERANCE &&
            hoistAtBoundary);

    const newPose: CranePose = {
        slewRad: slewResult.newPos,
        trolleyRadiusM: trolleyResult.newPos,
        hookHeightM: hoistResult.newPos,
        timestampS: input.current.pose.timestampS + input.dt,
    };

    const newState: CraneSimulationState = {
        pose: newPose,
        slewVelocityRadPerS: slewResult.newVel,
        trolleyVelocityMPerS: trolleyResult.newVel,
        hoistVelocityMPerS: hoistResult.newVel,
    };

    // Never return an outward velocity at an actual travel limit. Interior
    // points merely close to a limit remain valid when there is still room to brake.
    const trolleyBoundaryTol = distanceRoundoffTolerance(...input.trolleyRangeM);
    const hookBoundaryTol = distanceRoundoffTolerance(...input.hookHeightRangeM);
    const boundaryVelocityTol = 1e-12;
    if (Math.abs(newState.pose.trolleyRadiusM - input.trolleyRangeM[0]) <= trolleyBoundaryTol) {
        if (newState.trolleyVelocityMPerS < -boundaryVelocityTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Trolley at minimum radius ${input.trolleyRangeM[0]} with outward velocity ${newState.trolleyVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.trolleyRadiusM - input.trolleyRangeM[1]) <= trolleyBoundaryTol) {
        if (newState.trolleyVelocityMPerS > boundaryVelocityTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Trolley at maximum radius ${input.trolleyRangeM[1]} with outward velocity ${newState.trolleyVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.hookHeightM - input.hookHeightRangeM[0]) <= hookBoundaryTol) {
        if (newState.hoistVelocityMPerS < -boundaryVelocityTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Hook at minimum height ${input.hookHeightRangeM[0]} with outward velocity ${newState.hoistVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.hookHeightM - input.hookHeightRangeM[1]) <= hookBoundaryTol) {
        if (newState.hoistVelocityMPerS > boundaryVelocityTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Hook at maximum height ${input.hookHeightRangeM[1]} with outward velocity ${newState.hoistVelocityMPerS}.`,
            };
        }
    }

    return {
        status: "OK",
        state: newState,
        slewComplete: slewResult.complete,
        trolleyComplete: trolleyComplete,
        hoistComplete: hoistComplete,
    };
}

/**
 * Creates motion limits from a crane catalogue entry.
 *
 * Since the catalogue does not contain kinematic limits, this returns the
 * DEFAULT_MOTION_LIMITS with INDICATIVE provenance. The crane ID and model ID
 * are included in the result for traceability.
 */
export function createMotionLimitsFromCatalogue(
    crane: CraneCatalogueEntry,
): CraneMotionLimits {
    // Catalogue does not have velocity/acceleration data.
    // Return defaults with crane-specific provenance basis.
    const basisSuffix = ` for ${crane.name} (${crane.id})`;
    return {
        slew: {
            ...DEFAULT_MOTION_LIMITS.slew,
            provenance: {
                kind: "indicative",
                basis: DEFAULT_MOTION_LIMITS.slew.provenance.basis + basisSuffix,
            },
        },
        trolley: {
            ...DEFAULT_MOTION_LIMITS.trolley,
            provenance: {
                kind: "indicative",
                basis: DEFAULT_MOTION_LIMITS.trolley.provenance.basis + basisSuffix,
            },
        },
        hoist: {
            ...DEFAULT_MOTION_LIMITS.hoist,
            provenance: {
                kind: "indicative",
                basis: DEFAULT_MOTION_LIMITS.hoist.provenance.basis + basisSuffix,
            },
        },
    };
}

/**
 * Extracts trolley travel range from a crane catalogue entry for a specific jib.
 *
 * Returns [minRadiusM, jibM] in metres. The minimum radius comes from the
 * load chart's minRadiusM for the installed jib. The maximum is the jib length.
 */
export function getTrolleyRangeFromCatalogue(
    crane: CraneCatalogueEntry,
    jibM: number,
): Readonly<[number, number]> | null {
    const resolution = resolveJibM(crane, jibM);
    if (!resolution.ok) {
        return null;
    }
    const effectiveJibM = resolution.effectiveJibM;
    const row = crane.loadChart.find((r) => r.jibM.value === effectiveJibM);
    if (!row) {
        return null;
    }
    return [row.minRadiusM.value, effectiveJibM] as const;
}

function hookHeightRangeFromValue(
    height: CraneCatalogueEntry["heightUnderHookM"],
): Readonly<[number, number]> | null {
    if ("kind" in height && height.kind === "notStated") {
        return null;
    }
    // TypeScript doesn't narrow the union after the check, so we assert the value exists
    const heightValue = "value" in height ? height.value : null;
    if (heightValue === null) {
        return null;
    }
    return [0, heightValue] as const;
}

/**
 * Extracts hook height range from a crane catalogue entry.
 *
 * Returns [0, heightUnderHookM] in metres, or null when the applicable height
 * is notStated.
 *
 * For the Issue #33 models a supplied jib is resolved to its published
 * effective jib first. An unresolved jib returns null: the raw requested jib
 * is never used to look up a height range. When jib-specific
 * heightUnderHookByJibM data exists, the range matching the effective jib is
 * used; otherwise the general heightUnderHookM is the fallback.
 *
 * For legacy exact-jib models the historical behaviour is retained: a supplied
 * jib uses the matching jib-specific range when heightUnderHookByJibM exists
 * (returning null if none matches), and otherwise falls back to the general
 * heightUnderHookM, including for an unpublished requested jib such as the
 * MCT 88 at 32.5 m.
 */
export function getHookHeightRangeFromCatalogue(
    crane: CraneCatalogueEntry,
    jibM?: number,
): Readonly<[number, number]> | null {
    if (isIssue33Model(crane)) {
        if (jibM !== undefined) {
            const resolution = resolveJibM(crane, jibM);
            if (!resolution.ok) {
                return null;
            }
            if (crane.heightUnderHookByJibM) {
                const effectiveJibM = resolution.effectiveJibM;
                const range = crane.heightUnderHookByJibM.find(
                    (r) => effectiveJibM >= r.minJibM && effectiveJibM <= r.maxJibM,
                );
                if (!range) {
                    return null;
                }
                return hookHeightRangeFromValue(range.heightUnderHookM);
            }
        }
        return hookHeightRangeFromValue(crane.heightUnderHookM);
    }

    // Legacy exact-jib models: preserve the historical lookup order.
    if (jibM !== undefined && crane.heightUnderHookByJibM) {
        const range = crane.heightUnderHookByJibM.find(
            (r) => jibM >= r.minJibM && jibM <= r.maxJibM,
        );
        if (!range) {
            // JibM provided but no matching range: unsupported configuration
            return null;
        }
        return hookHeightRangeFromValue(range.heightUnderHookM);
    }
    return hookHeightRangeFromValue(crane.heightUnderHookM);
}

/**
 * Checks if a crane type is supported by the simulation.
 * Only trolley-jib cranes are currently supported.
 */
export function isCraneTypeSupported(crane: CraneCatalogueEntry): boolean {
    return crane.craneType === "trolley-jib";
}

/**
 * Creates a default crane simulation state at rest.
 * Re-exported from simulationTypes for convenience.
 */
export { createDefaultState } from "./simulationTypes";

/**
 * Creates a default crane pose at rest.
 * Re-exported from simulationTypes for convenience.
 */
export { createDefaultPose } from "./simulationTypes";

/**
 * Creates a new simulation state with updated pose and/or velocities.
 * Re-exported from simulationTypes for convenience.
 */
export { withState } from "./simulationTypes";

/**
 * Creates a SimulationStepInput from a crane catalogue entry and pose targets.
 *
 * Validates that the crane is supported and the required catalogue data exists.
 * Returns the input object or a failure outcome.
 */
export function createSimulationInput(
    crane: CraneCatalogueEntry,
    current: CraneSimulationState,
    target: CranePose,
    dt: number,
    jibM: number,
    limits?: CraneMotionLimits,
): SimulationStepInput | SimulationStepFailure {
    if (!isCraneTypeSupported(crane)) {
        return {
            status: "UNSUPPORTED",
            issue: "unsupported-crane-type",
            message: `Crane "${crane.id}" is a ${crane.craneType}; simulation supports trolley-jib only.`,
        };
    }

    const trolleyRange = getTrolleyRangeFromCatalogue(crane, jibM);
    if (!trolleyRange) {
        return {
            status: "INVALID",
            issue: "missing-catalogue-data",
            message: `Jib ${jibM} m not found in load chart for crane "${crane.id}".`,
        };
    }

    const hookHeightRange = getHookHeightRangeFromCatalogue(crane, trolleyRange[1]);
    if (!hookHeightRange) {
        return {
            status: "INVALID",
            issue: "missing-catalogue-data",
            message: `Height under hook not stated for crane "${crane.id}".`,
        };
    }

    // Validate initial velocities against configured limits
    const effectiveLimits = limits ?? createMotionLimitsFromCatalogue(crane);
    const limitsError = validateLimits(effectiveLimits);
    if (limitsError) return limitsError;
    const velocityError = validateVelocities(current, effectiveLimits, "Current");
    if (velocityError) return velocityError;

    return {
        current,
        target,
        dt,
        limits: effectiveLimits,
        trolleyRangeM: trolleyRange,
        hookHeightRangeM: hookHeightRange,
    };
}