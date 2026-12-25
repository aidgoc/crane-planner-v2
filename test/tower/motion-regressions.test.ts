import { describe, expect, test, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import {
    stepSimulation,
    createSimulationInput,
    createDefaultState,
    getHookHeightRangeFromCatalogue,
} from "../../src/tower/simulation";
import { formatT5HandCaseTable, generateT5HandCaseRows } from "./hand-case-fixture";
import type {
    CranePose,
    CraneSimulationState,
    SimulationStepInput,
    SimulationStepOutcome,
    SimulationStepFailure,
    SimulationStepSuccess,
    SimulationBoundaryImpactFailure,
    CraneMotionLimits,
} from "../../src/tower/simulationTypes";
import type { TowerCraneCatalogue, CraneCatalogueEntry } from "../../src/tower/types";

/* ------------------------------------------------------------------ */
/* Shared helpers (deduplicated across the four original repro files) */
/* ------------------------------------------------------------------ */

function loadValidatedCatalogue(): TowerCraneCatalogue {
    const result = loadTowerCatalogue();
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(`Catalogue validation failed: ${JSON.stringify(result.errors)}`);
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

function makeDirectInput(
    current: CraneSimulationState,
    target: CranePose,
    dt: number,
    limits: CraneMotionLimits,
    trolleyRangeM: Readonly<[number, number]>,
    hookHeightRangeM: Readonly<[number, number]>
): SimulationStepInput {
    return {
        current,
        target,
        dt,
        limits,
        trolleyRangeM,
        hookHeightRangeM,
    };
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
    return result;
}

/* ------------------------------------------------------------------ */
/* Abhishek's original regressions                                    */
/* ------------------------------------------------------------------ */

describe("T5 — Abhishek issues reproduction", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    describe("Issue E: Short target with default limits", () => {
        test("Trolley 10m -> 10.1m, dt=0.5s should move toward target", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 10.1, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // dt=0.5, triangular time = 2*sqrt(0.1/0.3) = 1.15s > 0.5s, won't complete
            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeGreaterThan(10);
            expect(step.state.pose.trolleyRadiusM).toBeLessThan(10.1);
            expect(step.state.trolleyVelocityMPerS).toBeGreaterThan(0);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(0.5 + 1e-10);
        });

        test("Trolley 10m -> 10.1m, dt=1.0s brakes at the in-step switching point", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 10.1, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // The rest-to-rest profile takes about 1.155s, so this timestep
            // ends during braking. It must not consume the whole step as
            // acceleration or cross the target with residual speed.
            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(10.096410161513775, 10);
            expect(step.state.pose.trolleyRadiusM).toBeLessThan(10.1);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0464101615137755, 10);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(0.5 + 1e-10);
        });

        test("Slew 0 -> 0.1 rad, dt=0.5s should move toward target", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeGreaterThan(0);
            expect(step.state.pose.slewRad).toBeLessThan(0.1);
            expect(step.state.slewVelocityRadPerS).toBeGreaterThan(0);
        });

        test("Slew 0 -> 0.1 rad, dt=1.0s should move toward target", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // dt=1.0, triangular time = 2*sqrt(0.1/0.05) = 2.83s > 1.0s
            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeGreaterThan(0);
            expect(step.state.pose.slewRad).toBeLessThan(0.1);
        });
    });

    describe("Issue F: Travel boundary cases", () => {
        test("Trolley at 27.73m, target 27.55m, dt=2s should complete (triangular time ~1.55s < 2s)", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 27.73, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 27.55, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Distance = 0.18, triangular time = 2*sqrt(0.18/0.3) = 1.55s < 2.0s, should complete
            expect(step.trolleyComplete).toBe(true);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(27.55, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0, 3);
        });

        test("Hoist at 32.2m, target 32.04m, dt=5.5s should complete (triangular time ~1.26s < 5.5s)", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 32.2, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 32.04, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 5.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Distance = 0.16, triangular time = 2*sqrt(0.16/0.4) = 1.26s < 5.5s, should complete
            expect(step.hoistComplete).toBe(true);
            expect(step.state.pose.hookHeightM).toBeCloseTo(32.04, 3);
            expect(step.state.hoistVelocityMPerS).toBeCloseTo(0, 3);
        });
    });

    describe("Issue I: Travel-boundary residual velocity regression", () => {
        function runAxisToComplete(
            input: SimulationStepInput,
            axis: "trolley" | "hoist",
            maxSteps = 5000,
        ): { complete: boolean; state: CraneSimulationState; steps: number } {
            let state = input.current;
            for (let i = 1; i <= maxSteps; i++) {
                const result = stepSimulation({ ...input, current: state });
                const step = expectStepSuccess(result);
                state = step.state;
                if (axis === "trolley" ? step.trolleyComplete : step.hoistComplete) {
                    return { complete: true, state, steps: i };
                }
            }
            return { complete: false, state, steps: maxSteps };
        }

        test("Trolley 10m -> 2.7m min boundary, dt=0.5s completes at rest without INVALID", () => {
            // Regression: residual velocity ~-1.02e-8 m/s at a feasible travel-boundary
            // stop was misreported as an integration failure because the rest check used
            // a machine-epsilon threshold (~1e-15 m/s).
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
            const limits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };
            const input = makeDirectInput(current, target, 0.5, limits, [2.7, 30], [0, 43.1]);

            const { complete, state, steps } = runAxisToComplete(input, "trolley");
            expect(complete).toBe(true);
            expect(steps).toBeLessThanOrEqual(500);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(2.7, 6);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 6);
        });

        test("Trolley 10m -> 2.7m min boundary, dt=1.0s completes at rest without INVALID", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
            const limits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 0.5, maxAcceleration: 0.3, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };
            const input = makeDirectInput(current, target, 1.0, limits, [2.7, 30], [0, 43.1]);

            const { complete, state, steps } = runAxisToComplete(input, "trolley");
            expect(complete).toBe(true);
            expect(steps).toBeLessThanOrEqual(500);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(2.7, 6);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 6);
        });

        test("Hoist 40.96m -> 60m max boundary, dt=0.02s completes at rest without INVALID", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 40.96, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 60, timestampS: 0 };
            const limits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };
            const input = makeDirectInput(current, target, 0.02, limits, [2.7, 30], [0, 60]);

            const { complete, state, steps } = runAxisToComplete(input, "hoist");
            expect(complete).toBe(true);
            expect(steps).toBeLessThanOrEqual(5000);
            expect(state.pose.hookHeightM).toBeCloseTo(60, 6);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0, 6);
        });
    });

    describe("Issue D: Full MCT 88 hand case convergence", () => {
        test("Full MCT 88 hand case converges and completes all axes", () => {
            const defaultState = createDefaultState(0);
            const current: CraneSimulationState = {
                ...defaultState,
                pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
            };
            const target: CranePose = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            let state = input.current;
            let slewComplete = false, trolleyComplete = false, hoistComplete = false;
            const maxSteps = 200;

            for (let i = 1; i <= maxSteps; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                const step = expectStepSuccess(result);

                state = step.state;
                slewComplete = step.slewComplete;
                trolleyComplete = step.trolleyComplete;
                hoistComplete = step.hoistComplete;

                if (slewComplete && trolleyComplete && hoistComplete) {
                    break;
                }

                if (i === maxSteps) {
                }
            }

            expect(slewComplete).toBe(true);
            expect(trolleyComplete).toBe(true);
            expect(hoistComplete).toBe(true);
            expect(state.pose.slewRad).toBeCloseTo(Math.PI/2, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(20, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(30, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0, 3);
        });

        test("Full MCT 88 hand case converges at dt=0.1", () => {
            const defaultState = createDefaultState(0);
            const current: CraneSimulationState = {
                ...defaultState,
                pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
            };
            const target: CranePose = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.1, 30);
            const input = expectInputSuccess(inputResult);

            let state = input.current;
            let slewComplete = false, trolleyComplete = false, hoistComplete = false;
            const maxSteps = 500;

            for (let i = 1; i <= maxSteps; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                const step = expectStepSuccess(result);

                state = step.state;
                slewComplete = step.slewComplete;
                trolleyComplete = step.trolleyComplete;
                hoistComplete = step.hoistComplete;

                if (slewComplete && trolleyComplete && hoistComplete) break;
            }

            expect(slewComplete).toBe(true);
            expect(trolleyComplete).toBe(true);
            expect(hoistComplete).toBe(true);
            expect(state.pose.slewRad).toBeCloseTo(Math.PI/2, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(20, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(30, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0, 3);
        });

        test("Full MCT 88 hand case converges at dt=0.5", () => {
            const defaultState = createDefaultState(0);
            const current: CraneSimulationState = {
                ...defaultState,
                pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
            };
            const target: CranePose = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
            const input = expectInputSuccess(inputResult);

            let state = input.current;
            let slewComplete = false, trolleyComplete = false, hoistComplete = false;
            const maxSteps = 300;

            for (let i = 1; i <= maxSteps; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                const step = expectStepSuccess(result);

                state = step.state;
                slewComplete = step.slewComplete;
                trolleyComplete = step.trolleyComplete;
                hoistComplete = step.hoistComplete;

                if (slewComplete && trolleyComplete && hoistComplete) break;
            }

            expect(slewComplete).toBe(true);
            expect(trolleyComplete).toBe(true);
            expect(hoistComplete).toBe(true);
            expect(state.pose.slewRad).toBeCloseTo(Math.PI/2, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(20, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(30, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0, 3);
        });

        test("Full MCT 88 hand case converges at dt=2.0", () => {
            const defaultState = createDefaultState(0);
            const current: CraneSimulationState = {
                ...defaultState,
                pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
            };
            const target: CranePose = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            let state = input.current;
            let slewComplete = false, trolleyComplete = false, hoistComplete = false;
            const maxSteps = 200;

            for (let i = 1; i <= maxSteps; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                const step = expectStepSuccess(result);

                state = step.state;
                slewComplete = step.slewComplete;
                trolleyComplete = step.trolleyComplete;
                hoistComplete = step.hoistComplete;

                if (slewComplete && trolleyComplete && hoistComplete) break;
            }

            expect(slewComplete).toBe(true);
            expect(trolleyComplete).toBe(true);
            expect(hoistComplete).toBe(true);
            expect(state.pose.slewRad).toBeCloseTo(Math.PI/2, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(20, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(30, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0, 3);
        });
    });

    describe("Issue G: Boundary impact failure after integration", () => {
        test("infeasible stop returns boundary impact instead of OK or INVALID", () => {
            // Test that the integrator handles boundary correctly without producing
            // a state that fails the post-integration boundary validation
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 29.9, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // Moving toward max boundary
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);

            expect(result.status).toBe("BOUNDARY_IMPACT");
            if (result.status === "BOUNDARY_IMPACT") {
                expect(result.axis).toBe("trolley");
                expect(result.boundaryPositionM).toBe(30);
                expect(result.requiredStoppingDistanceM).toBeCloseTo((0.5 * 0.5) / (2 * 0.3), 12);
                expect(result.availableStoppingDistanceM).toBeCloseTo(0.1, 12);
                expect(result.state.pose.trolleyRadiusM).toBe(30);
                expect(result.state.trolleyVelocityMPerS).toBe(0);
            }
        });
    });

    describe("Issue H: Randomized invalid states investigation", () => {
        test("Multiple random valid steps should not produce INVALID", () => {
            // Run many steps with varying parameters to check for spurious INVALID
            // Deterministic seeded generator for reproducible execution.
            let rngSeed = 246801357;
            function rng(): number {
                rngSeed = (rngSeed * 1664525 + 1013904223) % 4294967296;
                return rngSeed / 4294967296;
            }
            function rngRange(min: number, max: number): number {
                return min + rng() * (max - min);
            }
            const customLimits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };

            let invalidCount = 0;
            let boundaryImpactCount = 0;
            let validCount = 0;

            for (let i = 0; i < 1000; i++) {
                // Random initial position within [0, 10]
                const pos = rngRange(0, 10);
                // Random target within [0, 10]
                const targetPos = rngRange(0, 10);
                // Random velocity within [-1, 1]
                const vel = (rng() - 0.5) * 2;
                // Random dt within [0.1, 2.0]
                const dt = 0.1 + rng() * 1.9;

                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: pos, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: vel,
                    hoistVelocityMPerS: 0,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: targetPos, hookHeightM: 0, timestampS: 0 };

                const input = makeDirectInput(current, target, dt, customLimits, [0, 10], [0, 10]);

                const result = stepSimulation(input);
                if (result.status === "INVALID") {
                    invalidCount++;
                } else if (result.status === "BOUNDARY_IMPACT") {
                    boundaryImpactCount++;
                    expect(result.issue).toBe("infeasible-stop");
                    expect(result.requiredStoppingDistanceM).toBeGreaterThan(result.availableStoppingDistanceM);
                    if (result.axis === "trolley") {
                        expect(result.state.pose.trolleyRadiusM).toBe(result.boundaryPositionM);
                        expect(result.state.trolleyVelocityMPerS).toBe(0);
                    } else {
                        expect(result.state.pose.hookHeightM).toBe(result.boundaryPositionM);
                        expect(result.state.hoistVelocityMPerS).toBe(0);
                    }
                } else {
                    validCount++;
                }
            }

            // All inputs are valid. Infeasible boundary stops have their own
            // failure status and must not be counted as normal successful moves.
            expect(invalidCount).toBe(0);
            expect(validCount + boundaryImpactCount).toBe(1000);
            expect(boundaryImpactCount).toBeGreaterThan(0);
        });
    });

    describe("Issue 3: Jib-aware hook-height limits", () => {
        let mct85f5: CraneCatalogueEntry;

        test.beforeAll(() => {
            mct85f5 = findCrane(catalogue, "potain-mct-85-f5");
        });

        test("MCT 88 without jib-specific data falls back to general heightUnderHookM", () => {
            const result = getHookHeightRangeFromCatalogue(mct88);
            expect(result).not.toBeNull();
            if (result) {
                expect(result[0]).toBe(0);
                expect(result[1]).toBe(43.1);
            }
        });

        test("MCT 88 with jibM also falls back to general heightUnderHookM", () => {
            const result = getHookHeightRangeFromCatalogue(mct88, 30);
            expect(result).not.toBeNull();
            if (result) {
                expect(result[0]).toBe(0);
                expect(result[1]).toBe(43.1);
            }
        });

        test("MCT 85 F5 with jib 30m returns jib-specific range [0, 41.6]", () => {
            const result = getHookHeightRangeFromCatalogue(mct85f5, 30);
            expect(result).not.toBeNull();
            if (result) {
                expect(result[0]).toBe(0);
                expect(result[1]).toBe(41.6);
            }
        });

        test("MCT 85 F5 with jib 50m returns jib-specific range [0, 40.1]", () => {
            const result = getHookHeightRangeFromCatalogue(mct85f5, 50);
            expect(result).not.toBeNull();
            if (result) {
                expect(result[0]).toBe(0);
                expect(result[1]).toBe(40.1);
            }
        });

        test("MCT 85 F5 with jib outside jib-specific ranges returns null", () => {
            // MCT 85 F5 has jib-specific ranges 20-40m and 45-52m
            // Jib 42m falls between them → no matching range
            const result = getHookHeightRangeFromCatalogue(mct85f5, 42);
            expect(result).toBeNull();
        });
    });
});

/* ------------------------------------------------------------------ */
/* Rushikesh's original regressions                                   */
/* ------------------------------------------------------------------ */

describe("T5 — Rushikesh issues reproduction", () => {
    describe("Issue A: Linear-axis close-target stopping", () => {
        test("trolley from 2.7 to 2.8 with dt=2s, maxVel=1, maxAccel=1 should complete", () => {
            // Using MCT 88 valid range [2.7, 30], start at 2.7, target 2.8 (0.1m away)
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.8, hookHeightM: 0, timestampS: 0 };

            const customLimits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };

            const input = makeDirectInput(current, target, 2.0, customLimits, [2.7, 30], [0, 43.1]);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(2.8, 6);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 6);
            expect(step.trolleyComplete).toBe(true);
        });
    });

    describe("Issue B: Slew close-target stopping", () => {
        test("slew from 0 to 0.1 rad with dt=2s, maxVel=1, maxAccel=1 should complete", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const customLimits: CraneMotionLimits = {
                slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
                hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative", basis: "test" } },
            };

            const input = makeDirectInput(current, target, 2.0, customLimits, [2.7, 30], [0, 43.1]);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.state.pose.slewRad).toBeCloseTo(0.1, 6);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.0, 6);
            expect(step.slewComplete).toBe(true);
        });
    });

    describe("Issue C: Hand-case exact scenario", () => {
        test("all eleven Section 5 rows match public stepSimulation output", () => {
            const actualRows = generateT5HandCaseRows();
            const markdown = readFileSync(resolve(process.cwd(), "test/tower/simulation-hand-case.md"), "utf8");
            const sectionStart = markdown.indexOf("## 5. Summary Table");
            const sectionEnd = markdown.indexOf("### Convergence at Other Timesteps", sectionStart);
            expect(sectionStart, "Section 5 heading must exist").toBeGreaterThanOrEqual(0);
            expect(sectionEnd, "convergence subsection must follow the summary table").toBeGreaterThan(sectionStart);

            const tableLines = markdown
                .slice(sectionStart, sectionEnd)
                .split(/\r?\n/)
                .filter((line) => line.startsWith("|"));
            expect(tableLines).toHaveLength(13); // header, separator, and rows 0–10
            expect(actualRows).toHaveLength(11);
            if (tableLines.length !== 13 || actualRows.length !== 11) {
                throw new Error("Section 5 must contain a header, separator, and exactly eleven data rows.");
            }

            const headerLine = tableLines[0];
            const separatorLine = tableLines[1];
            const generatedLines = formatT5HandCaseTable(actualRows).split("\n");
            if (headerLine === undefined || separatorLine === undefined) {
                throw new Error("Section 5 is missing its table header or separator.");
            }
            expect(generatedLines).toHaveLength(tableLines.length);
            expect(generatedLines[0], "hand-case table header/column order").toBe(headerLine);
            expect(generatedLines[1], "hand-case table separator").toBe(separatorLine);

            const expectedHeader = headerLine.split("|").slice(1, -1).map((cell) => cell.trim());
            const expectedRows = tableLines.slice(2).map((line) =>
                line.split("|").slice(1, -1).map((cell) => cell.trim()),
            );
            const fields: ReadonlyArray<keyof (typeof actualRows)[number]> = [
                "step",
                "timeS",
                "slewRad",
                "trolleyRadiusM",
                "hookHeightM",
                "slewVelocityRadPerS",
                "trolleyVelocityMPerS",
                "hoistVelocityMPerS",
            ];
            expect(expectedHeader).toHaveLength(fields.length);

            for (let rowIndex = 0; rowIndex < actualRows.length; rowIndex++) {
                const actualRow = actualRows[rowIndex];
                const expectedCells = expectedRows[rowIndex];
                const generatedLine = generatedLines[rowIndex + 2];
                if (actualRow === undefined || expectedCells === undefined || generatedLine === undefined) {
                    throw new Error(`Missing hand-case data for row ${rowIndex}.`);
                }
                const generatedCells = generatedLine.split("|").slice(1, -1).map((cell) => cell.trim());
                expect(expectedCells, `hand-case row ${rowIndex} column count`).toHaveLength(fields.length);
                expect(generatedCells, `generated hand-case row ${rowIndex} column count`).toHaveLength(fields.length);
                if (expectedCells.length !== fields.length || generatedCells.length !== fields.length) {
                    throw new Error(`Hand-case row ${rowIndex} must contain ${fields.length} fields.`);
                }
                for (let columnIndex = 0; columnIndex < fields.length; columnIndex++) {
                    const field = fields[columnIndex];
                    const expectedCell = expectedCells[columnIndex];
                    const generatedCell = generatedCells[columnIndex];
                    const fieldName = expectedHeader[columnIndex];
                    if (field === undefined || expectedCell === undefined || generatedCell === undefined || fieldName === undefined) {
                        throw new Error(`Missing hand-case field ${columnIndex} in row ${rowIndex}.`);
                    }
                    const expected = Number(expectedCell);
                    const actual = actualRow[field];
                    const fractionalDigits = expectedCell.split(".")[1]?.length ?? 0;
                    const tolerance = columnIndex === 0
                        ? 0
                        : 0.5 * (10 ** -fractionalDigits) + 1e-12;
                    expect(
                        Math.abs(actual - expected),
                        `hand-case row ${rowIndex}, field "${fieldName}" ` +
                        `(API=${actual}, table=${expected}, tolerance=${tolerance})`,
                    ).toBeLessThanOrEqual(tolerance);
                    expect(
                        generatedCell,
                        `hand-case row ${rowIndex}, field "${fieldName}" formatted value`,
                    ).toBe(expectedCell);
                }
            }
        });
    });
});

