import { describe, expect, test, beforeAll } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { stepSimulation, createSimulationInput, createDefaultState } from "../../src/tower/simulation";
import type { CranePose, CraneSimulationState, SimulationStepInput, SimulationStepOutcome, SimulationStepFailure, SimulationStepSuccess, CraneMotionLimits } from "../../src/tower/simulationTypes";
import type { TowerCraneCatalogue, CraneCatalogueEntry } from "../../src/tower/types";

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

describe("T5 — Rushikesh issues reproduction", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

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

            console.log("=== Issue A: Linear-axis close-target stopping ===");
            console.log("Input: pos=2.7, vel=0, target=2.8, dt=2.0, maxVel=1, maxAccel=1");
            console.log("Output: pos=", step.state.pose.trolleyRadiusM, "vel=", step.state.trolleyVelocityMPerS, "complete=", step.trolleyComplete);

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

            console.log("=== Issue B: Slew close-target stopping ===");
            console.log("Input: pos=0, vel=0, target=0.1 rad, dt=2.0, maxVel=1, maxAccel=1");
            console.log("Output: pos=", step.state.pose.slewRad, "vel=", step.state.slewVelocityRadPerS, "complete=", step.slewComplete);

            expect(step.state.pose.slewRad).toBeCloseTo(0.1, 6);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.0, 6);
            expect(step.slewComplete).toBe(true);
        });
    });

    describe("Issue C: Hand-case exact scenario", () => {
        test("reproduces hand case using public API", () => {
            const defaultState = createDefaultState(0);
            const current: CraneSimulationState = {
                ...defaultState,
                pose: { ...defaultState.pose, trolleyRadiusM: 2.7 },
            };
            const target: CranePose = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            let state = input.current;
            console.log("Step | Time | Slew (rad) | Trolley (m) | Hoist (m) | Slew Vel | Trolley Vel | Hoist Vel");
            for (let i = 1; i <= 10; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                const step = expectStepSuccess(result);
                console.log(`${i.toString().padStart(4)} | ${(i*1.0).toFixed(1).padStart(4)} | ${step.state.pose.slewRad.toFixed(4).padStart(8)} | ${step.state.pose.trolleyRadiusM.toFixed(3).padStart(9)} | ${step.state.pose.hookHeightM.toFixed(3).padStart(7)} | ${step.state.slewVelocityRadPerS.toFixed(4).padStart(8)} | ${step.state.trolleyVelocityMPerS.toFixed(3).padStart(10)} | ${step.state.hoistVelocityMPerS.toFixed(3).padStart(7)}`);
                state = step.state;
            }

            // Verify against hand-case expected values (Section 5)
            expect(state.pose.slewRad).toBeCloseTo(0.6792, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(7.284, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(6.114, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0.0733, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0.5, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0.667, 3);
        });
    });
});