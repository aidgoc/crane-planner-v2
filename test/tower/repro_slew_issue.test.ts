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

describe("T5 — Slew negative-direction deceleration bug (line 674)", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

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

        console.log("=== Slew negative-direction deceleration (timeToStop >= remainingTime) ===");
        console.log("Input: pos=0.02, vel=-0.05, target=0, dt=0.5, maxVel=0.0733, maxAccel=0.05");
        console.log("Output: pos=", step.state.pose.slewRad, "vel=", step.state.slewVelocityRadPerS, "complete=", step.slewComplete);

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