/* ------------------------------------------------------------------ */
/* New motion and boundary regressions                                */
/* ------------------------------------------------------------------ */

describe("T5 — New motion and boundary regressions", () => {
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
            test("should clamp position and zero velocity at min boundary with outward velocity", () => {
                // Reviewer reproduction:
                // Initial trolley radius: 2.7 m (minimum)
                // Initial trolley velocity: -0.5 m/s (outward, negative)
                // Target radius: 5 m (inward)
                // Timestep: 0.5 s
                // Crane at minimum boundary moving outward brakes and stops at boundary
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

                expectBoundaryImpact(result, "trolley", 2.7, (0.5 * 0.5) / (2 * 0.3), 0);
            });
        });

        describe("Trolley at maximum radius with outward velocity", () => {
            test("should clamp position and zero velocity at max boundary with outward velocity", () => {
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

                expectBoundaryImpact(result, "trolley", 30, (0.5 * 0.5) / (2 * 0.3), 0);
            });
        });

        describe("Hoist at minimum height with outward velocity", () => {
            test("should clamp position and zero velocity at min boundary with outward velocity", () => {
                // Hoist at min height (0m), moving down (-0.667 m/s), target further up
                const current: CraneSimulationState = {
                    pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                    slewVelocityRadPerS: 0,
                    trolleyVelocityMPerS: 0,
                    hoistVelocityMPerS: -0.667,
                };
                const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 5, timestampS: 0 };

                const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
                const input = expectInputSuccess(inputResult);

                const result = stepSimulation(input);

                expectBoundaryImpact(result, "hoist", 0, (0.667 * 0.667) / (2 * 0.4), 0);
            });
        });

        describe("Hoist at maximum height with outward velocity", () => {
            test("should clamp position and zero velocity at max boundary with outward velocity", () => {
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

                expectBoundaryImpact(result, "hoist", 43.1, (0.667 * 0.667) / (2 * 0.4), 0);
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

                const step = expectStepSuccess(result);
                expect(step.state.pose.hookHeightM).toBeLessThan(43.1);
                expect(step.state.hoistVelocityMPerS).toBeLessThan(0);
                expect(Math.abs(step.state.hoistVelocityMPerS - (-0.667)) / 0.5).toBeLessThanOrEqual(0.4 + 1e-10);
            });
        });
    });
});

