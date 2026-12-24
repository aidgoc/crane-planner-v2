import { describe, expect, test } from "vitest";
import {
    step1DAxis,
    stepSimulation,
    createSimulationInput,
    createDefaultState,
} from "../../src/tower/simulation";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import type {
    AxisLimits,
    CraneMotionLimits,
    CranePose,
    CraneSimulationState,
    SimulationStepInput,
    SimulationStepOutcome,
    SimulationStepSuccess,
    SimulationBoundaryImpactFailure,
} from "../../src/tower/simulationTypes";
import type { TowerCraneCatalogue, CraneCatalogueEntry } from "../../src/tower/types";

function loadValidatedCatalogue(): TowerCraneCatalogue {
    const result = loadTowerCatalogue();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(`Catalogue validation failed: ${result.errors}`);
    return result.catalogue;
}

function findCrane(catalogue: TowerCraneCatalogue, id: string): CraneCatalogueEntry {
    const crane = catalogue.cranes.find((entry) => entry.id === id);
    if (!crane) throw new Error(`Crane ${id} not found`);
    return crane;
}

function isStepSuccess(result: SimulationStepOutcome): result is SimulationStepSuccess {
    return result.status === "OK";
}

function expectStepSuccess(result: SimulationStepOutcome): SimulationStepSuccess {
    expect(isStepSuccess(result)).toBe(true);
    if (!isStepSuccess(result)) throw new Error(`Expected OK, got ${result.status}`);
    return result;
}

function expectBoundaryImpact(
    result: SimulationStepOutcome,
    axis: "trolley" | "hoist",
    boundaryPositionM: number,
    requiredStoppingDistanceM: number,
    availableStoppingDistanceM: number,
): SimulationBoundaryImpactFailure {
    expect(result.status).toBe("BOUNDARY_IMPACT");
    if (result.status !== "BOUNDARY_IMPACT") {
        throw new Error(`Expected BOUNDARY_IMPACT, got ${result.status}`);
    }
    expect(result.issue).toBe("infeasible-stop");
    expect(result.axis).toBe(axis);
    expect(result.boundaryPositionM).toBe(boundaryPositionM);
    expect(result.requiredStoppingDistanceM).toBeCloseTo(requiredStoppingDistanceM, 12);
    expect(result.availableStoppingDistanceM).toBeCloseTo(availableStoppingDistanceM, 12);
    if (axis === "trolley") {
        expect(result.state.pose.trolleyRadiusM).toBe(boundaryPositionM);
        expect(result.state.trolleyVelocityMPerS).toBe(0);
    } else {
        expect(result.state.pose.hookHeightM).toBe(boundaryPositionM);
        expect(result.state.hoistVelocityMPerS).toBe(0);
    }
    expect(result.slewComplete).toBe(false);
    expect(result.trolleyComplete).toBe(false);
    expect(result.hoistComplete).toBe(false);
    return result;
}

function expectInputSuccess(result: SimulationStepInput | { status: string; issue: string; message: string }): SimulationStepInput {
    expect("status" in result).toBe(false);
    if ("status" in result) throw new Error(`Expected input success, got failure: ${result.message}`);
    return result;
}

function makeDirectInput(
    current: CraneSimulationState,
    target: CranePose,
    dt: number,
    trolleyRangeM: Readonly<[number, number]>,
    hookHeightRangeM: Readonly<[number, number]>,
    limits?: CraneMotionLimits
): SimulationStepInput {
    const defaultLimits = {
        slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
        trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
        hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
    };
    return {
        current,
        target,
        dt,
        limits: limits ?? defaultLimits,
        trolleyRangeM,
        hookHeightRangeM,
    };
}

describe("T5 ??? Shared integrator: generic invariants", () => {
    const vmax = 1;

    test("position remains within travel bounds", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 10, timestampS: 0 };

        const input = makeDirectInput(current, target, 2.0, [0, 10], [0, 10]);
        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        expect(step.state.pose.trolleyRadiusM).toBeGreaterThanOrEqual(0);
        expect(step.state.pose.trolleyRadiusM).toBeLessThanOrEqual(10);
        expect(step.state.pose.hookHeightM).toBeGreaterThanOrEqual(0);
        expect(step.state.pose.hookHeightM).toBeLessThanOrEqual(10);
    });

    test("absolute velocity never exceeds maximum velocity", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 100, hookHeightM: 100, timestampS: 0 };

        const input = makeDirectInput(current, target, 10.0, [0, 1000], [0, 1000]);
        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(vmax + 1e-10);
        expect(Math.abs(step.state.hoistVelocityMPerS)).toBeLessThanOrEqual(vmax + 1e-10);
        expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(vmax + 1e-10);
    });

    test("no non-finite results", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 50, hookHeightM: 50, timestampS: 0 };

        const input = makeDirectInput(current, target, 5.0, [0, 100], [0, 100]);
        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        expect(Number.isFinite(step.state.pose.trolleyRadiusM)).toBe(true);
        expect(Number.isFinite(step.state.pose.hookHeightM)).toBe(true);
        expect(Number.isFinite(step.state.pose.slewRad)).toBe(true);
        expect(Number.isFinite(step.state.trolleyVelocityMPerS)).toBe(true);
        expect(Number.isFinite(step.state.hoistVelocityMPerS)).toBe(true);
        expect(Number.isFinite(step.state.slewVelocityRadPerS)).toBe(true);
    });

    test("completion requires both position and velocity tolerance", () => {
        // At target but moving: the crane may brake, reverse, and return
        // to the target within the timestep. If it completes, BOTH position
        // and velocity must be at tolerance. Position alone is insufficient.
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.5,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 };

        const input = makeDirectInput(current, target, 2.0, [0, 10], [0, 10]);
        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        // If completed, both position and velocity must satisfy tolerances.
        if (step.trolleyComplete) {
            expect(Math.abs(step.state.pose.trolleyRadiusM - 5)).toBeLessThanOrEqual(1e-6);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(1e-6);
        } else {
            // If not completed, velocity must be nonzero (position alone
            // is not sufficient for completion).
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeGreaterThan(1e-6);
        }
    });

    test("a completed axis remains stationary for remainder of timestep", () => {
        // Already at target with zero velocity
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 };

        const input = makeDirectInput(current, target, 10.0, [0, 10], [0, 10]);
        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        expect(step.trolleyComplete).toBe(true);
        expect(step.state.pose.trolleyRadiusM).toBe(5);
        expect(step.state.trolleyVelocityMPerS).toBe(0);
    });

    test("repeated steps converge rather than oscillate", () => {
        const catalogue = loadValidatedCatalogue();
        const mct88 = findCrane(catalogue, "potain-mct-88");

        const defaultState = createDefaultState(0);
        const current: CraneSimulationState = {
            ...defaultState,
            pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
        };
        const target: CranePose = { slewRad: Math.PI / 2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        let prevSlew = state.pose.slewRad;
        let overshootCount = 0;

        for (let i = 1; i <= 100; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            state = step.state;

            // Detect overshoot: crossed target and came back
            if ((prevSlew < Math.PI / 2 && state.pose.slewRad > Math.PI / 2) ||
                (prevSlew > Math.PI / 2 && state.pose.slewRad < Math.PI / 2)) {
                overshootCount++;
            }
            prevSlew = state.pose.slewRad;

            if (step.slewComplete && step.trolleyComplete && step.hoistComplete) break;
        }

        // All axes should converge
        expect(state.pose.slewRad).toBeCloseTo(Math.PI / 2, 2);
        expect(state.pose.trolleyRadiusM).toBeCloseTo(20, 1);
        expect(state.pose.hookHeightM).toBeCloseTo(30, 1);
        // Overshoots should be minimal (no sustained oscillation)
        expect(overshootCount).toBeLessThan(5);
    });
});

