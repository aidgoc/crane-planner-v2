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

type Step1DResult = Step1DOkResult | Step1DFailureResult;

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
 * @returns { status: "ok", ... } on success, or
 *          { status: "integration-failure", ... } on bounded failure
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

    while (remaining > TIME_EPSILON && iterations < MAX_EVENT_ITERATIONS) {
        iterations += 1;

        // ---- Boundary hard-stop: at a travel boundary with outward velocity ----
        // If the crane is already at (or within tolerance of) a boundary and
        // moving outward, it has hit a hard stop. Zero velocity and hold position.
        if (minPos !== undefined && position <= minPos + tolerance && velocity < -tolerance) {
            return {
                status: "ok",
                newPos: minPos,
                newVel: 0,
                complete: false,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }
        if (maxPos !== undefined && position >= maxPos - tolerance && velocity > tolerance) {
            return {
                status: "ok",
                newPos: maxPos,
                newVel: 0,
                complete: false,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }

        const distToTarget = target - position;
        const absDist = Math.abs(distToTarget);
        const dir = distToTarget >= 0 ? 1 : -1;

        // Completion: at target with zero velocity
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

        const movingAway = velocity * dir < 0;
        const stopDist = stoppingDistance(velocity, amax);

        // ---- Phase 1: BRAKE ----
        // Brake when moving away from target, or when within stopping distance.
        // Deceleration always opposes velocity (reduces magnitude).
        if (movingAway || absDist <= stopDist + tolerance) {
            const tStop = Math.abs(velocity) / amax;

            // Check for boundary crossing during braking. If the crane would
            // cross a travel boundary while decelerating, hard-stop at the
            // boundary instead of crossing it.
            const brakeBoundary =
                velocity < 0 ? minPos : velocity > 0 ? maxPos : undefined;
            if (brakeBoundary !== undefined) {
                const brakeAccel = velocity > 0 ? -amax : amax;
                const tContact = timeToBoundaryContact(
                    position,
                    velocity,
                    brakeAccel,
                    brakeBoundary,
                );
                if (tContact !== null && tContact <= remaining + tolerance) {
                    const contactDist =
                        velocity * tContact + 0.5 * brakeAccel * tContact * tContact;
                    totalDistance += Math.abs(contactDist);
                    return {
                        status: "ok",
                        newPos: brakeBoundary,
                        newVel: 0,
                        complete: false,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }
            }

            if (tStop >= remaining) {
                // Cannot reach zero velocity within remaining time: decelerate
                // for the whole remaining timestep.
                const accel = velocity > 0 ? -amax : amax;
                const newVel = velocity + accel * remaining;
                const dist = velocity * remaining + 0.5 * accel * remaining * remaining;
                const newPos = position + dist;

                // Check if braking put us at a boundary with outward velocity.
                // The crane may not have zeroed its velocity within the timestep,
                // but if it's at (or within tolerance of) the boundary moving
                // outward, it has hit a hard stop.
                const brakeBoundary =
                    velocity < 0 ? minPos : velocity > 0 ? maxPos : undefined;
                if (brakeBoundary !== undefined) {
                    const atBoundary =
                        velocity < 0
                            ? newPos <= brakeBoundary + tolerance
                            : newPos >= brakeBoundary - tolerance;
                    const outwardVel =
                        velocity < 0 ? newVel < -tolerance : newVel > tolerance;
                    if (atBoundary && outwardVel) {
                        totalDistance += Math.abs(dist);
                        return {
                            status: "ok",
                            newPos: brakeBoundary,
                            newVel: 0,
                            complete: false,
                            distance: totalDistance,
                            averageVelocity: totalDistance / dt,
                        };
                    }
                }

                totalDistance += Math.abs(dist);

                // Check if we arrived at target with zero velocity.
                const newDist = target - newPos;
                if (Math.abs(newDist) <= tolerance && Math.abs(newVel) <= tolerance) {
                    return {
                        status: "ok",
                        newPos: target,
                        newVel: 0,
                        complete: true,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }

                position = newPos;
                velocity = newVel;
                remaining = 0;
            } else {
                // Will reach zero velocity within this timestep.
                const velDir = velocity > 0 ? 1 : velocity < 0 ? -1 : 0;
                const posAfterStop = position + velDir * stopDist;
                const remainingAfterStop = remaining - tStop;

                totalDistance += stopDist;

                const newDistToTarget = target - posAfterStop;
                if (Math.abs(newDistToTarget) <= tolerance) {
                    // Stopped exactly at the target.
                    return {
                        status: "ok",
                        newPos: target,
                        newVel: 0,
                        complete: true,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }

                // Continue from the stopped position; the next loop iteration
                // will accelerate toward the target from rest.
                position = posAfterStop;
                velocity = 0;
                remaining = remainingAfterStop;
            }
            continue;
        }

        // ---- Phase 2: ACCELERATE toward target ----
        // Not in braking zone: accelerate toward vmax.
        const vToward = velocity * dir; // >= 0 because not moving away

        // If already at max velocity, go to cruise phase.
        if (Math.abs(velocity) >= vmax) {
            // Fall through to Phase 3 (cruise).
        } else {
            // ---- Phase 2a: TRAPEZOIDAL ----
            // Accelerate to vmax, cruise, brake to stop exactly at target.
            // Valid when target is beyond both acceleration and braking distance.
            const dToVmax = (vmax * vmax - vToward * vToward) / (2 * amax);
            const dFromVmax = vmax * vmax / (2 * amax);

            if (absDist > dToVmax + dFromVmax + tolerance) {
                const tToVmax = (vmax - vToward) / amax;
                const tBrake = vmax / amax;
                const tCruise = (absDist - dToVmax - dFromVmax) / vmax;
                const tTotal = tToVmax + tCruise + tBrake;

                if (tTotal <= remaining + tolerance) {
                    // Can accelerate, cruise, and brake to stop at target.
                    totalDistance += absDist;
                    return {
                        status: "ok",
                        newPos: target,
                        newVel: 0,
                        complete: true,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }
            }

            // ---- Phase 2b: TRIANGULAR PROFILE ----
            // Accelerate to peak velocity < vmax, then decelerate to zero.
            const vPeakSquared = (vToward * vToward + 2 * amax * absDist) / 2;
            const vPeak = Math.sqrt(Math.max(0, vPeakSquared));
            const tTotal = (2 * vPeak - vToward) / amax;

            if (vPeak <= vmax && tTotal <= remaining + tolerance) {
                // Complete triangular profile: arrive at target with zero velocity.
                totalDistance += absDist;
                return {
                    status: "ok",
                    newPos: target,
                    newVel: 0,
                    complete: true,
                    distance: totalDistance,
                    averageVelocity: totalDistance / dt,
                };
            }

            // ---- Phase 2c: REACH TARGET WITH NONZERO VELOCITY ----
            // Pass through the target, then continue loop to handle overshoot/braking.
            // Only valid if the arrival velocity does not exceed vmax.
            const discriminant = vToward * vToward + 2 * amax * absDist;
            if (discriminant >= 0) {
                const tToTarget = (-vToward + Math.sqrt(discriminant)) / amax;
                const finalVelToward = vToward + amax * tToTarget;
                if (tToTarget <= remaining + tolerance && finalVelToward <= vmax + tolerance) {
                    totalDistance += absDist;
                    position = target;
                    velocity = dir * finalVelToward;
                    remaining -= tToTarget;
                    continue;
                }
            }

            // ---- Phase 2d: JUST ACCELERATE ----
            // Cannot reach target: accelerate toward vmax for remaining time.
            const tToVmax = (vmax - vToward) / amax;
            const tAccel = Math.min(tToVmax, remaining);
            const accel = dir * amax;

            // Check for boundary crossing during acceleration
            const accelBoundary =
                velocity < 0 ? minPos : velocity > 0 ? maxPos : undefined;
            if (accelBoundary !== undefined && tAccel > 0) {
                const tContact = timeToBoundaryContact(
                    position,
                    velocity,
                    accel,
                    accelBoundary,
                );
                if (tContact !== null && tContact <= tAccel + tolerance) {
                    const contactDist =
                        velocity * tContact + 0.5 * accel * tContact * tContact;
                    totalDistance += Math.abs(contactDist);
                    return {
                        status: "ok",
                        newPos: accelBoundary,
                        newVel: 0,
                        complete: false,
                        distance: totalDistance,
                        averageVelocity: totalDistance / dt,
                    };
                }
            }

            const newVel = velocity + accel * tAccel;
            const dist = velocity * tAccel + 0.5 * accel * tAccel * tAccel;

            totalDistance += Math.abs(dist);
            position += dist;
            velocity = newVel;
            remaining -= tAccel;
            continue;
        }

        // ---- Phase 3: CRUISE at vmax ----
        // At max velocity, not in braking zone. Either cruise then brake to
        // stop exactly at the target, or cruise for the remaining time.
        const stopDistVmax = stoppingDistance(vmax, amax);

        if (absDist <= stopDistVmax + tolerance) {
            // Already in braking zone: next iteration will brake.
            continue;
        }

        // Distance we can cruise before braking to stop exactly at target.
        // Brake distance from vmax to zero = stopDistVmax.
        // Cruise distance = absDist - stopDistVmax.
        const dCruiseToStop = absDist - stopDistVmax;
        const tCruiseToStop = dCruiseToStop / vmax;
        const tBrake = vmax / amax;
        const tTotalToStop = tCruiseToStop + tBrake;

        if (tTotalToStop <= remaining + tolerance) {
            // Can cruise then brake to stop exactly at the target.
            totalDistance += dCruiseToStop + stopDistVmax;
            return {
                status: "ok",
                newPos: target,
                newVel: 0,
                complete: true,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }

        // Not enough time to stop at target: cruise for the remaining time.
        // Check for boundary crossing during cruise
        const cruiseBoundary =
            velocity < 0 ? minPos : velocity > 0 ? maxPos : undefined;
        if (cruiseBoundary !== undefined) {
            const tContact = timeToBoundaryContact(position, velocity, 0, cruiseBoundary);
            if (tContact !== null && tContact <= remaining + tolerance) {
                const contactDist = velocity * tContact;
                totalDistance += Math.abs(contactDist);
                return {
                    status: "ok",
                    newPos: cruiseBoundary,
                    newVel: 0,
                    complete: false,
                    distance: totalDistance,
                    averageVelocity: totalDistance / dt,
                };
            }
        }

        const dist = vmax * remaining * dir;
        position += dist;
        velocity = dir * vmax;
        totalDistance += Math.abs(dist);
        remaining = 0;
    }

    if (iterations >= MAX_EVENT_ITERATIONS) {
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

    // Timestep exhausted (remaining <= TIME_EPSILON): return current state.
    return {
        status: "ok",
        newPos: position,
        newVel: velocity,
        complete: false,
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
): Step1DResult {
    const result = step1DAxis(
        currentPos,
        currentVel,
        targetPos,
        dt,
        limits.maxVelocity,
        limits.maxAcceleration,
        POSITION_TOLERANCE,
        "linear",
        minPos,
        maxPos,
    );

    if (result.status === "integration-failure") {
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

    if (result.status === "integration-failure") {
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

    const trolleyResult = stepLinearAxis(
        input.current.pose.trolleyRadiusM,
        clampedTarget.trolleyRadiusM,
        input.current.trolleyVelocityMPerS,
        input.dt,
        input.limits.trolley,
        input.trolleyRangeM[0],
        input.trolleyRangeM[1],
    );
    if (trolleyResult.status === "integration-failure") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: trolleyResult.message,
        };
    }

    const hoistResult = stepLinearAxis(
        input.current.pose.hookHeightM,
        clampedTarget.hookHeightM,
        input.current.hoistVelocityMPerS,
        input.dt,
        input.limits.hoist,
        input.hookHeightRangeM[0],
        input.hookHeightRangeM[1],
    );
    if (hoistResult.status === "integration-failure") {
        return {
            status: "INVALID",
            issue: "integration-failure",
            message: hoistResult.message,
        };
    }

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

    // Validate hard travel boundaries: velocity must not point outward at min/max limits
    // A state at minPos must not have negative velocity; at maxPos must not have positive velocity.
    // Use POSITION_TOLERANCE for both position and velocity to allow for numerical noise.
    const boundaryTol = POSITION_TOLERANCE;
    if (Math.abs(newState.pose.trolleyRadiusM - input.trolleyRangeM[0]) <= boundaryTol) {
        if (newState.trolleyVelocityMPerS < -boundaryTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Trolley at minimum radius ${input.trolleyRangeM[0]} with outward velocity ${newState.trolleyVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.trolleyRadiusM - input.trolleyRangeM[1]) <= boundaryTol) {
        if (newState.trolleyVelocityMPerS > boundaryTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Trolley at maximum radius ${input.trolleyRangeM[1]} with outward velocity ${newState.trolleyVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.hookHeightM - input.hookHeightRangeM[0]) <= boundaryTol) {
        if (newState.hoistVelocityMPerS < -boundaryTol) {
            return {
                status: "INVALID",
                issue: "invalid-current-pose",
                message: `Hook at minimum height ${input.hookHeightRangeM[0]} with outward velocity ${newState.hoistVelocityMPerS}.`,
            };
        }
    }
    if (Math.abs(newState.pose.hookHeightM - input.hookHeightRangeM[1]) <= boundaryTol) {
        if (newState.hoistVelocityMPerS > boundaryTol) {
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
        trolleyComplete: trolleyResult.complete,
        hoistComplete: hoistResult.complete,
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
    const row = crane.loadChart.find((r) => r.jibM.value === jibM);
    if (!row) {
        return null;
    }
    return [row.minRadiusM.value, jibM] as const;
}

/**
 * Extracts hook height range from a crane catalogue entry.
 *
 * Returns [0, heightUnderHookM] in metres. If heightUnderHookM is notStated,
 * returns null. When jibM is provided and the catalogue has jib-specific
 * heightUnderHookByJibM data, the matching jib range is used; otherwise the
 * general heightUnderHookM is used as a fallback.
 */
export function getHookHeightRangeFromCatalogue(
    crane: CraneCatalogueEntry,
    jibM?: number,
): Readonly<[number, number]> | null {
    // 1. Try jib-specific lookup first
    if (jibM !== undefined && crane.heightUnderHookByJibM) {
        const range = crane.heightUnderHookByJibM.find(
            (r) => jibM >= r.minJibM && jibM <= r.maxJibM
        );
        if (range) {
            const h = range.heightUnderHookM;
            if ("kind" in h && h.kind === "notStated") {
                return null;
            }
            const heightValue = ("value" in h ? h.value : null);
            if (heightValue === null) {
                return null;
            }
            return [0, heightValue] as const;
        }
        // JibM provided but no matching range → unsupported configuration
        return null;
    }
    // 2. Fall back to general heightUnderHookM
    const h = crane.heightUnderHookM;
    if ("kind" in h && h.kind === "notStated") {
        return null;
    }
    // TypeScript doesn't narrow the union after the check, so we assert the value exists
    const heightValue = ("value" in h ? h.value : null);
    if (heightValue === null) {
        return null;
    }
    return [0, heightValue] as const;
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

    const hookHeightRange = getHookHeightRangeFromCatalogue(crane, jibM);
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