/* ------------------------------------------------------------------ */
/* Slew convergence and wrapping regressions                          */
/* ------------------------------------------------------------------ */

describe("T5 — Slew convergence and wrapping regressions", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    describe("T5 — Slew negative-direction deceleration bug (line 674)", () => {
        test("slew deceleration should not increase velocity magnitude when timeToStop >= remainingTime", () => {
            // Trigger the branch at line 672-711 where timeToStop >= remainingTime
            // We need: mustDecelerateNow = true AND timeToStop >= remainingTime
            // With vel = -0.05, maxAccel = 0.05: timeToStop = 1.0s
            // So use dt < 1.0s, e.g., dt = 0.5s
            // Distance to target should be <= stopDist to trigger mustDecelerateNow
            // stopDist = 0.05²/(2*0.05) = 0.025 rad
            // Use pos = 0.02, target = 0, so dist = 0.02 <= 0.025

            const current: CraneSimulationState = {
            pose: { slewRad: 0.02, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: -0.05, // Moving CCW toward target at 0
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
        const dt = 0.5; // Less than timeToStop (1.0s)

        const inputResult = createSimulationInput(mct88, current, target, dt, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        const maxVel = 0.0733;
        const maxAccel = 0.05;

        // Physics check:
        // vel = -0.05, dir = -1 (target < pos)
        // Bug at line 674: decel = -maxAccel * sign(vel) * dir = -0.05 * (-1) * (-1) = -0.05
        // This accelerates in the SAME direction as velocity (negative), increasing magnitude!
        // newVel = -0.05 + (-0.05) * 0.5 = -0.075  <-- EXCEEDS MAX VELOCITY!
        //
        // Correct: decel = -maxAccel * sign(vel) = -0.05 * (-1) = +0.05
        // newVel = -0.05 + 0.05 * 0.5 = -0.025 (magnitude decreases)

        // Velocity should not exceed max
        expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(maxVel + 1e-10);
        // Acceleration constraint
        expect(Math.abs(step.state.slewVelocityRadPerS - (-0.05)) / dt).toBeLessThanOrEqual(maxAccel + 1e-10);
        // Velocity magnitude should DECREASE during braking (not increase)
        expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(0.05 + 1e-10);
        expect(step.slewComplete).toBe(false);
        });
    });
});
