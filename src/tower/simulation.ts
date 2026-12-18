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
function validateState(state: CraneSimulationState, label: string): SimulationStepFailure | null {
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
    if (state.pose.trolleyRadiusM < 0 || state.pose.hookHeightM < 0) {
        return {
            status: "INVALID",
            issue: `invalid-${issuePrefix}-pose` as SimulationIssue,
            message: `${label} state has negative radius or height.`,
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
 * Steps a single linear axis (trolley or hoist) using event-based integration.
 * Handles acceleration, cruising, deceleration, and direction reversal within a timestep.
 *
 * @param currentPos - Current position
 * @param targetPos - Target position (already clamped to valid range)
 * @param currentVel - Current velocity (signed)
 * @param dt - Time step
 * @param limits - Axis limits (maxVelocity, maxAcceleration)
 * @param minPos - Minimum allowed position
 * @param maxPos - Maximum allowed position
 * @returns { newPos, newVel, complete, distance, averageVelocity }
 */
function stepLinearAxis(
    currentPos: number,
    targetPos: number,
    currentVel: number,
    dt: number,
    limits: AxisLimits,
    minPos: number,
    maxPos: number,
): { newPos: number; newVel: number; complete: boolean; distance: number; averageVelocity: number } {
    const distanceToTarget = targetPos - currentPos;
    const direction = distanceToTarget >= 0 ? 1 : -1;
    const absDistanceToTarget = Math.abs(distanceToTarget);

    // Distance needed to stop from current velocity
    const stopDist = stoppingDistance(currentVel, limits.maxAcceleration);

    // Determine if we need to decelerate now
    const mustDecelerate = absDistanceToTarget <= stopDist + POSITION_TOLERANCE;

    // If we're moving away from target, we must decelerate to stop and reverse
    const movingAway = currentVel * direction < 0;

    // If already at target (within tolerance), not moving away, and velocity is zero, stop
    if (absDistanceToTarget <= POSITION_TOLERANCE && !movingAway && Math.abs(currentVel) <= POSITION_TOLERANCE) {
        return {
            newPos: targetPos,
            newVel: 0,
            complete: true,
            distance: 0,
            averageVelocity: 0,
        };
    }

    if (mustDecelerate || movingAway) {
        // Deceleration phase: apply max deceleration toward zero velocity
        // Then if we've passed through zero, accelerate in target direction
        const decel = -limits.maxAcceleration * Math.sign(currentVel);
        const newVel = currentVel + decel * dt;

        // Check if velocity crosses zero (direction change)
        const crossedZero = currentVel * newVel <= 0;

        let newPos: number;
        let finalVel: number;

        if (crossedZero) {
            // We've stopped and are about to reverse or stay at zero
            // Distance traveled during decel to zero: v²/(2a)
            const distToZero = stoppingDistance(currentVel, limits.maxAcceleration);
            const remainingTime = dt - Math.abs(currentVel) / limits.maxAcceleration;

            // Determine the direction of the velocity (sign of velocity)
            const velDir = Math.sign(currentVel) || 0;

            // Check if target is at or beyond the zero-velocity point (posAfterBraking).
            // Only then can we brake to exactly zero velocity at the target.
            // If target is inside the stopping distance (closer than posAfterBraking),
            // we will overshoot while braking and must continue physically.
            const posAfterBraking = currentPos + velDir * distToZero;
            const targetAtOrBeyondBrakingPoint = velDir > 0
                ? (targetPos >= posAfterBraking)
                : (targetPos <= posAfterBraking);

            // If target is at or beyond the braking point, we can stop exactly at target with zero velocity.
            if (targetAtOrBeyondBrakingPoint) {
                finalVel = 0;
                newPos = targetPos;
            } else if (remainingTime > 0) {
                // Accelerate in target direction for remaining time
                // Re-evaluate direction to target from the new position
                const directionToTarget = targetPos >= posAfterBraking ? 1 : -1;
                const accelMagnitude = limits.maxAcceleration;

                // Time to reach max velocity from zero
                const timeToMaxVel = limits.maxVelocity / limits.maxAcceleration;

                if (remainingTime <= timeToMaxVel) {
                    // Won't reach max velocity before timestep ends
                    const accel = accelMagnitude * directionToTarget;
                    finalVel = accel * remainingTime;
                    // distAccel must be unsigned magnitude; directionToTarget applied once in position update
                    const distAccel = 0.5 * accelMagnitude * remainingTime * remainingTime;
                    newPos = posAfterBraking + directionToTarget * distAccel;
                } else {
                    // Will reach max velocity, then cruise
                    const distAccel = 0.5 * accelMagnitude * timeToMaxVel * timeToMaxVel;
                    const cruiseTime = remainingTime - timeToMaxVel;
                    const cruiseDist = limits.maxVelocity * cruiseTime;
                    finalVel = limits.maxVelocity * directionToTarget;
                    newPos = posAfterBraking + directionToTarget * (distAccel + cruiseDist);
                }
            } else {
                // Just stopped at zero velocity
                finalVel = 0;
                newPos = currentPos + velDir * distToZero;
            }
        } else {
            // Still decelerating toward zero, haven't crossed yet
            finalVel = newVel;
            newPos = currentPos + currentVel * dt + 0.5 * decel * dt * dt;
        }

            // Clamp to valid range
            newPos = clamp(newPos, minPos, maxPos);

            // Check if we've reached target
            const newAbsDist = Math.abs(targetPos - newPos);
            if (newAbsDist <= POSITION_TOLERANCE && Math.abs(finalVel) <= POSITION_TOLERANCE) {
                return {
                    newPos: targetPos,
                    newVel: 0,
                    complete: true,
                    distance: targetPos - currentPos,
                    averageVelocity: (targetPos - currentPos) / dt,
                };
            }

            // Check if we've overshot (shouldn't happen with proper decel, but safety)
            if ((newPos - targetPos) * direction > 0) {
                // Overshot target while decelerating - cannot instantly stop.
                // Return actual state without reporting completion.
                return {
                    newPos: clamp(newPos, minPos, maxPos),
                    newVel: finalVel,
                    complete: false,
                    distance: newPos - currentPos,
                    averageVelocity: (newPos - currentPos) / dt,
                };
            }

            return {
                newPos,
                newVel: finalVel,
                complete: false,
                distance: newPos - currentPos,
                averageVelocity: (newPos - currentPos) / dt,
            };
        }

    // We are in acceleration/cruise phase. Use event-based integration.
    // We need to handle potentially multiple phases within dt:
    // 1. Acceleration to max velocity (if not already at v_max)
    // 2. Cruise at max velocity
    // 3. Deceleration to target (if target reached within remaining time)

    // Use a single set of state variables for the entire function
    let pos = currentPos;
    let vel = currentVel;
    let remainingTime = dt;
    let totalDistance = 0;

    while (remainingTime > 1e-12) {
        const distanceToTarget = targetPos - pos;
        const dir = distanceToTarget >= 0 ? 1 : -1;
        const absDistToTarget = Math.abs(distanceToTarget);

        // Check if we've reached target (and not moving away) and velocity is zero
        // If at target but moving, we must decelerate first before reporting completion
        const movingAwayNow = vel * dir < 0;
        const atTarget = absDistToTarget <= POSITION_TOLERANCE;
        const canComplete = atTarget && !movingAwayNow && Math.abs(vel) <= POSITION_TOLERANCE;
        if (canComplete) {
            return {
                newPos: targetPos,
                newVel: 0,
                complete: true,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }

        // Distance needed to stop from current velocity
        const stopDist = stoppingDistance(vel, limits.maxAcceleration);
        const mustDecelerateNow = absDistToTarget <= stopDist + POSITION_TOLERANCE;

        if (mustDecelerateNow) {
            // Need to decelerate to stop at target
            const timeToStop = Math.abs(vel) / limits.maxAcceleration;

            if (timeToStop >= remainingTime) {
                // Won't reach zero velocity in remaining time, just decelerate
                // Deceleration always opposes velocity (reduces magnitude)
                const decel = -limits.maxAcceleration * Math.sign(vel);
                const newVel = vel + decel * remainingTime;
                const dist = vel * remainingTime + 0.5 * decel * remainingTime * remainingTime;
                const newPos = pos + dist;

                // Check for overshoot or reaching target
                const newAbsDist = Math.abs(targetPos - newPos);
                if (newAbsDist <= POSITION_TOLERANCE || (newPos - targetPos) * dir > 0) {
                    // We've reached or passed the target while decelerating.
                    // If we've reached target with zero velocity, we can complete.
                    if (newAbsDist <= POSITION_TOLERANCE && Math.abs(newVel) <= POSITION_TOLERANCE) {
                        return {
                            newPos: clamp(targetPos, minPos, maxPos),
                            newVel: 0,
                            complete: true,
                            distance: totalDistance + (targetPos - pos),
                            averageVelocity: (targetPos - pos) / dt,
                        };
                    }
                    // We've reached or passed the target while decelerating but cannot instantly stop.
                    // Return actual state without reporting completion.
                    // The next timestep will handle deceleration to zero and potential reversal.
                    return {
                        newPos: clamp(newPos, minPos, maxPos),
                        newVel,
                        complete: false,
                        distance: totalDistance + dist,
                        averageVelocity: (totalDistance + dist) / dt,
                    };
                }

                return {
                    newPos: clamp(newPos, minPos, maxPos),
                    newVel,
                    complete: false,
                    distance: totalDistance + dist,
                    averageVelocity: (totalDistance + dist) / dt,
                };
            } else {
                // Will stop before time runs out, then may need to accelerate toward target
                // Distance to stop from current velocity
                const distToStop = stoppingDistance(vel, limits.maxAcceleration);
                const distAfterStop = absDistToTarget - distToStop;

                // Only apply exact-stop shortcut when velocity is toward the target (or zero).
                // If moving away (vel * dir < 0), braking moves us further from target,
                // so distAfterStop calculation is invalid.
                // Target must be exactly at the stopping point (distAfterStop ≈ 0).
                // If distAfterStop < 0, target is inside stopping distance and we will overshoot.
                //
                // This block is distinct from the initial braking section (lines 319-330):
                // - Initial braking: entered when we START the timestep in deceleration zone.
                // - This block: entered when we ENTER deceleration zone DURING the loop
                //   after potentially accelerating/cruising.
                const velTowardTarget = vel * dir >= 0;
                if (velTowardTarget && Math.abs(distAfterStop) <= POSITION_TOLERANCE) {
                    // Target is exactly at the braking distance.
                    // We can brake to zero exactly at the target.
                    // Solve for time to reach target: d = v*t + 0.5*a*t^2, where a = -a_max*sign(v)
                    // d = absDistToTarget, v = vel, a = -maxAcceleration*sign(vel)
                    // 0.5*(-a_max*sign(vel))*t^2 + vel*t - absDistToTarget = 0
                    // Since vel*sign(vel) = |vel|, this is: -0.5*a_max*t^2 + |vel|*t - absDistToTarget = 0
                    // 0.5*a_max*t^2 - |vel|*t + absDistToTarget = 0
                    const vAbs = Math.abs(vel);
                    const a = limits.maxAcceleration;
                    const discriminant = vAbs * vAbs - 2 * a * absDistToTarget;
                    if (discriminant >= 0) {
                        const tToTarget = (vAbs - Math.sqrt(discriminant)) / a;
                        if (tToTarget <= remainingTime + POSITION_TOLERANCE) {
                            // Can reach target and stop within remaining time
                            return {
                                newPos: targetPos,
                                newVel: 0,
                                complete: true,
                                distance: totalDistance + dir * absDistToTarget,
                                averageVelocity: dir * absDistToTarget / dt,
                            };
                        }
                    }
                    // If discriminant < 0 or tToTarget > remainingTime, fall through to normal logic
                    // (will overshoot target, handled by overshoot checks below)
                }

                // Time to stop
                const timeToStop = Math.abs(vel) / limits.maxAcceleration;
                // Remaining time after stopping
                const remainingAfterStop = remainingTime - timeToStop;

                // Variables for acceleration phase
                let newPos: number;
                let finalVel: number;
                let distAccel: number;

                // Position after braking to zero
                const posAfterBraking = pos + dir * distToStop;
                // Re-evaluate direction to target from the new position
                const directionToTarget = targetPos >= posAfterBraking ? 1 : -1;

                // Now accelerate from zero toward target
                const timeToMaxVel = limits.maxVelocity / limits.maxAcceleration;

                if (remainingAfterStop <= timeToMaxVel) {
                    // Won't reach max velocity before timestep ends
                    const accel = limits.maxAcceleration * directionToTarget;
                    finalVel = accel * remainingAfterStop;
                    // distAccel must be unsigned magnitude; directionToTarget applied once in position update
                    distAccel = 0.5 * limits.maxAcceleration * remainingAfterStop * remainingAfterStop;
                    newPos = posAfterBraking + directionToTarget * distAccel;

                    return {
                        newPos: clamp(newPos, minPos, maxPos),
                        newVel: finalVel,
                        complete: false,
                        distance: totalDistance + dir * distToStop + directionToTarget * distAccel,
                        averageVelocity: (totalDistance + dir * distToStop + directionToTarget * distAccel) / dt,
                    };
                } else {
                    // Will reach max velocity, then cruise
                    distAccel = 0.5 * limits.maxAcceleration * timeToMaxVel * timeToMaxVel;
                    const cruiseTime = remainingAfterStop - timeToMaxVel;
                    const cruiseDist = limits.maxVelocity * cruiseTime;
                    const newPos = posAfterBraking + directionToTarget * (distAccel + cruiseDist);
                    finalVel = limits.maxVelocity * directionToTarget;

                    return {
                        newPos: clamp(newPos, minPos, maxPos),
                        newVel: finalVel,
                        complete: false,
                        distance: totalDistance + dir * distToStop + directionToTarget * (distAccel + cruiseDist),
                        averageVelocity: (totalDistance + dir * distToStop + directionToTarget * (distAccel + cruiseDist)) / dt,
                    };
                }
            }
        }
        // Not yet in deceleration zone - accelerate or cruise
        // Time to reach max velocity in target direction: (v_max - vel * dir) / a_max
        // Derivation: we want to reach vel = maxVelocity * dir
        // vel + a * dir * t = maxVelocity * dir
        // a * dir * t = maxVelocity * dir - vel
        // t = (maxVelocity * dir - vel) / (a * dir) = (maxVelocity - vel * dir) / a
        const timeToMaxVel = (limits.maxVelocity - vel * dir) / limits.maxAcceleration;

        if (timeToMaxVel >= remainingTime) {
            // Won't reach max velocity in remaining time - just accelerate
            const accel = limits.maxAcceleration * dir;
            const newVel = vel + accel * remainingTime;
            const dist = vel * remainingTime + 0.5 * accel * remainingTime * remainingTime;
            const newPos = pos + dist;

            // Check for overshoot or reaching target while accelerating
            const newAbsDist = Math.abs(targetPos - newPos);
            if (newAbsDist <= POSITION_TOLERANCE || (newPos - targetPos) * dir > 0) {
                // Reached or passed target while accelerating - cannot instantly stop.
                // Return actual state without reporting completion.
                return {
                    newPos: clamp(newPos, minPos, maxPos),
                    newVel,
                    complete: false,
                    distance: totalDistance + dist,
                    averageVelocity: (totalDistance + dist) / dt,
                };
            }

            return {
                newPos: clamp(newPos, minPos, maxPos),
                newVel,
                complete: false,
                distance: totalDistance + dist,
                averageVelocity: (totalDistance + dist) / dt,
            };
            } else {
                // Will reach max velocity, then cruise
                const accel = limits.maxAcceleration * dir;
                const distAccel = vel * timeToMaxVel + 0.5 * accel * timeToMaxVel * timeToMaxVel;
                const cruiseTime = remainingTime - timeToMaxVel;
                const cruiseDist = limits.maxVelocity * cruiseTime * dir;
                const newVel = limits.maxVelocity * dir;
                const dist = distAccel + cruiseDist;
                const newPos = pos + dist;

                // Check for overshoot or reaching target while cruising
                const newAbsDist = Math.abs(targetPos - newPos);
                if (newAbsDist <= POSITION_TOLERANCE || (newPos - targetPos) * dir > 0) {
                    // Reached or passed target while cruising.
                    // Only transition to braking if target is within stopping distance from
                    // the position after acceleration (posAfterAccel). Otherwise, we're not
                    // in the deceleration zone yet and should continue cruising.
                    const posAfterAccel = pos + distAccel;
                    const distToTargetFromAccel = Math.abs(targetPos - posAfterAccel);
                    const stopDistFromMaxVel = stoppingDistance(limits.maxVelocity, limits.maxAcceleration);
                    const targetWithinStoppingDist = distToTargetFromAccel <= stopDistFromMaxVel + POSITION_TOLERANCE;

                    let totalBrakeTime = 0;
                    if (targetWithinStoppingDist) {
                        // Target is within stopping distance from posAfterAccel.
                        // Need to transition to braking.
                        totalBrakeTime = remainingTime - timeToMaxVel;
                    } else {
                        // Target is beyond stopping distance - continue cruising past target
                        return {
                            newPos: clamp(newPos, minPos, maxPos),
                            newVel,
                            complete: false,
                            distance: totalDistance + dist,
                            averageVelocity: (totalDistance + dist) / dt,
                        };
                    }

                    if (totalBrakeTime > 0) {
                        // We cruise for some time then brake
                        // Cruise for (cruiseTime - totalBrakeTime) then brake for totalBrakeTime
                        const cruiseBeforeBrake = Math.max(0, cruiseTime - totalBrakeTime);
                        const cruiseDistBeforeBrake = limits.maxVelocity * cruiseBeforeBrake * dir;
                        // Distance during braking from max velocity
                        const brakeTime = totalBrakeTime;
                        const brakeDistActual = limits.maxVelocity * brakeTime - 0.5 * limits.maxAcceleration * brakeTime * brakeTime;
                        const finalPos = pos + dir * (distAccel + cruiseDistBeforeBrake + brakeDistActual);
                        const finalVel = limits.maxVelocity - limits.maxAcceleration * brakeTime;
                        const finalPosClamped = clamp(finalPos * dir, minPos * dir, maxPos * dir) * dir;

                        // Check if we reached target with zero velocity
                        const atTarget = Math.abs(finalPosClamped - targetPos) <= POSITION_TOLERANCE;
                        const velZero = Math.abs(finalVel) <= POSITION_TOLERANCE;
                        const complete = atTarget && velZero;

                        return {
                            newPos: complete ? targetPos : finalPosClamped,
                            newVel: complete ? 0 : finalVel * dir,
                            complete,
                            distance: totalDistance + dir * (distAccel + cruiseDistBeforeBrake + brakeDistActual),
                            averageVelocity: dir * (distAccel + cruiseDistBeforeBrake + brakeDistActual) / dt,
                        };
                    }

                    // Check if we happened to reach target with zero velocity
                    const atTarget = Math.abs(newPos - targetPos) <= POSITION_TOLERANCE;
                    const velZero = Math.abs(newVel) <= POSITION_TOLERANCE;
                    const complete = atTarget && velZero;

                    return {
                        newPos: complete ? targetPos : clamp(newPos, minPos, maxPos),
                        newVel: complete ? 0 : newVel,
                        complete,
                        distance: totalDistance + dist,
                        averageVelocity: (totalDistance + dist) / dt,
                    };
                }

                pos = clamp(newPos, minPos, maxPos);
                vel = newVel;
                remainingTime = 0;
                totalDistance += dist;
            }
        }
    // Loop should always return from within, but TypeScript requires explicit return
    return {
        newPos: pos,
        newVel: vel,
        complete: false,
        distance: totalDistance,
        averageVelocity: totalDistance / dt,
    };
}

/**
 * Steps the slew axis using event-based integration with trapezoidal velocity profile.
 * Handles angular normalization and shortest-path direction.
 */
function stepSlewAxis(
    currentRad: number,
    targetRad: number,
    currentVel: number,
    dt: number,
    limits: AxisLimits,
): { newRad: number; newVel: number; complete: boolean; distance: number; averageVelocity: number } {
    // Shortest angular distance from current to target
    const angularDistance = shortestAngularDistance(currentRad, targetRad);
    const absDistanceToTarget = Math.abs(angularDistance);
    const initialDir = angularDistance >= 0 ? 1 : -1;

    // If already at target (within tolerance), not moving away, and velocity is zero, stop
    const movingAwayInitially = currentVel * initialDir < 0;
    if (absDistanceToTarget <= POSITION_TOLERANCE && !movingAwayInitially && Math.abs(currentVel) <= POSITION_TOLERANCE) {
        return {
            newRad: targetRad,
            newVel: 0,
            complete: true,
            distance: 0,
            averageVelocity: 0,
        };
    }

    // Current state
    let pos = currentRad;
    let vel = currentVel;
    let remainingTime = dt;
    let totalDistance = 0;

    // Variables used in multiple branches - declare upfront
    let newRad: number;
    let newVel: number;
    let newAbsDistSlew: number;
    let dist: number;
    let distAccel: number;
    let cruiseTime: number;
    let cruiseDist: number;
    let distance: number;
    let dir = 0; // Will be updated each iteration

    while (remainingTime > 1e-12) {
        const angularDistance = shortestAngularDistance(pos, targetRad);
        dir = angularDistance >= 0 ? 1 : -1;
        const absDistToTarget = Math.abs(angularDistance);

        // Check if we've reached target (and not moving away) and velocity is zero (or can stop in remaining time)
        // If at target but moving, we must decelerate first before reporting completion
        const movingAwayNow = vel * dir < 0;
        const atTarget = absDistToTarget <= POSITION_TOLERANCE;
        const canComplete = atTarget && !movingAwayNow && Math.abs(vel) <= POSITION_TOLERANCE;
        if (canComplete) {
            return {
                newRad: targetRad,
                newVel: 0,
                complete: true,
                distance: totalDistance,
                averageVelocity: totalDistance / dt,
            };
        }

        // Distance needed to stop from current velocity
        const stopDist = stoppingDistance(vel, limits.maxAcceleration);
        const mustDecelerateNow = absDistToTarget <= stopDist + POSITION_TOLERANCE;

        if (mustDecelerateNow) {
            // Need to decelerate to stop at target
            const timeToStop = Math.abs(vel) / limits.maxAcceleration;

            if (timeToStop >= remainingTime) {
                // Won't reach zero velocity in remaining time, just decelerate
                // Deceleration always opposes velocity (reduces magnitude), regardless of target direction
                const decel = -limits.maxAcceleration * Math.sign(vel);
                const newVel = vel + decel * remainingTime;
                const dist = vel * remainingTime + 0.5 * decel * remainingTime * remainingTime;
                const newRad = normalizeAngle(pos + dist);

                // Check for overshoot or reaching target while decelerating
                const newAbsDist = Math.abs(shortestAngularDistance(newRad, targetRad));
                if (newAbsDist <= POSITION_TOLERANCE) {
                    // Reached target while decelerating but cannot instantly stop.
                    // Check if we're moving away from target
                    const movingAwayNow = newVel * dir < 0;
                    if (!movingAwayNow && Math.abs(newVel) <= POSITION_TOLERANCE) {
                        // At target and can stop - complete
                        return {
                            newRad: targetRad,
                            newVel: 0,
                            complete: true,
                            distance: totalDistance + angularDistance,
                            averageVelocity: angularDistance / dt,
                        };
                    }
                    // Cannot instantly stop - return actual state without reporting completion
                    return {
                        newRad,
                        newVel,
                        complete: false,
                        distance: totalDistance + dist,
                        averageVelocity: (totalDistance + dist) / dt,
                    };
                }

                return {
                    newRad,
                    newVel,
                    complete: false,
                    distance: totalDistance + dist,
                    averageVelocity: (totalDistance + dist) / dt,
                };
            } else {
                // Will stop before time runs out, then may need to accelerate toward target
                const distToStop = stoppingDistance(vel, limits.maxAcceleration);
                const distAfterStop = absDistToTarget - distToStop;

                // Only apply exact-stop shortcut when velocity is toward the target (or zero).
                // If moving away (vel * dir < 0), braking moves us further from target,
                // so distAfterStop calculation is invalid.
                const velTowardTarget = vel * dir >= 0;
                if (velTowardTarget && Math.abs(distAfterStop) <= POSITION_TOLERANCE) {
                    // Will stop exactly at target - can complete
                    return {
                        newRad: targetRad,
                        newVel: 0,
                        complete: true,
                        distance: totalDistance + angularDistance,
                        averageVelocity: angularDistance / dt,
                    };
                }

                // Time to stop
                const timeToStop = Math.abs(vel) / limits.maxAcceleration;
                // Remaining time after stopping
                const remainingAfterStop = remainingTime - timeToStop;

                // Determine direction of velocity (sign of velocity)
                const velDir = Math.sign(vel) || 0;
                // Position after braking to zero
                const posAfterBraking = normalizeAngle(pos + velDir * distToStop);
                // Direction toward target from the new position
                const targetDir = shortestAngularDistance(posAfterBraking, targetRad) >= 0 ? 1 : -1;

                // Now accelerate from zero toward target
                const timeToMaxVel = limits.maxVelocity / limits.maxAcceleration;

                if (remainingAfterStop <= timeToMaxVel) {
                // Won't reach max velocity before timestep ends
                const finalVel = limits.maxAcceleration * targetDir * remainingAfterStop;
                const distAccel = 0.5 * limits.maxAcceleration * remainingAfterStop * remainingAfterStop;
                // Deceleration was in direction opposite to velocity (velDir)
                // So distToStop is in direction velDir
                // Then acceleration is in targetDir
                newRad = normalizeAngle(posAfterBraking + targetDir * distAccel);

                return {
                    newRad,
                    newVel: finalVel,
                    complete: false,
                    distance: totalDistance + velDir * distToStop + targetDir * distAccel,
                    averageVelocity: (totalDistance + velDir * distToStop + targetDir * distAccel) / dt,
                };
            } else {
                // Will reach max velocity, then cruise
                const distAccel = 0.5 * limits.maxAcceleration * timeToMaxVel * timeToMaxVel;
                const cruiseTime = remainingAfterStop - timeToMaxVel;
                const cruiseDist = limits.maxVelocity * cruiseTime;
                const newRad = normalizeAngle(posAfterBraking + targetDir * (distAccel + cruiseDist));
                const finalVel = limits.maxVelocity * targetDir;

                return {
                    newRad,
                    newVel: finalVel,
                    complete: false,
                    distance: totalDistance + velDir * distToStop + targetDir * (distAccel + cruiseDist),
                    averageVelocity: (totalDistance + velDir * distToStop + targetDir * (distAccel + cruiseDist)) / dt,
                };
            }
        }
        }

        // Not yet in deceleration zone - accelerate or cruise
        // Time to reach max velocity in target direction: (v_max - vel * dir) / a_max
        const timeToMaxVel = (limits.maxVelocity - vel * dir) / limits.maxAcceleration;

        if (timeToMaxVel >= remainingTime) {
            // Won't reach max velocity in remaining time - just accelerate
            const accel = limits.maxAcceleration * dir;
            newVel = vel + accel * remainingTime;
            dist = vel * remainingTime + 0.5 * accel * remainingTime * remainingTime;
            newRad = normalizeAngle(pos + dist);

            // Check for overshoot or reaching target while accelerating
            newAbsDistSlew = Math.abs(shortestAngularDistance(newRad, targetRad));
            if (newAbsDistSlew <= POSITION_TOLERANCE) {
                // Reached target while accelerating - cannot instantly stop.
                // Return actual state without reporting completion.
                return {
                    newRad,
                    newVel,
                    complete: false,
                    distance: totalDistance + dist,
                    averageVelocity: (totalDistance + dist) / dt,
                };
            }

            return {
                newRad,
                newVel,
                complete: false,
                distance: totalDistance + dist,
                averageVelocity: (totalDistance + dist) / dt,
            };
        } else {
            // Will reach max velocity, then cruise
            const accel = limits.maxAcceleration * dir;
            distAccel = vel * timeToMaxVel + 0.5 * accel * timeToMaxVel * timeToMaxVel;
            cruiseTime = remainingTime - timeToMaxVel;
            cruiseDist = limits.maxVelocity * cruiseTime * dir;
            newVel = limits.maxVelocity * dir;
            distance = distAccel + cruiseDist;
            newRad = normalizeAngle(pos + distance);

            // Check for overshoot or reaching target while cruising
            newAbsDistSlew = Math.abs(shortestAngularDistance(newRad, targetRad));
            if (newAbsDistSlew <= POSITION_TOLERANCE) {
                // Reached target while cruising - cannot instantly stop.
                // Return actual state without reporting completion.
                return {
                    newRad,
                    newVel,
                    complete: false,
                    distance: totalDistance + distance,
                    averageVelocity: (totalDistance + distance) / dt,
                };
            }

            pos = newRad;
            vel = newVel;
            remainingTime = 0;
            totalDistance += distance;
        }
    }

    // Should not reach here, but TypeScript requires explicit return
    return {
        newRad: pos,
        newVel: vel,
        complete: false,
        distance: totalDistance,
        averageVelocity: totalDistance / dt,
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

    const currentError = validateState(input.current, "Current");
    if (currentError) return currentError;

    const targetError = validatePose(input.target, "Target");
    if (targetError) return targetError;

    const limitsError = validateLimits(input.limits);
    if (limitsError) return limitsError;

    const rangesError = validateRanges(input.trolleyRangeM, input.hookHeightRangeM);
    if (rangesError) return rangesError;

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

    // Step each axis
    const slewResult = stepSlewAxis(
        input.current.pose.slewRad,
        clampedTarget.slewRad,
        input.current.slewVelocityRadPerS,
        input.dt,
        input.limits.slew,
    );

    const trolleyResult = stepLinearAxis(
        input.current.pose.trolleyRadiusM,
        clampedTarget.trolleyRadiusM,
        input.current.trolleyVelocityMPerS,
        input.dt,
        input.limits.trolley,
        input.trolleyRangeM[0],
        input.trolleyRangeM[1],
    );

    const hoistResult = stepLinearAxis(
        input.current.pose.hookHeightM,
        clampedTarget.hookHeightM,
        input.current.hoistVelocityMPerS,
        input.dt,
        input.limits.hoist,
        input.hookHeightRangeM[0],
        input.hookHeightRangeM[1],
    );

    const newPose: CranePose = {
        slewRad: slewResult.newRad,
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
 * returns null.
 */
export function getHookHeightRangeFromCatalogue(
    crane: CraneCatalogueEntry,
): Readonly<[number, number]> | null {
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

    const hookHeightRange = getHookHeightRangeFromCatalogue(crane);
    if (!hookHeightRange) {
        return {
            status: "INVALID",
            issue: "missing-catalogue-data",
            message: `Height under hook not stated for crane "${crane.id}".`,
        };
    }

    // Validate initial velocities against configured limits
    const effectiveLimits = limits ?? createMotionLimitsFromCatalogue(crane);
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