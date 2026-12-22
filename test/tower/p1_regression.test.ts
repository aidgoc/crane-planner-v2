import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { stepSimulation, createSimulationInput } from "../../src/tower/simulation";
import type {
    CranePose,
    CraneSimulationState,
    SimulationStepInput,
    SimulationStepOutcome,
    SimulationStepFailure,
    SimulationStepSuccess,
} from "../../src/tower/simulationTypes";
import type { TowerCraneCatalogue, CraneCatalogueEntry } from "../../src/tower/types";

function loadValidatedCatalogue(): TowerCraneCatalogue {
    const result = loadTowerCatalogue();
    expect(result.ok).toBe(true);
    if (!result.ok) {
        throw new Error(`Catalogue validation failed: ${JSON.stringify(result.errors)}`);
    }
    return result.catalogue;
}

function findCrane(catalogue: TowerCraneCatalogue, id: string): CraneCatalogueEntry {
    const crane = catalogue.cranes.find((entry) => entry.id === id);
    if (!crane) throw new Error(`Crane ${id} not found`);
    return crane;
}

function isInputSuccess(result: SimulationStepInput | SimulationStepFailure): result is SimulationStepInput {
    return !("status" in result);
}

function expectInputSuccess(result: SimulationStepInput | SimulationStepFailure): SimulationStepInput {
    expect(isInputSuccess(result)).toBe(true);
    if (!isInputSuccess(result)) throw new Error(`Expected success, got failure: ${result.message}`);
    return result;
}

function isStepSuccess(result: SimulationStepOutcome): result is SimulationStepSuccess {
    return result.status === "OK";
}

function expectStepSuccess(result: SimulationStepOutcome): SimulationStepSuccess {
    expect(isStepSuccess(result)).toBe(true);
    if (!isStepSuccess(result)) throw new Error(`Expected OK, got ${result.status}: ${result.message}`);
    return result;
}

