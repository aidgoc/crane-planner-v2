/**
 * Shared types for T5 tower crane motion simulation.
 *
 * These types define the pose state, motion limits, and calculation interfaces
 * for slew/trolley/hoist kinematics. Velocity and acceleration limits are
 * INDICATIVE project assumptions because the manufacturer catalogues do not
 * publish kinematic limits for the MCT 88, MCT 85 F5 or JASO models.
 */

/**
 * A tower crane simulation pose in application world coordinates.
 *
 * This is the externally consumed pose interface used by downstream modules
 * (B1 viewport, T6-T9 clearance/oversail). It contains only position and
 * timestamp, not internal simulation velocity state.
 *
 * - slewRad: rotation about the vertical axis, 0 = North, positive = clockwise (East)
 *   Normalized to [0, 2π).
 * - trolleyRadiusM: horizontal distance from slew centre to hook, in metres.
 * - hookHeightM: vertical distance from ground to hook, in metres.
 * - timestampS: simulation time in seconds.
 */
export interface CranePose {
    readonly slewRad: number;
    readonly trolleyRadiusM: number;
    readonly hookHeightM: number;
    readonly timestampS: number;
}

/**
 * Internal simulation state for the tower crane motion.
 *
 * This extends CranePose with the current velocity of each axis.
 * Velocity is preserved between simulation steps to enable continuous
 * acceleration, cruising, and deceleration.
 *
 * This is internal to the T5 module. Downstream consumers should use
 * CranePose (extracted via `state.pose` or `getPose(state)`).
 */
export interface CraneSimulationState {
    readonly pose: CranePose;
    readonly slewVelocityRadPerS: number;
    readonly trolleyVelocityMPerS: number;
    readonly hoistVelocityMPerS: number;
}

/**
 * Motion limits for a single axis (slew, trolley, or hoist).
 *
 * All limits are INDICATIVE project assumptions. The provenance.basis field
 * must explain the source of the assumption (e.g., "typical tower crane value").
 */
export interface AxisLimits {
    readonly maxVelocity: number;
    readonly maxAcceleration: number;
    readonly provenance: IndicativeProvenance;
}

/**
 * Complete motion limits for a tower crane configuration.
 */
export interface CraneMotionLimits {
    readonly slew: AxisLimits;
    readonly trolley: AxisLimits;
    readonly hoist: AxisLimits;
}

/**
 * Provenance for an INDICATIVE assumption value.
 */
export interface IndicativeProvenance {
    readonly kind: "indicative";
    readonly basis: string;
}

/**
 * Input to a single simulation step.
 */
export interface SimulationStepInput {
    /** Current crane simulation state (pose + velocity). */
    readonly current: CraneSimulationState;
    /** Target pose to move toward. */
    readonly target: CranePose;
    /** Time step in seconds. Must be positive and finite. */
    readonly dt: number;
    /** Crane-specific motion limits. */
    readonly limits: CraneMotionLimits;
    /** Trolley travel range [minRadiusM, maxRadiusM] in metres. */
    readonly trolleyRangeM: Readonly<[number, number]>;
    /** Hook height range [minHeightM, maxHeightM] in metres. */
    readonly hookHeightRangeM: Readonly<[number, number]>;
}

/**
 * Result of a single simulation step.
 */
export interface SimulationStepResult {
    /** Updated simulation state after applying the time step. */
    readonly state: CraneSimulationState;
    /** Whether the slew axis has reached its target (within tolerance). */
    readonly slewComplete: boolean;
    /** Whether the trolley axis has reached its target (within tolerance). */
    readonly trolleyComplete: boolean;
    /** Whether the hoist axis has reached its target (within tolerance). */
    readonly hoistComplete: boolean;
}

/**
 * Status of a simulation operation.
 */
export type SimulationStatus =
    | "OK"
    | "INVALID"
    | "UNSUPPORTED"
    | "BOUNDARY_IMPACT";

/**
 * Issue codes for simulation failures.
 */
export type SimulationIssue =
    | "invalid-dt"
    | "invalid-current-pose"
    | "invalid-target-pose"
    | "invalid-limits"
    | "invalid-ranges"
    | "unsupported-crane-type"
    | "missing-catalogue-data"
    | "integration-failure"
    | "infeasible-stop";

/**
 * Successful simulation step result with metadata.
 */
export interface SimulationStepSuccess extends SimulationStepResult {
    readonly status: "OK";
}

/**
 * Input-validation or unsupported-crane failure. No simulation step was applied.
 */
export interface SimulationStepFailure {
    readonly status: Exclude<SimulationStatus, "OK" | "BOUNDARY_IMPACT">;
    readonly issue: SimulationIssue;
    readonly message: string;
}

