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

describe("T5 — New issues reproduction", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    describe("Issue A: Trolley velocity exceeding max during long reversal", () => {
        test("trolley velocity should not exceed maxVelocity during long reversal", () => {
            // Start at 10m, moving outward at +0.5 m/s (max velocity), target at 5m (inward)
            // dt = 5.0s - long enough to brake, reverse, accelerate to max, and cruise
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // Moving outward at max velocity
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 5.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            console.log("=== Trolley long reversal ===");
            console.log("Input: pos=10, vel=+0.5 (max), target=5, dt=5.0, maxVel=0.5, maxAccel=0.3");
            console.log("Output: pos=", step.state.pose.trolleyRadiusM, "vel=", step.state.trolleyVelocityMPerS, "complete=", step.trolleyComplete);

            const maxVel = 0.5;
            const maxAccel = 0.3;
            const dt = 5.0;

            // Physics check:
            // Time to stop: 0.5/0.3 = 1.667s
            // Braking distance: 0.5²/(2*0.3) = 0.4167m
            // Pos after braking: 10 + 0.4167 = 10.4167m
            // Remaining time: 5.0 - 1.667 = 3.333s
            // Time to reach max velocity from zero: 0.5/0.3 = 1.667s
            // So we reach max velocity and then cruise for 3.333 - 1.667 = 1.666s
            // Distance during accel: 0.5*0.3*1.667² = 0.4167m
            // Distance during cruise: 0.5 * 1.666 = 0.833m
            // Total distance from 10.4167: -0.4167 - 0.833 = -1.25m (moving inward)
            // Final pos: 10.4167 - 1.25 = 9.1667m
            // Final vel: -0.5 m/s (max velocity inward)

            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(maxVel + 1e-10);
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5) / dt).toBeLessThanOrEqual(maxAccel + 1e-10);
            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(9.1667, 1);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(-0.5, 1);
        });
    });

    describe("Issue B: Hoist velocity exceeding max during long reversal", () => {
        test("hoist velocity should not exceed maxVelocity during long reversal", () => {
            // Same scenario through hoist axis
            // Start at 10m, moving up at +0.667 m/s (max velocity), target at 5m (down)
            // dt = 5.0s
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 10, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0.667, // Moving up at max velocity
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 5, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 5.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            console.log("=== Hoist long reversal ===");
            console.log("Input: pos=10, vel=+0.667 (max), target=5, dt=5.0, maxVel=0.667, maxAccel=0.4");
            console.log("Output: pos=", step.state.pose.hookHeightM, "vel=", step.state.hoistVelocityMPerS, "complete=", step.hoistComplete);

            const maxVel = 0.667;
            const maxAccel = 0.4;
            const dt = 5.0;

            // Physics check:
            // Time to stop: 0.667/0.4 = 1.6675s
            // Braking distance: 0.667²/(2*0.4) = 0.556m
            // Pos after braking: 10 + 0.556 = 10.556m
            // Remaining time: 5.0 - 1.6675 = 3.3325s
            // Time to reach max velocity from zero: 0.667/0.4 = 1.6675s
            // So we reach max velocity and then cruise for 3.3325 - 1.6675 = 1.665s
            // Distance during accel: 0.5*0.4*1.6675² = 0.556m
            // Distance during cruise: 0.667 * 1.665 = 1.111m
            // Total distance from 10.556: -0.556 - 1.111 = -1.667m (moving down)
            // Final pos: 10.556 - 1.667 = 8.889m
            // Final vel: -0.667 m/s (max velocity down)

            expect(Math.abs(step.state.hoistVelocityMPerS)).toBeLessThanOrEqual(maxVel + 1e-10);
            expect(Math.abs(step.state.hoistVelocityMPerS - 0.667) / dt).toBeLessThanOrEqual(maxAccel + 1e-10);
            expect(step.hoistComplete).toBe(false);
            expect(step.state.pose.hookHeightM).toBeCloseTo(8.889, 1);
            expect(step.state.hoistVelocityMPerS).toBeCloseTo(-0.667, 1);
        });
    });

    describe("Issue C: Slew negative-direction deceleration sign error", () => {
        test("slew deceleration should reduce velocity magnitude when moving toward target in negative direction", () => {
            // Start at 0.02 rad, target at 0 rad, moving CCW (-0.05 rad/s) toward target
            // dt = 2.0s - we're in mustDecelerate zone (dist=0.02, stopDist=0.025)
            const current: CraneSimulationState = {
                pose: { slewRad: 0.02, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.05, // Moving CCW toward target at 0
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            console.log("=== Slew negative-direction deceleration ===");
            console.log("Input: pos=0.02, vel=-0.05, target=0, dt=2.0, maxVel=0.0733, maxAccel=0.05");
            console.log("Output: pos=", step.state.pose.slewRad, "vel=", step.state.slewVelocityRadPerS, "complete=", step.slewComplete);

            const maxVel = 0.0733;
            const maxAccel = 0.05;
            const dt = 2.0;

            // Physics check:
            // Distance to target: 0.02 rad
            // Stopping distance: 0.05²/(2*0.05) = 0.025 rad
            // Since 0.02 <= 0.025, we're in mustDecelerateNow
            // timeToStop = 0.05/0.05 = 1.0s < 2.0s, so we stop with remaining time
            // The bug was at line 674: decel = -maxAccel * sign(vel) * dir
            // vel = -0.05, dir = -1 (target < pos)
            // sign(vel) = -1
            // decel = -0.05 * (-1) * (-1) = -0.05 (WRONG - accelerates in negative direction!)
            // newVel = -0.05 + (-0.05) * 2.0 = -0.15 (EXCEEDS MAX VELOCITY!)
            //
            // Correct: decel should be -maxAccel * sign(vel) = -0.05 * (-1) = +0.05
            // This reduces velocity magnitude: newVel = -0.05 + 0.05 * 2.0 = +0.05 (reaches zero at 1s, then positive)
            // But wait, we're braking to stop AT target, so we should stop at target...
            // Actually the correct behavior: brake for 1s to reach zero velocity at pos = 0.02 + (-0.05)*1 + 0.5*0.05*1² = 0.02 - 0.05 + 0.025 = -0.005
            // Then accelerate toward target (which is now at positive direction from -0.005) for remaining 1s
            // Target dir = +1, accel = +0.05 for 1s: vel = +0.05, dist = 0.5*0.05*1² = 0.025
            // Final pos = -0.005 + 0.025 = 0.02 (back at start... wait that doesn't make sense)
            // Let me recalculate: after braking, pos = -0.005, target = 0, shortestAngularDistance = 0.005, dir = +1
            // Accelerate toward target for 1s: vel = +0.05, dist = 0.025
            // Final pos = -0.005 + 0.025 = 0.02, final vel = +0.05

            // Velocity should not exceed max
            expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(maxVel + 1e-10);
            // Acceleration constraint
            expect(Math.abs(step.state.slewVelocityRadPerS - (-0.05)) / dt).toBeLessThanOrEqual(maxAccel + 1e-10);
            // Velocity magnitude should DECREASE during braking (not increase)
            expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(0.05 + 1e-10);
            // The crane brakes, stops, then accelerates back to the target,
            // completing within the timestep.
            expect(step.slewComplete).toBe(true);
    });
});

describe("Issue D: Hard travel boundary velocity defect", () => {
    describe("Reviewer reproduction: Trolley at minimum radius with outward velocity", () => {
        test("should reject or produce valid state with no outward velocity at min boundary", () => {
            // Reviewer reproduction:
            // Initial trolley radius: 2.7 m (minimum)
            // Initial trolley velocity: -0.5 m/s (outward, negative)
            // Target radius: 5 m (inward)
            // Timestep: 0.5 s
            // Expected: Should NOT return OK with position=2.7 and velocity=-0.35 (outward)
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Boundary Issue: Trolley at min with outward velocity ===");
            console.log("Input: pos=2.7 (min), vel=-0.5 (outward), target=5, dt=0.5");
            console.log("Output status:", result.status);

            if (result.status === "OK") {
                const step = result as { status: "OK"; state: any; trolleyComplete: boolean };
                console.log("  position:", step.state.pose.trolleyRadiusM);
                console.log("  velocity:", step.state.trolleyVelocityMPerS);
                console.log("  complete:", step.trolleyComplete);

                // The result should either be INVALID (rejecting the impossible state)
                // OR if OK, velocity must be >= 0 at minPos
                expect(step.state.pose.trolleyRadiusM).toBeCloseTo(2.7, 6);
                expect(step.state.trolleyVelocityMPerS).toBeGreaterThanOrEqual(-1e-10); // No outward velocity
                // Acceleration constraint: |Δv|/dt = |(-0.35) - (-0.5)|/0.5 = 0.3 <= 0.3
                expect(Math.abs(step.state.trolleyVelocityMPerS - (-0.5)) / 0.5).toBeLessThanOrEqual(0.3 + 1e-10);
            } else {
                console.log("  error:", result.message);
                // If rejected, should be INVALID
                expect(result.status).toBe("INVALID");
            }
        });
    });

    describe("Trolley at maximum radius with outward velocity", () => {
        test("should reject state with positive velocity at max boundary", () => {
            // Trolley at max radius (30m), moving outward (+0.5 m/s), target further out
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 35, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Boundary Issue: Trolley at max with outward velocity ===");
            console.log("Input: pos=30 (max), vel=+0.5 (outward), target=35, dt=0.5");
            console.log("Output status:", result.status);

            if (result.status === "OK") {
                const step = result as { status: "OK"; state: any; trolleyComplete: boolean };
                expect(step.state.pose.trolleyRadiusM).toBeCloseTo(30, 6);
                expect(step.state.trolleyVelocityMPerS).toBeLessThanOrEqual(1e-10); // No outward velocity
                expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5) / 0.5).toBeLessThanOrEqual(0.3 + 1e-10);
            } else {
                expect(result.status).toBe("INVALID");
            }
        });
    });

    describe("Hoist at minimum height with outward velocity", () => {
        test("should reject state with negative velocity at min boundary", () => {
            // Hoist at min height (0m), moving down (-0.667 m/s), target further down
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: -0.667,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: -5, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Boundary Issue: Hoist at min with outward velocity ===");
            console.log("Input: pos=0 (min), vel=-0.667 (outward), target=-5, dt=0.5");
            console.log("Output status:", result.status);

            if (result.status === "OK") {
                const step = result as { status: "OK"; state: any; hoistComplete: boolean };
                expect(step.state.pose.hookHeightM).toBeCloseTo(0, 6);
                expect(step.state.hoistVelocityMPerS).toBeGreaterThanOrEqual(-1e-10); // No outward velocity
                expect(Math.abs(step.state.hoistVelocityMPerS - (-0.667)) / 0.5).toBeLessThanOrEqual(0.4 + 1e-10);
            } else {
                expect(result.status).toBe("INVALID");
            }
        });
    });

    describe("Hoist at maximum height with outward velocity", () => {
        test("should reject state with positive velocity at max boundary", () => {
            // Hoist at max height (43.1m for MCT 88), moving up (+0.667 m/s), target further up
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 43.1, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0.667,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 50, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Boundary Issue: Hoist at max with outward velocity ===");
            console.log("Input: pos=43.1 (max), vel=+0.667 (outward), target=50, dt=0.5");
            console.log("Output status:", result.status);

            if (result.status === "OK") {
                const step = result as { status: "OK"; state: any; hoistComplete: boolean };
                expect(step.state.pose.hookHeightM).toBeCloseTo(43.1, 6);
                expect(step.state.hoistVelocityMPerS).toBeLessThanOrEqual(1e-10); // No outward velocity
                expect(Math.abs(step.state.hoistVelocityMPerS - 0.667) / 0.5).toBeLessThanOrEqual(0.4 + 1e-10);
            } else {
                expect(result.status).toBe("INVALID");
            }
        });
    });

    describe("Valid inward motion from boundary", () => {
        test("should allow inward motion from min trolley radius", () => {
            // Trolley at min (2.7m), moving INWARD (+0.5 m/s) toward target at 5m
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // Positive = inward
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Valid Inward Motion: Trolley from min ===");
            console.log("Input: pos=2.7 (min), vel=+0.5 (inward), target=5, dt=0.5");
            console.log("Output status:", result.status);

            const step = expectStepSuccess(result);
            expect(step.state.pose.trolleyRadiusM).toBeGreaterThan(2.7);
            expect(step.state.trolleyVelocityMPerS).toBeGreaterThan(0);
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5) / 0.5).toBeLessThanOrEqual(0.3 + 1e-10);
        });

        test("should allow inward motion from max trolley radius", () => {
            // Trolley at max (30m), moving INWARD (-0.5 m/s) toward target at 25m
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5, // Negative = inward
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 25, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Valid Inward Motion: Trolley from max ===");
            console.log("Input: pos=30 (max), vel=-0.5 (inward), target=25, dt=0.5");
            console.log("Output status:", result.status);

            const step = expectStepSuccess(result);
            expect(step.state.pose.trolleyRadiusM).toBeLessThan(30);
            expect(step.state.trolleyVelocityMPerS).toBeLessThan(0);
            expect(Math.abs(step.state.trolleyVelocityMPerS - (-0.5)) / 0.5).toBeLessThanOrEqual(0.3 + 1e-10);
        });

        test("should allow inward motion from min hoist height", () => {
            // Hoist at min (0m), moving UP (+0.667 m/s) toward target at 10m
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0.667, // Positive = up
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Valid Inward Motion: Hoist from min ===");
            console.log("Input: pos=0 (min), vel=+0.667 (up), target=10, dt=0.5");
            console.log("Output status:", result.status);

            const step = expectStepSuccess(result);
            expect(step.state.pose.hookHeightM).toBeGreaterThan(0);
            expect(step.state.hoistVelocityMPerS).toBeGreaterThan(0);
            expect(Math.abs(step.state.hoistVelocityMPerS - 0.667) / 0.5).toBeLessThanOrEqual(0.4 + 1e-10);
        });

        test("should allow inward motion from max hoist height", () => {
            // Hoist at max (43.1m), moving DOWN (-0.667 m/s) toward target at 35m
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 43.1, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: -0.667, // Negative = down
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 35, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            console.log("=== Valid Inward Motion: Hoist from max ===");
            console.log("Input: pos=43.1 (max), vel=-0.667 (down), target=35, dt=0.5");
            console.log("Output status:", result.status);

            const step = expectStepSuccess(result);
            expect(step.state.pose.hookHeightM).toBeLessThan(43.1);
            expect(step.state.hoistVelocityMPerS).toBeLessThan(0);
            expect(Math.abs(step.state.hoistVelocityMPerS - (-0.667)) / 0.5).toBeLessThanOrEqual(0.4 + 1e-10);
        });
    });
});
});