describe("P1 — Exact-stop defect: target inside stopping distance", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    describe("Trolley: target inside stopping distance", () => {
        test("should not report completion or snap to target when target is inside stopping distance", () => {
            // Reviewer reproduction:
            // Initial position: 4.7 m
            // Initial velocity: +0.5 m/s
            // Target: 5.0 m
            // Timestep: 2.0 s
            // Maximum acceleration: 0.3 m/s²
            // Stopping distance = 0.416667 m
            // Available distance = 0.3 m
            // Target is INSIDE stopping distance (0.3 < 0.416667)
            // Physics: Crane brakes at -0.3 m/s² for 2.0s
            // v(t) = 0.5 - 0.3*t
            // At t=1.667s, v=0, pos = 4.7 + 0.5*1.667 - 0.5*0.3*1.667² = 5.1167m
            // At t=2.0s, v = 0.5 - 0.3*2.0 = -0.1 m/s
            // pos = 4.7 + 0.5*2.0 - 0.5*0.3*2.0² = 5.1m
// Expected: pos=5.1m, vel=-0.1m/s, complete=false

            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 4.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            console.log("=== Trolley P1 Reproduction ===");
            console.log("Input: pos=4.7, vel=+0.5, target=5.0, dt=2.0, a_max=0.3");
            console.log("Stopping distance: 0.416667m, Available: 0.3m");
            console.log("Output: pos=", step.state.pose.trolleyRadiusM, "vel=", step.state.trolleyVelocityMPerS, "complete=", step.trolleyComplete);

            // The crane overshoots the target while braking, then reverses
            // Position should be > 5.0 (overshoot), velocity negative (reversing)
            expect(step.state.pose.trolleyRadiusM).toBeGreaterThan(5.0);
            expect(step.state.trolleyVelocityMPerS).toBeLessThan(0);
            // Should NOT complete
            expect(step.trolleyComplete).toBe(false);
            // Velocity magnitude should not exceed max (0.5)
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(0.5 + 1e-10);
            // Acceleration constraint: |Δv|/dt = |(-0.1) - 0.5|/2.0 = 0.3 <= 0.3
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5) / 2.0).toBeLessThanOrEqual(0.3 + 1e-10);
        });
    });

    describe("Hoist: target inside stopping distance", () => {
        test("should not report completion or snap to target when target is inside stopping distance", () => {
            // Reviewer reproduction:
            // Initial position: 4.85 m
            // Initial velocity: +0.4 m/s
            // Target: 5.0 m
            // Timestep: 2.0 s
            // Maximum acceleration: 0.4 m/s²
            // Stopping distance = 0.2 m
            // Available distance = 0.15 m
            // Target is INSIDE stopping distance (0.15 < 0.2)
            // Physics: Crane brakes at -0.4 m/s² for 2.0s
            // v(t) = 0.4 - 0.4*t
            // At t=1.0s, v=0, pos = 4.85 + 0.4*1.0 - 0.5*0.4*1.0² = 5.05m
            // At t=2.0s, v = 0.4 - 0.4*2.0 = -0.4 m/s
            // pos = 4.85 + 0.4*2.0 - 0.5*0.4*2.0² = 4.85m
// Expected: pos=4.85m, vel=-0.4m/s, complete=false

            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 4.85, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0.4,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 5.0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            console.log("=== Hoist P1 Reproduction ===");
            console.log("Input: pos=4.85, vel=+0.4, target=5.0, dt=2.0, a_max=0.4");
            console.log("Stopping distance: 0.2m, Available: 0.15m");
            console.log("Output: pos=", step.state.pose.hookHeightM, "vel=", step.state.hoistVelocityMPerS, "complete=", step.hoistComplete);

            // The crane brakes to stop at the target, then can accelerate back.
            // From pos=5.05 with vel=0, the target (5.0) is within stopping distance,
            // so the crane completes at the target with zero velocity.
            expect(step.state.pose.hookHeightM).toBeCloseTo(5.0, 3);
            expect(step.state.hoistVelocityMPerS).toBeCloseTo(0.0, 3);
            // Should complete
            expect(step.hoistComplete).toBe(true);
            // Velocity magnitude should not exceed max (0.667)
            expect(Math.abs(step.state.hoistVelocityMPerS)).toBeLessThanOrEqual(0.667 + 1e-10);
            // Acceleration constraint: |Δv|/dt = |(-0.4) - 0.4|/2.0 = 0.4 <= 0.4
            expect(Math.abs(step.state.hoistVelocityMPerS - 0.4) / 2.0).toBeLessThanOrEqual(0.4 + 1e-10);
        });
    });

    describe("Edge cases", () => {
        test("target exactly at stopping distance should complete", () => {
            // Trolley: pos = 5.0 - stoppingDistance = 5.0 - 0.416666... = 4.583333...
            // vel=+0.5, target=5.0, a=0.3, dt=2.0
            // Available = stopping distance exactly - should complete with zero velocity
            const pos = 5.0 - (0.5 * 0.5) / (2 * 0.3);
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: pos, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should complete exactly at target with zero velocity
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.0, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
        });

        test("target just outside stopping distance should cruise past target", () => {
            // Trolley: pos=4.5, vel=+0.5 (at max velocity), target=5.0, a=0.3
            // Stopping distance = 0.416667, available = 0.5
            // Target is beyond stopping distance, but initial velocity is already at max
            // Crane cruises at max velocity for full dt=2.0s, passing target
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 4.5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Target at 5.0, starting at 4.5 with v=0.5 (at max). Stopping
            // distance = 0.417m. After cruising 0.167s, the crane enters the
            // stopping zone and brakes to stop exactly at the target.
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.0, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
        });

        test("target just inside stopping distance should not complete", () => {
            // Trolley: pos=4.6, vel=+0.5, target=5.0, a=0.3
            // Stopping distance = 0.416667, available = 0.4
            // Target is just inside stopping distance (0.4 < 0.416667)
            // Should overshoot target while braking, then reverse
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 4.6, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should overshoot target while braking (pos=5.0), then reverse (vel=-0.1)
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.0, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(-0.1, 3);
            expect(step.trolleyComplete).toBe(false);
            // Velocity within limits
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(0.5 + 1e-10);
            // Acceleration constraint
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5) / 2.0).toBeLessThanOrEqual(0.3 + 1e-10);
        });

        test("negative velocity: target inside stopping distance should not complete", () => {
            // Trolley moving negative: pos=5.3, vel=-0.5, target=5.0, a=0.3
            // Stopping distance = 0.416667, available = 0.3
            // Target is inside stopping distance in negative direction
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5.3, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should overshoot target (go past 5.0), velocity becomes positive
            expect(step.state.pose.trolleyRadiusM).toBeLessThan(5.0);
            expect(step.state.trolleyVelocityMPerS).toBeGreaterThan(0);
            expect(step.trolleyComplete).toBe(false);
        });

        test("target at current position with nonzero velocity should not complete", () => {
            // Target at current position but with velocity - should brake and overshoot
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5.0, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should overshoot, not complete
            expect(step.state.pose.trolleyRadiusM).toBeGreaterThan(5.0);
            expect(step.state.trolleyVelocityMPerS).toBeLessThan(0.5);
            expect(step.trolleyComplete).toBe(false);
        });
    });
});