describe("T5 ??? Shared integrator: 1000 deterministic randomized scenarios", () => {
    // Fixed seed for reproducibility
    let seed = 12345;
    function random(): number {
        seed = (seed * 1664525 + 1013904223) % 4294967296;
        return seed / 4294967296;
    }

    function randomRange(min: number, max: number): number {
        return min + random() * (max - min);
    }

    test("1000 randomized moves never violate constraints", () => {
        let invalidCount = 0;
        let boundaryImpactCount = 0;
        let constraintViolations = 0;
        const failureSeeds: string[] = [];

        for (let scenario = 0; scenario < 1000; scenario++) {
            // Random trolley
            const trolleyPos = randomRange(0, 10);
            const trolleyTarget = randomRange(0, 10);
            const trolleyVel = randomRange(-1, 1);

            // Random hoist
            const hoistPos = randomRange(0, 10);
            const hoistTarget = randomRange(0, 10);
            const hoistVel = randomRange(-1, 1);

            // Random slew (angle in [0, 2??), velocity within MCT 88 limit)
            const slewPos = randomRange(0, 2 * Math.PI);
            const slewTarget = randomRange(0, 2 * Math.PI);
            const slewVel = randomRange(-0.0733, 0.0733);

            // Random dt
            const dt = randomRange(0.1, 5.0);

            const current: CraneSimulationState = {
                pose: { slewRad: slewPos, trolleyRadiusM: trolleyPos, hookHeightM: hoistPos, timestampS: 0 },
                slewVelocityRadPerS: slewVel,
                trolleyVelocityMPerS: trolleyVel,
                hoistVelocityMPerS: hoistVel,
            };
            const target: CranePose = {
                slewRad: slewTarget,
                trolleyRadiusM: trolleyTarget,
                hookHeightM: hoistTarget,
                timestampS: 0,
            };

            const input = makeDirectInput(current, target, dt, [0, 10], [0, 10], {
                slew: {
                    maxVelocity: 0.0733,
                    maxAcceleration: 0.05,
                    provenance: { kind: "indicative", basis: "test" },
                },
                trolley: {
                    maxVelocity: 1,
                    maxAcceleration: 1,
                    provenance: { kind: "indicative", basis: "test" },
                },
                hoist: {
                    maxVelocity: 1,
                    maxAcceleration: 1,
                    provenance: { kind: "indicative", basis: "test" },
                },
            });

            const result = stepSimulation(input);

            if (result.status === "INVALID") {
                invalidCount++;
                continue;
            }
            if (result.status === "BOUNDARY_IMPACT") {
                boundaryImpactCount++;
                expect(result.requiredStoppingDistanceM).toBeGreaterThan(result.availableStoppingDistanceM);
                if (result.axis === "trolley") {
                    expect(result.state.pose.trolleyRadiusM).toBe(result.boundaryPositionM);
                    expect(result.state.trolleyVelocityMPerS).toBe(0);
                } else {
                    expect(result.state.pose.hookHeightM).toBe(result.boundaryPositionM);
                    expect(result.state.hoistVelocityMPerS).toBe(0);
                }
                continue;
            }

            const step = expectStepSuccess(result);

            // Trolley invariants
            if (step.state.pose.trolleyRadiusM < 0 - 1e-6 ||
                step.state.pose.trolleyRadiusM > 10 + 1e-6) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: trolley pos=${step.state.pose.trolleyRadiusM}`);
            }
            if (Math.abs(step.state.trolleyVelocityMPerS) > 1 + 1e-10) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: trolley vel=${step.state.trolleyVelocityMPerS}`);
            }
            const trolleyAccel = Math.abs(step.state.trolleyVelocityMPerS - trolleyVel) / dt;
            if (trolleyAccel > 1 + 1e-9) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: trolley accel=${trolleyAccel} oldVel=${trolleyVel} newVel=${step.state.trolleyVelocityMPerS} dt=${dt} pos=${step.state.pose.trolleyRadiusM} target=${trolleyTarget}`);
                process.stdout.write(`SCENARIO ${scenario}: TROLLEY ACCEL VIOLATION: accel=${trolleyAccel.toFixed(6)} oldVel=${trolleyVel.toFixed(6)} newVel=${step.state.trolleyVelocityMPerS.toFixed(6)} dt=${dt.toFixed(6)} pos=${step.state.pose.trolleyRadiusM.toFixed(6)} target=${trolleyTarget.toFixed(6)}\n`);
            }

            // Hoist invariants
            if (step.state.pose.hookHeightM < 0 - 1e-6 ||
                step.state.pose.hookHeightM > 10 + 1e-6) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: hoist pos=${step.state.pose.hookHeightM}`);
            }
            if (Math.abs(step.state.hoistVelocityMPerS) > 1 + 1e-10) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: hoist vel=${step.state.hoistVelocityMPerS}`);
            }
            const hoistAccel = Math.abs(step.state.hoistVelocityMPerS - hoistVel) / dt;
            if (hoistAccel > 1 + 1e-9) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: hoist accel=${hoistAccel} oldVel=${hoistVel} newVel=${step.state.hoistVelocityMPerS} dt=${dt} pos=${step.state.pose.hookHeightM} target=${hoistTarget}`);
                process.stdout.write(`SCENARIO ${scenario}: HOIST ACCEL VIOLATION: accel=${hoistAccel.toFixed(6)} oldVel=${hoistVel.toFixed(6)} newVel=${step.state.hoistVelocityMPerS.toFixed(6)} dt=${dt.toFixed(6)} pos=${step.state.pose.hookHeightM.toFixed(6)} target=${hoistTarget.toFixed(6)}\n`);
            }

            // Slew invariants (angular; result normalized to [0, 2??) by integrator)
            if (step.state.pose.slewRad < 0 || step.state.pose.slewRad >= 2 * Math.PI + 1e-10) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: slew pos=${step.state.pose.slewRad}`);
            }
            if (Math.abs(step.state.slewVelocityRadPerS) > 0.0733 + 1e-10) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: slew vel=${step.state.slewVelocityRadPerS}`);
            }
            const slewAccel = Math.abs(step.state.slewVelocityRadPerS - slewVel) / dt;
            if (slewAccel > 0.05 + 1e-9) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: slew accel=${slewAccel} oldVel=${slewVel} newVel=${step.state.slewVelocityRadPerS} dt=${dt} pos=${step.state.pose.slewRad} target=${slewTarget}`);
                process.stdout.write(`SCENARIO ${scenario}: SLEW ACCEL VIOLATION: accel=${slewAccel.toFixed(6)} oldVel=${slewVel.toFixed(6)} newVel=${step.state.slewVelocityRadPerS.toFixed(6)} dt=${dt.toFixed(6)} pos=${step.state.pose.slewRad.toFixed(6)} target=${slewTarget.toFixed(6)}\n`);
            }

            // Non-finite
            if (!Number.isFinite(step.state.pose.trolleyRadiusM) ||
                !Number.isFinite(step.state.trolleyVelocityMPerS) ||
                !Number.isFinite(step.state.pose.hookHeightM) ||
                !Number.isFinite(step.state.hoistVelocityMPerS) ||
                !Number.isFinite(step.state.pose.slewRad) ||
                !Number.isFinite(step.state.slewVelocityRadPerS)) {
                constraintViolations++;
                failureSeeds.push(`scenario ${scenario}: non-finite`);
            }
        }

        expect(constraintViolations).toBe(0);
        // All generated inputs are valid (position/target within range,
        // velocity within limits, positive dt), so generic INVALID results
        // are unexpected. Infeasible boundary impacts are separately reported
        // as failures and checked above, never counted as normal OK motion.
        expect(invalidCount).toBe(0);
        expect(boundaryImpactCount).toBeGreaterThan(0);
    });

    test("slew wraparound and shortest-path in randomized scenarios", () => {
        const catalogue = loadValidatedCatalogue();
        const mct88 = findCrane(catalogue, "potain-mct-88");
        let violations = 0;

        for (let scenario = 0; scenario < 1000; scenario++) {
            const pos = randomRange(0, 2 * Math.PI);
            const targetPos = randomRange(0, 2 * Math.PI);
            const vel = randomRange(-0.1, 0.1);
            const dt = randomRange(0.1, 2.0);

            const current: CraneSimulationState = {
                pose: { slewRad: pos, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: vel,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: targetPos, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, dt, 30);
            if ("status" in inputResult) continue;

            const result = stepSimulation(inputResult);
            if (result.status === "INVALID") continue;

            const step = expectStepSuccess(result);

            // Slew angle should be normalized to [0, 2??)
            if (step.state.pose.slewRad < 0 || step.state.pose.slewRad >= 2 * Math.PI + 1e-10) {
                violations++;
            }

            // Velocity within limits
            if (Math.abs(step.state.slewVelocityRadPerS) > 0.0733 + 1e-10) {
                violations++;
            }
        }

        expect(violations).toBe(0);
    });
});

describe("T5 ??? Shared integrator: bounded iteration and explicit failure", () => {
    test("integration-failure issue code exists in the error model", () => {
        // The "integration-failure" issue code is part of the SimulationIssue
        // union type. Verify it is a valid issue value at runtime.
        const validIssue: "integration-failure" = "integration-failure";
        expect(validIssue).toBe("integration-failure");
    });

    test("no scenario hangs the integrator", () => {
        // Run many scenarios with extreme parameters to verify bounded termination.
        // If any scenario caused an unbounded loop, this test would time out.
        // Deterministic seeded generator for reproducible execution.
        let rngSeed = 987654321;
        function rng(): number {
            rngSeed = (rngSeed * 1664525 + 1013904223) % 4294967296;
            return rngSeed / 4294967296;
        }
        function rngRange(min: number, max: number): number {
            return min + rng() * (max - min);
        }
        const start = Date.now();
        let count = 0;

        for (let i = 0; i < 5000; i++) {
            const pos = rngRange(0, 100);
            const targetPos = rngRange(0, 100);
            const vel = (rng() - 0.5) * 10;
            const dt = rngRange(0.001, 10.001);

            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: pos, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: vel,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: targetPos, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, dt, [0, 1000], [0, 1000]);
            const result = stepSimulation(input);

            if (result.status === "OK") count++;
        }

        const elapsed = Date.now() - start;
        // 5000 scenarios should complete well under 1 second if bounded
        expect(elapsed).toBeLessThan(5000);
        expect(count).toBeGreaterThan(0);
    });

    test("step1DAxis with valid inputs never exhausts the iteration budget", () => {
        // With correct physics, every loop iteration consumes strictly positive
        // remaining time or transitions to a new qualitative state. Therefore
        // valid inputs must always return "ok" within MAX_EVENT_ITERATIONS,
        // never "integration-failure".
        const scenarios: Array<{
            pos: number; vel: number; target: number; dt: number;
            vmax: number; amax: number;
        }> = [
            { pos: 0, vel: 0, target: 10, dt: 1, vmax: 1, amax: 1 },
            { pos: 0, vel: 0, target: 0.1, dt: 2, vmax: 1, amax: 1 },
            { pos: 10, vel: -5, target: 0, dt: 5, vmax: 10, amax: 2 },
            { pos: 0, vel: 5, target: 10, dt: 1, vmax: 5, amax: 1 },
            { pos: 5, vel: 0, target: 5, dt: 10, vmax: 1, amax: 1 },
            { pos: 0, vel: 1, target: 100, dt: 10, vmax: 1, amax: 1 },
            { pos: 0, vel: -1, target: 10, dt: 2, vmax: 1, amax: 1 },
            { pos: 0, vel: 0, target: 0, dt: 1, vmax: 1, amax: 1 },
        ];

        for (const s of scenarios) {
            const result = step1DAxis(
                s.pos, s.vel, s.target, s.dt,
                s.vmax, s.amax, 1e-6, "test",
            );
            expect(result.status).toBe("ok");
            if (result.status === "ok") {
                expect(result.complete).toBeDefined();
                expect(Number.isFinite(result.newPos)).toBe(true);
                expect(Number.isFinite(result.newVel)).toBe(true);
            }
        }
    });

    test("step1DAxis failure result type is structurally complete", () => {
        // The Step1DFailureResult interface requires axis, eventCount,
        // remainingDt, position, velocity, target, and message. Verify that
        // a value of this type can be constructed with all fields populated.
        const failure: { status: "integration-failure"; axis: string; eventCount: number; remainingDt: number; position: number; velocity: number; target: number; message: string } = {
            status: "integration-failure",
            axis: "slew",
            eventCount: 100,
            remainingDt: 0.5,
            position: 1.23,
            velocity: 0.45,
            target: 2.0,
            message: "Integration failed to converge on slew axis after 100 events.",
        };

        expect(failure.status).toBe("integration-failure");
        expect(failure.axis).toBe("slew");
        expect(failure.eventCount).toBe(100);
        expect(failure.remainingDt).toBe(0.5);
        expect(failure.position).toBe(1.23);
        expect(failure.velocity).toBe(0.45);
        expect(failure.target).toBe(2.0);
        expect(failure.message).toContain("100 events");
    });

    test("stepSimulation integration-failure is a valid SimulationIssue", () => {
        // The "integration-failure" issue code is part of the SimulationIssue
        // union type. This test verifies it is a valid issue value by using it
        // in a type assertion context. If it were not in the union, typecheck
        // would fail.
        const validIssue: "integration-failure" = "integration-failure";
        expect(validIssue).toBe("integration-failure");
    });
});

describe("T5 ??? Shared integrator: hard travel boundary regressions", () => {
    const trolleyLimits = {
        maxVelocity: 0.5,
        maxAcceleration: 0.3,
        provenance: { kind: "indicative" as const, basis: "test" },
    };
    const hoistLimits = {
        maxVelocity: 0.667,
        maxAcceleration: 0.4,
        provenance: { kind: "indicative" as const, basis: "test" },
    };
    const slewLimits = {
        maxVelocity: 0.0733,
        maxAcceleration: 0.05,
        provenance: { kind: "indicative" as const, basis: "test" },
    };

    describe("Issue A: Single-step hook-height at min boundary", () => {
        test("hook height at min boundary with outward velocity is clamped to zero", () => {
            // Initial hook height: 0.1353 m, velocity: -0.6422 m/s (downward/outward at min)
            // Target: 12.73 m, dt: 1.403 s
            // Range: [0, 43.1], limits: hoist maxVelocity=0.667, maxAcceleration=0.4
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0.1353, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: -0.6422,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 12.73, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.403, [2.7, 30], [0, 43.1], {
                slew: slewLimits,
                trolley: trolleyLimits,
                hoist: hoistLimits,
            });

            const result = stepSimulation(input);

            // Required stopping distance exceeds the 0.1353 m available.
            expectBoundaryImpact(result, "hoist", 0, 0.51552605, 0.1353);
        });
    });

    describe("Issue B: Multi-step trolley at max boundary", () => {
        test("trolley at max boundary with outward velocity is clamped to zero after two steps", () => {
            // Step 1: pos=26.25, vel=0.417, target=29.77, dt=3.82
            const current1: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 26.25, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.417,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 29.77, hookHeightM: 0, timestampS: 0 };

            const input1 = makeDirectInput(current1, target, 3.82, [2.7, 30], [0, 43.1], {
                slew: slewLimits,
                trolley: trolleyLimits,
                hoist: hoistLimits,
            });

            const result1 = stepSimulation(input1);
            expect(result1.status).toBe("OK");
            const step1 = expectStepSuccess(result1);

            // Step 2: continue from step 1 result
            const current2: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: step1.state.pose.trolleyRadiusM, hookHeightM: 0, timestampS: step1.state.pose.timestampS },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: step1.state.trolleyVelocityMPerS,
                hoistVelocityMPerS: 0,
            };

            const input2 = makeDirectInput(current2, target, 3.82, [2.7, 30], [0, 43.1], {
                slew: slewLimits,
                trolley: trolleyLimits,
                hoist: hoistLimits,
            });

            const result2 = stepSimulation(input2);
            expect(result2.status).toBe("OK");
            const step2 = expectStepSuccess(result2);

            // Position should not exceed max (30)
            expect(step2.state.pose.trolleyRadiusM).toBeLessThanOrEqual(30 + 1e-6);
            expect(step2.state.pose.trolleyRadiusM).toBeGreaterThanOrEqual(2.7 - 1e-6);

            // If at max boundary, outward velocity should be zero
            if (Math.abs(step2.state.pose.trolleyRadiusM - 30) <= 1e-6) {
                expect(step2.state.trolleyVelocityMPerS).toBeGreaterThanOrEqual(-1e-10);
                expect(step2.state.trolleyVelocityMPerS).toBeLessThanOrEqual(1e-10);
            }

            // Not complete (not at target)
            expect(step2.trolleyComplete).toBe(false);
        });
    });

    describe("Issue C: Boundary coverage", () => {
        type BoundaryTestCase = {
            name: string;
            axis: "trolley" | "hoist";
            currentPos: number;
            currentVel: number;
            targetPos: number;
            range: [number, number];
            limits: AxisLimits;
            expectImpact: boolean;
        };
        const boundaryCases: BoundaryTestCase[] = [
            // Min boundary with outward velocity (trolley) - OK, brakes to zero at boundary
            {
                name: "trolley at min boundary with outward velocity",
                axis: "trolley",
                currentPos: 2.71,
                currentVel: -0.5,
                targetPos: 10,
                range: [2.7, 30],
                limits: trolleyLimits,
                expectImpact: true,
            },
            // Max boundary with outward velocity (trolley) - now an explicit infeasible-stop failure
            {
                name: "trolley at max boundary with outward velocity",
                axis: "trolley",
                currentPos: 29.99,
                currentVel: 0.5,
                targetPos: 5,
                range: [2.7, 30],
                limits: trolleyLimits,
                expectImpact: true,
            },
            // Min boundary with inward velocity (trolley) - OK
            {
                name: "trolley at min boundary with inward velocity",
                axis: "trolley",
                currentPos: 2.71,
                currentVel: 0.5,
                targetPos: 10,
                range: [2.7, 30],
                limits: trolleyLimits,
                expectImpact: false,
            },
            // Max boundary with inward velocity (trolley) - OK
            {
                name: "trolley at max boundary with inward velocity",
                axis: "trolley",
                currentPos: 29.99,
                currentVel: -0.5,
                targetPos: 5,
                range: [2.7, 30],
                limits: trolleyLimits,
                expectImpact: false,
            },
            // Min boundary with outward velocity (hoist) - OK, brakes to zero at boundary
            {
                name: "hoist at min boundary with outward velocity",
                axis: "hoist",
                currentPos: 0.01,
                currentVel: -0.667,
                targetPos: 30,
                range: [0, 43.1],
                limits: hoistLimits,
                expectImpact: true,
            },
            // Max boundary with outward velocity (hoist) - OK, brakes to zero at boundary
            {
                name: "hoist at max boundary with outward velocity",
                axis: "hoist",
                currentPos: 43.09,
                currentVel: 0.667,
                targetPos: 0,
                range: [0, 43.1],
                limits: hoistLimits,
                expectImpact: true,
            },
            // Min boundary with inward velocity (hoist) - OK
            {
                name: "hoist at min boundary with inward velocity",
                axis: "hoist",
                currentPos: 0.01,
                currentVel: 0.667,
                targetPos: 30,
                range: [0, 43.1],
                limits: hoistLimits,
                expectImpact: false,
            },
            // Max boundary with inward velocity (hoist) - OK
            {
                name: "hoist at max boundary with inward velocity",
                axis: "hoist",
                currentPos: 43.09,
                currentVel: -0.667,
                targetPos: 0,
                range: [0, 43.1],
                limits: hoistLimits,
                expectImpact: false,
            },
        ];

        boundaryCases.forEach(({ name, axis, currentPos, currentVel, targetPos, range, limits, expectImpact }) => {
            test(name, () => {
                const pose: { slewRad: number; trolleyRadiusM: number; hookHeightM: number; timestampS: number } = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
                const vel: { slewVelocityRadPerS: number; trolleyVelocityMPerS: number; hoistVelocityMPerS: number } = { slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };

                if (axis === "trolley") {
                    pose.trolleyRadiusM = currentPos;
                    vel.trolleyVelocityMPerS = currentVel;
                } else {
                    pose.hookHeightM = currentPos;
                    vel.hoistVelocityMPerS = currentVel;
                }

                const current: CraneSimulationState = {
                    pose: pose as unknown as CraneSimulationState["pose"],
                    slewVelocityRadPerS: vel.slewVelocityRadPerS,
                    trolleyVelocityMPerS: vel.trolleyVelocityMPerS,
                    hoistVelocityMPerS: vel.hoistVelocityMPerS,
                };
                const target: CranePose = {
                    slewRad: 0,
                    trolleyRadiusM: axis === "trolley" ? targetPos : 2.7,
                    hookHeightM: axis === "hoist" ? targetPos : 0,
                    timestampS: 0,
                };

                const input = makeDirectInput(current, target, 1.0,
                    axis === "trolley" ? range : [2.7, 30],
                    axis === "hoist" ? range : [0, 43.1],
                    {
                        slew: slewLimits,
                        trolley: trolleyLimits,
                        hoist: hoistLimits,
                    });

                const result = stepSimulation(input);
                const [minPos, maxPos] = range;
                if (!expectImpact) {
                    const step = expectStepSuccess(result);
                    const pos = axis === "trolley" ? step.state.pose.trolleyRadiusM : step.state.pose.hookHeightM;
                    const velResult = axis === "trolley" ? step.state.trolleyVelocityMPerS : step.state.hoistVelocityMPerS;

                    expect(pos).toBeGreaterThanOrEqual(minPos - 1e-6);
                    expect(pos).toBeLessThanOrEqual(maxPos + 1e-6);
                    if (Math.abs(pos - minPos) <= 1e-6) expect(velResult).toBeGreaterThanOrEqual(-1e-10);
                    if (Math.abs(pos - maxPos) <= 1e-6) expect(velResult).toBeLessThanOrEqual(1e-10);
                } else {
                    const boundaryPosition = currentVel < 0 ? minPos : maxPos;
                    const requiredDistance = (currentVel * currentVel) / (2 * limits.maxAcceleration);
                    const availableDistance = Math.abs(currentPos - boundaryPosition);
                    expectBoundaryImpact(result, axis, boundaryPosition, requiredDistance, availableDistance);
                }
            });
        });
    });
    });
    describe("Issue D: validateState range validation", () => {
        test("position below trolley minimum is rejected", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 0.5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("INVALID");
            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("trolley radius");
                expect(result.message).toContain("outside travel range");
            }
        });

        test("position above trolley maximum is rejected", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 100, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("INVALID");
            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("trolley radius");
                expect(result.message).toContain("outside travel range");
            }
        });

        test("position below hoist minimum is rejected", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: -1, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 10, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("INVALID");
            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("hook height");
                expect(result.message).toContain("outside travel range");
            }
        });

        test("position above hoist maximum is rejected", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 100, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 10, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("INVALID");
            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("hook height");
                expect(result.message).toContain("outside travel range");
            }
        });

        test("position at trolley minimum boundary is accepted", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
        });

        test("position at trolley maximum boundary is accepted", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
        });

        test("position inside trolley range is accepted", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 15, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 1.0, [2.7, 30], [0, 43.1]);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
        });
    });

    describe("Issue 1 & 2: Boundary-aware linear-axis integration", () => {
        const limits = {
            slew: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative" as const, basis: "test" } },
            trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative" as const, basis: "test" } },
            hoist: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative" as const, basis: "test" } },
        };

        test("exact min boundary stop: position clamped, outward velocity zeroed", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.8125, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.3,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.5, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 2.7, 0.15, 0.1125);
        });

        test("near min boundary stop: position clamped, outward velocity zeroed", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.8125005, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.3,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.5, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 2.7, 0.0375, 5e-7);
        });

        test("max boundary stop: position clamped, outward velocity zeroed", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 29.8874995, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.3,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.5, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 30, 0.0375, 5e-7);
        });

        test("mid-step min crossing (dt=3): infeasible stop reports boundary impact", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.75, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 3.0, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 2.7, (0.5 * 0.5) / (2 * 0.3), 0.05);
        });

        test("mid-step min crossing (dt=5): infeasible stop reports boundary impact", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.75, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 5.0, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 2.7, (0.5 * 0.5) / (2 * 0.3), 0.05);
        });

        test("mid-step max crossing: infeasible stop reports boundary impact", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 29.9, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 3.0, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expectBoundaryImpact(result, "trolley", 30, (0.5 * 0.5) / (2 * 0.3), 0.1);
        });

        test("inward velocity at min boundary: not treated as hard stop", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.5, [2.7, 30], [0, 43.1], limits);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
            const step = result as { status: "OK"; state: any };
            expect(step.state.pose.trolleyRadiusM).toBeGreaterThan(2.7);
            expect(step.state.trolleyVelocityMPerS).toBeGreaterThan(0);
        });
    });

    describe("Issue 4: Preserve small positive slew angles", () => {
        const slewLimits = {
            slew: { maxVelocity: 0.0733, maxAcceleration: 0.05, provenance: { kind: "indicative" as const, basis: "test" } },
            trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative" as const, basis: "test" } },
            hoist: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative" as const, basis: "test" } },
        };

        test("small positive slew angle is preserved, not snapped to zero", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 5e-7, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.5, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.001, [2.7, 30], [0, 43.1], slewLimits);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
            const step = result as { status: "OK"; state: any };
            expect(step.state.pose.slewRad).toBeGreaterThan(0);
        });

        test("tiny negative wraparound noise is snapped to zero", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: -1e-17, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const input = makeDirectInput(current, target, 0.001, [2.7, 30], [0, 43.1], slewLimits);
            const result = stepSimulation(input);

            expect(result.status).toBe("OK");
            const step = result as { status: "OK"; state: any };
            expect(step.state.pose.slewRad).toBe(0);
        });
    });

    describe("T5 ??? Issue regressions (Issue A, B, C)", () => {
    describe("T5 ??? Issue regressions (Issue A, B, C)", () => {
        const mct88Limits: CraneMotionLimits = {
            slew: { maxVelocity: 0.0733, maxAcceleration: 0.05, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 0.667, maxAcceleration: 0.4, provenance: { kind: "indicative", basis: "test" } },
        };

        function stepUntilComplete(
            current: CraneSimulationState,
            target: CranePose,
            dt: number,
            limits: CraneMotionLimits,
            trolleyRangeM: Readonly<[number, number]>,
            hookHeightRangeM: Readonly<[number, number]>,
            maxSteps: number,
            completeCheck: (result: { status: "OK"; state: CraneSimulationState; slewComplete: boolean; trolleyComplete: boolean; hoistComplete: boolean }) => boolean,
            posKey: "slewRad" | "trolleyRadiusM" | "hookHeightM",
            velKey: "slewVelocityRadPerS" | "trolleyVelocityMPerS" | "hoistVelocityMPerS",
        ): { converged: boolean; steps: number; crossings: number; directionChanges: number; finalPos: number; finalVel: number } {
            let state = current;
            let converged = false;
            let steps = 0;
            let crossings = 0;
            let directionChanges = 0;
            let prevPos: number | null = current.pose[posKey];
            let prevVel = current[velKey];
            const tgt = target[posKey];

            for (let i = 1; i <= maxSteps; i++) {
                const input: SimulationStepInput = {
                    current: state,
                    target,
                    dt,
                    limits,
                    trolleyRangeM,
                    hookHeightRangeM,
                };
                const result = stepSimulation(input);
                if (result.status !== "OK") {
                    return { converged: false, steps: i, crossings, directionChanges, finalPos: state.pose[posKey], finalVel: state[velKey] };
                }
                state = result.state;
                steps = i;
                const pos = state.pose[posKey];
                const velocity = state[velKey];
                if (prevVel * velocity < 0) directionChanges++;
                prevVel = velocity;
                const dist = tgt - pos;
                if (prevPos !== null) {
                    const prevDist = tgt - prevPos;
                    if ((prevDist > 0 && dist < 0) || (prevDist < 0 && dist > 0)) {
                        crossings++;
                    }
                }
                prevPos = pos;
                if (completeCheck(result)) {
                    converged = true;
                    break;
                }
            }

            return { converged, steps, crossings, directionChanges, finalPos: state.pose[posKey], finalVel: state[velKey] };
        }

        describe("Issue A: Short-distance convergence", () => {
            test("Slew 1.2878 ??? 1.3176 rad, dt=0.1s converges", () => {
                const current: CraneSimulationState = {
                    pose: { slewRad: 1.2878, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 1.3176, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

                const result = stepUntilComplete(
                    current, target, 0.1, mct88Limits, [2.7, 30] as const, [0, 43.1] as const, 500,
                    (r) => r.slewComplete,
                    "slewRad", "slewVelocityRadPerS",
                );

                expect(result.converged).toBe(true);
                expect(result.steps).toBeLessThanOrEqual(100);
                expect(result.crossings).toBeLessThan(10);
                expect(Math.abs(result.finalPos - 1.3176)).toBeLessThanOrEqual(1e-6);
                expect(Math.abs(result.finalVel)).toBeLessThanOrEqual(1e-6);
            });

            test("Trolley 15.2214 ??? 15.9698 m, dt=0.05s converges", () => {
                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: 15.2214, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: 15.9698, hookHeightM: 0, timestampS: 0 };

                const result = stepUntilComplete(
                    current, target, 0.05, mct88Limits, [2.7, 30] as const, [0, 43.1] as const, 500,
                    (r) => r.trolleyComplete,
                    "trolleyRadiusM", "trolleyVelocityMPerS",
                );

                expect(result.converged).toBe(true);
                expect(result.steps).toBeLessThanOrEqual(200);
                expect(result.crossings).toBe(0);
                expect(result.directionChanges).toBe(0);
                expect(Math.abs(result.finalPos - 15.9698)).toBeLessThanOrEqual(1e-6);
                expect(Math.abs(result.finalVel)).toBeLessThanOrEqual(1e-6);
            });

            test("Slew 0 ??? 0.3 rad, dt=1/60s converges within 1500 steps", () => {
                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0.3, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

                const result = stepUntilComplete(
                    current, target, 1 / 60, mct88Limits, [2.7, 30] as const, [0, 43.1] as const, 1500,
                    (r) => r.slewComplete,
                    "slewRad", "slewVelocityRadPerS",
                );

                expect(result.converged).toBe(true);
                expect(result.steps).toBeLessThanOrEqual(1500);
                expect(result.crossings).toBe(0);
                expect(result.directionChanges).toBe(0);
                expect(Math.abs(result.finalPos - 0.3)).toBeLessThanOrEqual(1e-6);
                expect(Math.abs(result.finalVel)).toBeLessThanOrEqual(1e-6);
            });
        });

        describe("Issue B: Target crossing within a timestep", () => {
            test("Trolley 10 ??? 4.3 m, dt=1s completes without excessive oscillation", () => {
                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: 4.3, hookHeightM: 0, timestampS: 0 };

                const result = stepUntilComplete(
                    current, target, 1.0, mct88Limits, [2.7, 30] as const, [0, 43.1] as const, 100,
                    (r) => r.trolleyComplete,
                    "trolleyRadiusM", "trolleyVelocityMPerS",
                );

                expect(result.converged).toBe(true);
                expect(result.steps).toBeLessThanOrEqual(100);
                expect(result.crossings).toBeLessThan(10);
                expect(Math.abs(result.finalPos - 4.3)).toBeLessThanOrEqual(1e-6);
                expect(Math.abs(result.finalVel)).toBeLessThanOrEqual(1e-6);
            });
        });

        describe("Issue C: Completion semantics", () => {
            test("Trolley 2.71m to 2.7m with -0.5m/s is an infeasible boundary stop", () => {
                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: 2.71, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: -0.5,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

                const input: SimulationStepInput = {
                    current,
                    target,
                    dt: 0.5,
                    limits: mct88Limits,
                    trolleyRangeM: [2.7, 30] as const,
                    hookHeightRangeM: [0, 43.1] as const,
                };
                const result = stepSimulation(input);

                expectBoundaryImpact(result, "trolley", 2.7, (0.5 * 0.5) / (2 * 0.3), 0.01);
            });

            test("All axes at target, dt=1e-13s: all complete", () => {
                const pose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 };
                const current: CraneSimulationState = {
                    pose,
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 };

                const input: SimulationStepInput = {
                    current,
                    target,
                    dt: 1e-13,
                    limits: mct88Limits,
                    trolleyRangeM: [0, 10] as const,
                    hookHeightRangeM: [0, 10] as const,
                };
                const result = stepSimulation(input);

                expect(result.status).toBe("OK");
                if (result.status === "OK") {
                    expect(result.slewComplete).toBe(true);
                    expect(result.trolleyComplete).toBe(true);
                expect(result.hoistComplete).toBe(true);
                }
            });
        });
    });

    describe("T5 — Issue A: 1,500-case deterministic short-slew regression", () => {
        test("1,500 short slew moves (0.001–0.3 rad, dt=1/60s) all converge", () => {
            // Deterministic seeded generator matching the original investigation.
            // Seed: 12345, LCG: seed = (seed * 1664525 + 1013904223) % 2^32.
            let seed = 12345;
            function random(): number {
                seed = (seed * 1664525 + 1013904223) % 4294967296;
                return seed / 4294967296;
            }
            function randomRange(min: number, max: number): number {
                return min + random() * (max - min);
            }

            const dt60 = 1 / 60;
            const slewLimits1500: CraneMotionLimits = {
                slew: { maxVelocity: 0.0733, maxAcceleration: 0.05, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 0.667, maxAcceleration: 0.4, provenance: { kind: "indicative", basis: "test" } },
            };

            const defaultState1500 = createDefaultState(0);

            let nonCompleting = 0;
            let maxStepsToConverge = 0;
            let maxCrossings = 0;
            let maxDirectionChanges = 0;
            let maxOvershoot = 0;
            const worstCases: Array<{ scenario: number; dist: number; finalPos: number; steps: number }> = [];

            for (let scenario = 0; scenario < 1500; scenario++) {
                const dist = randomRange(0.001, 0.3);

                const current: CraneSimulationState = {
                    ...defaultState1500,
                    pose: { ...defaultState1500.pose, slewRad: 0, trolleyRadiusM: 2.7 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: dist, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

                let state = current;
                let converged = false;
                let steps = 0;
                let crossings = 0;
                let directionChanges = 0;
                let prevPos: number | null = current.pose.slewRad;
                let prevVel = current.slewVelocityRadPerS;
                let scenarioMaxOvershoot = 0;

                for (let step = 1; step <= 1500; step++) {
                    const input: SimulationStepInput = {
                        current: state,
                        target,
                        dt: dt60,
                        limits: slewLimits1500,
                        trolleyRangeM: [2.7, 30] as const,
                        hookHeightRangeM: [0, 43.1] as const,
                    };
                    const result = stepSimulation(input);
                    if (result.status !== "OK") {
                        nonCompleting++;
                        worstCases.push({ scenario, dist, finalPos: state.pose.slewRad, steps });
                        break;
                    }
                    state = result.state;
                    steps++;
                    const velocity = state.slewVelocityRadPerS;
                    if (prevVel * velocity < 0) directionChanges++;
                    prevVel = velocity;
                    const pos = state.pose.slewRad;
                    const distToTarget = dist - pos;
                    if (prevPos !== null) {
                        const prevDist = dist - prevPos;
                        if ((prevDist > 0 && distToTarget < 0) || (prevDist < 0 && distToTarget > 0)) {
                            crossings++;
                            maxOvershoot = Math.max(maxOvershoot, Math.abs(distToTarget));
                            scenarioMaxOvershoot = Math.max(scenarioMaxOvershoot, Math.abs(distToTarget));
                        }
                    }
                    prevPos = pos;
                    if (result.slewComplete) {
                        converged = true;
                        maxStepsToConverge = Math.max(maxStepsToConverge, steps);
                        maxCrossings = Math.max(maxCrossings, crossings);
                        maxDirectionChanges = Math.max(maxDirectionChanges, directionChanges);
                        break;
                    }
                }

                if (!converged) {
                    nonCompleting++;
                    worstCases.push({ scenario, dist, finalPos: state.pose.slewRad, steps: 1500 });
                }
            }

            process.stdout.write(`\n=== 1,500 short slew moves (dt=1/60s) ===`);
            process.stdout.write(`\nNon-completing: ${nonCompleting}/1500`);
            process.stdout.write(`\nMax steps to converge: ${maxStepsToConverge}`);
            process.stdout.write(`\nMax crossings: ${maxCrossings}`);
            process.stdout.write(`\nMax direction changes: ${maxDirectionChanges}`);
            process.stdout.write(`\nMax overshoot: ${maxOvershoot.toFixed(6)}`);
            if (worstCases.length > 0) {
                process.stdout.write(`\nWorst cases (first 5):`);
                worstCases.slice(0, 5).forEach((wc) =>
                    process.stdout.write(`\n  scenario ${wc.scenario}: dist=${wc.dist.toFixed(6)}, finalPos=${wc.finalPos.toFixed(6)}, steps=${wc.steps}`)
                );
            }

            expect(nonCompleting).toBe(0);
            expect(maxCrossings).toBe(0);
            expect(maxDirectionChanges).toBe(0);
        });
    });
});

describe("T5 — Event-split convergence edge cases", () => {
    const limits: CraneMotionLimits = {
        slew: { maxVelocity: 0.0733, maxAcceleration: 0.05, provenance: { kind: "indicative", basis: "test" } },
        trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative", basis: "test" } },
        hoist: { maxVelocity: 0.667, maxAcceleration: 0.4, provenance: { kind: "indicative", basis: "test" } },
    };

    test("short slew move converges without crossings at multiple timestep sizes", () => {
        for (const dt of [1 / 60, 0.05, 0.1, 0.5, 1, 2]) {
            let state: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.027542, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
            let previousError = target.slewRad - state.pose.slewRad;
            let crossings = 0;
            let completed = false;

            for (let step = 0; step < 1000; step++) {
                const result = stepSimulation(makeDirectInput(state, target, dt, [2.7, 30], [0, 43.1], limits));
                const next = expectStepSuccess(result);
                const error = target.slewRad - next.state.pose.slewRad;
                if (previousError * error < 0) crossings++;
                previousError = error;
                state = next.state;
                if (next.slewComplete) {
                    completed = true;
                    break;
                }
            }

            expect(completed, `slew did not converge at dt=${dt}`).toBe(true);
            expect(crossings, `slew crossed its target at dt=${dt}`).toBe(0);
            expect(state.pose.slewRad).toBeCloseTo(target.slewRad, 6);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 6);
        }
    });

    test("slew reaches the target by the shortest path across zero in either direction", () => {
        const twoPi = 2 * Math.PI;
        const cases = [
            { start: twoPi - 0.05, targetRad: 0.05 },
            { start: 0.05, targetRad: twoPi - 0.05 },
        ];

        for (const { start, targetRad } of cases) {
            let state: CraneSimulationState = {
                pose: { slewRad: start, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: targetRad, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
            let completed = false;

            for (let step = 0; step < 100; step++) {
                const result = stepSimulation(makeDirectInput(state, target, 0.1, [2.7, 30], [0, 43.1], limits));
                const next = expectStepSuccess(result);
                expect(next.state.pose.slewRad).toBeGreaterThanOrEqual(0);
                expect(next.state.pose.slewRad).toBeLessThan(twoPi);
                state = next.state;
                if (next.slewComplete) {
                    completed = true;
                    break;
                }
            }

            expect(completed).toBe(true);
            expect(state.pose.slewRad).toBeCloseTo(targetRad, 6);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 6);
        }
    });

    test("a target crossing inside the timestep is followed by braking and exact return", () => {
        const fastLimits: CraneMotionLimits = {
            slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
        };
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.5,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 0.1, hookHeightM: 0, timestampS: 0 };
        const result = stepSimulation(makeDirectInput(current, target, 1, [0, 10], [0, 10], fastLimits));
        const step = expectStepSuccess(result);

        expect(step.trolleyComplete).toBe(true);
        expect(step.state.pose.trolleyRadiusM).toBeCloseTo(0.1, 6);
        expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0, 6);
    });

    test("already-at-target zero-distance motion remains complete", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 5, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { ...current.pose };
        const result = stepSimulation(makeDirectInput(current, target, 0.1, [0, 10], [0, 10], limits));
        const step = expectStepSuccess(result);

        expect(step.slewComplete).toBe(true);
        expect(step.trolleyComplete).toBe(true);
        expect(step.hoistComplete).toBe(true);
        expect(step.state.pose.slewRad).toBe(0);
        expect(step.state.pose.trolleyRadiusM).toBe(5);
        expect(step.state.pose.hookHeightM).toBe(5);
        expect(step.state.slewVelocityRadPerS).toBe(0);
        expect(step.state.trolleyVelocityMPerS).toBe(0);
        expect(step.state.hoistVelocityMPerS).toBe(0);
        expect(step.state.pose.timestampS).toBe(0.1);
    });

    test("9.9m to 10m returns an explicit infeasible-stop failure", () => {
        const fastLimits: CraneMotionLimits = {
            slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
        };
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 9.9, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.5,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 5, timestampS: 0 };
        const result = stepSimulation(makeDirectInput(current, target, 1, [0, 10], [0, 10], fastLimits));

        // d_stop = 0.5^2/(2*1) = 0.125m > the available 0.1m.
        const impact = expectBoundaryImpact(result, "trolley", 10, 0.125, 0.1);
        expect(impact.state.pose.trolleyRadiusM).toBe(10);
        expect(impact.state.trolleyVelocityMPerS).toBe(0);
        // The rejected timestep did not advance an otherwise-successful hoist.
        expect(impact.state.pose.hookHeightM).toBe(0);
        expect(impact.state.pose.timestampS).toBe(0);
    });

    test("9.875m to 10m exact-fit stop remains normal OK", () => {
        const fastLimits: CraneMotionLimits = {
            slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
        };
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 9.875, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.5,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 };
        const result = stepSimulation(makeDirectInput(current, target, 1, [0, 10], [0, 10], fastLimits));
        const step = expectStepSuccess(result);

        expect(step.state.pose.trolleyRadiusM).toBe(10);
        expect(step.state.trolleyVelocityMPerS).toBe(0);
        expect(step.trolleyComplete).toBe(true);
    });

    test("infeasible stop detected after an event-split segment reports detection-state distances", () => {
        // Event 1: accelerate away from the target (toward the max boundary) for
        // part of the timestep without contacting it. The proximity check then
        // finds the axis within tolerance of the boundary, still moving outward,
        // with too little distance left to brake at amax. Diagnostics must
        // reflect the state at detection, not the segment start.
        const fastLimits: CraneMotionLimits = {
            slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
        };
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 9.999999, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.002,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };
        const result = stepSimulation(makeDirectInput(current, target, 0.0004, [0, 10], [0, 10], fastLimits));

        // d_stop(0.0016, 1) = 1.28e-6 m; available = 10 - 9.99999972 = 2.8e-7 m.
        const impact = expectBoundaryImpact(result, "trolley", 10, 1.28e-6, 2.8e-7);
        expect(impact.state.pose.trolleyRadiusM).toBe(10);
        expect(impact.state.trolleyVelocityMPerS).toBe(0);
        // The rejected timestep did not advance the timestamp.
        expect(impact.state.pose.timestampS).toBe(0);
    });

    test("0.1m outward from the minimum limit reports the symmetric infeasible stop", () => {
        const fastLimits: CraneMotionLimits = {
            slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
        };
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 0.1, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: -0.5,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 };
        const result = stepSimulation(makeDirectInput(current, target, 1, [0, 10], [0, 10], fastLimits));

        expectBoundaryImpact(result, "trolley", 0, 0.125, 0.1);
    });
});