/**
 * Boundary-impact failure: finite-amax braking cannot stop before a trolley or
 * hoist travel limit. `state` is a safety projection of the input: only the
 * affected axis is moved to the boundary and zeroed; other axes and timestamp
 * remain unchanged because the failed timestep is not committed.
 */
export interface SimulationBoundaryImpactFailure extends SimulationStepResult {
    readonly status: "BOUNDARY_IMPACT";
    readonly issue: "infeasible-stop";
    readonly axis: "trolley" | "hoist";
    readonly boundaryPositionM: number;
    /** Distance needed to stop using the configured max acceleration (metres). */
    readonly requiredStoppingDistanceM: number;
    /** Distance from the input axis position to the travel limit (metres). */
    readonly availableStoppingDistanceM: number;
    readonly message: string;
}

/**
 * Union of successful steps and distinct failure outcomes.
 */
export type SimulationStepOutcome =
    | SimulationStepSuccess
    | SimulationStepFailure
    | SimulationBoundaryImpactFailure;

/**
 * Default INDICATIVE motion limits for Potain MCT 88 / MCT 85 F5 class cranes.
 *
 * These are NOT manufacturer-published values. They are project assumptions
 * based on typical tower crane kinematics for this class of crane.
 * Source: INDICATIVE — typical values for 5 t class hammerhead tower cranes.
 */
const DEFAULT_SLEW_LIMITS: AxisLimits = {
    maxVelocity: 0.0733, // 0.7 rpm = 0.7 * 2π / 60 ≈ 0.0733 rad/s
    maxAcceleration: 0.05, // INDICATIVE
    provenance: {
        kind: "indicative",
        basis: "Typical slew speed for 5 t class hammerhead tower crane: 0.6–0.8 rpm. Acceleration assumption for smooth start/stop.",
    },
};

const DEFAULT_TROLLEY_LIMITS: AxisLimits = {
    maxVelocity: 0.5, // 30 m/min = 0.5 m/s
    maxAcceleration: 0.3, // INDICATIVE
    provenance: {
        kind: "indicative",
        basis: "Typical trolley speed for 5 t class hammerhead tower crane: 20–40 m/min. Acceleration assumption for smooth start/stop.",
    },
};

const DEFAULT_HOIST_LIMITS: AxisLimits = {
    maxVelocity: 0.667, // 40 m/min ≈ 0.667 m/s
    maxAcceleration: 0.4, // INDICATIVE
    provenance: {
        kind: "indicative",
        basis: "Typical hoist speed for 5 t class hammerhead tower crane (light load): 30–60 m/min. Acceleration assumption for smooth start/stop.",
    },
};

export const DEFAULT_MOTION_LIMITS: CraneMotionLimits = Object.freeze({
    slew: DEFAULT_SLEW_LIMITS,
    trolley: DEFAULT_TROLLEY_LIMITS,
    hoist: DEFAULT_HOIST_LIMITS,
});

/**
 * Creates a default crane pose at the slew centre, minimum radius, ground level.
 */
export function createDefaultPose(timestampS = 0): CranePose {
    return {
        slewRad: 0,
        trolleyRadiusM: 0,
        hookHeightM: 0,
        timestampS,
    };
}

/**
 * Creates a default crane simulation state at rest.
 */
export function createDefaultState(timestampS = 0): CraneSimulationState {
    return {
        pose: createDefaultPose(timestampS),
        slewVelocityRadPerS: 0,
        trolleyVelocityMPerS: 0,
        hoistVelocityMPerS: 0,
    };
}

/**
 * Extracts the CranePose from a CraneSimulationState.
 */
export function getPose(_state: CraneSimulationState): CranePose {
    return _state.pose;
}

/**
 * Creates a new CraneSimulationState with updated pose and velocities.
 */
export function withState(
    _state: CraneSimulationState,
    pose: CranePose,
    slewVelocityRadPerS: number,
    trolleyVelocityMPerS: number,
    hoistVelocityMPerS: number,
): CraneSimulationState {
    return {
        pose,
        slewVelocityRadPerS,
        trolleyVelocityMPerS,
        hoistVelocityMPerS,
    };
}

/**
 * Normalizes an angle to [0, 2π).
 */
export function normalizeAngle(rad: number): number {
    const twoPi = 2 * Math.PI;
    let result = rad % twoPi;
    if (result < 0) {
        result += twoPi;
    }
    return result;
}

/**
 * Computes the shortest signed angular distance from `from` to `to`.
 * Result is in (-π, π]. Positive = clockwise (toward East).
 */
export function shortestAngularDistance(fromRad: number, toRad: number): number {
    const diff = normalizeAngle(toRad - fromRad);
    if (diff > Math.PI) {
        return diff - 2 * Math.PI;
    }
    return diff;
}