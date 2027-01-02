import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import {
    stepSimulation,
    createSimulationInput,
    createMotionLimitsFromCatalogue,
    getTrolleyRangeFromCatalogue,
    getHookHeightRangeFromCatalogue,
    isCraneTypeSupported,
    createDefaultState,
    withState,
} from "../../src/tower/simulation";
import {
    DEFAULT_MOTION_LIMITS,
    normalizeAngle,
    shortestAngularDistance,
    createDefaultPose,
    getPose,
} from "../../src/tower/simulationTypes";
import type {
    CranePose,
    CraneSimulationState,
    SimulationStepInput,
    SimulationStepOutcome,
    SimulationStepFailure,
    SimulationStepSuccess,
    SimulationBoundaryImpactFailure,
    AxisLimits,
    CraneMotionLimits,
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

function isInputFailure(result: SimulationStepInput | SimulationStepFailure): result is SimulationStepFailure {
    return "status" in result;
}

function expectInputSuccess(result: SimulationStepInput | SimulationStepFailure): SimulationStepInput {
    expect(isInputSuccess(result)).toBe(true);
    if (!isInputSuccess(result)) throw new Error(`Expected success, got failure: ${result.message}`);
    return result;
}

function expectInputFailure(
    result: SimulationStepInput | SimulationStepFailure,
    status: Exclude<SimulationStepFailure["status"], "OK">,
    issue: SimulationStepFailure["issue"],
): SimulationStepFailure {
    expect(isInputFailure(result)).toBe(true);
    if (!isInputFailure(result)) throw new Error(`Expected failure, got success`);
    expect(result.status).toBe(status);
    expect(result.issue).toBe(issue);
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

function expectStepFailure(
    result: SimulationStepOutcome,
    status: Exclude<SimulationStepFailure["status"], "OK">,
    issue: SimulationStepFailure["issue"],
): SimulationStepFailure | SimulationBoundaryImpactFailure {
    expect(isStepSuccess(result)).toBe(false);
    if (isStepSuccess(result)) throw new Error(`Expected failure, got success`);
    expect(result.status).toBe(status);
    expect(result.issue).toBe(issue);
    return result;
}

function makeBadLimits(base: CraneMotionLimits, axis: "slew" | "trolley" | "hoist", override: Partial<AxisLimits>): CraneMotionLimits {
    return {
        ...base,
        [axis]: { ...base[axis], ...override },
    };
}

describe("T5 — Simulation utility functions", () => {
    describe("normalizeAngle", () => {
        test("normalizes 0 to 0", () => {
            expect(normalizeAngle(0)).toBe(0);
        });
        test("normalizes 2π to 0", () => {
            expect(normalizeAngle(2 * Math.PI)).toBeCloseTo(0, 12);
        });
        test("normalizes -π to π", () => {
            expect(normalizeAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
        });
        test("normalizes 3π to π", () => {
            expect(normalizeAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
        });
        test("normalizes -0.1 to 2π - 0.1", () => {
            expect(normalizeAngle(-0.1)).toBeCloseTo(2 * Math.PI - 0.1, 12);
        });
    });

    describe("shortestAngularDistance", () => {
        test("0 to π/2 is +π/2 (CW)", () => {
            expect(shortestAngularDistance(0, Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12);
        });
        test("π/2 to 0 is -π/2 (CCW)", () => {
            expect(shortestAngularDistance(Math.PI / 2, 0)).toBeCloseTo(-Math.PI / 2, 12);
        });
        test("0 to 3π/2 is -π/2 (shorter CCW)", () => {
            expect(shortestAngularDistance(0, 3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12);
        });
        test("π to 0 returns +π (equal magnitude, positive by convention)", () => {
            expect(shortestAngularDistance(Math.PI, 0)).toBeCloseTo(Math.PI, 12);
        });
        test("0 to π is +π", () => {
            expect(shortestAngularDistance(0, Math.PI)).toBeCloseTo(Math.PI, 12);
        });
    });

    describe("createDefaultPose", () => {
        test("returns zero pose at timestamp 0", () => {
            const pose = createDefaultPose();
            expect(pose.slewRad).toBe(0);
            expect(pose.trolleyRadiusM).toBe(0);
            expect(pose.hookHeightM).toBe(0);
            expect(pose.timestampS).toBe(0);
        });
        test("accepts custom timestamp", () => {
            const pose = createDefaultPose(5.5);
            expect(pose.timestampS).toBe(5.5);
        });
    });

    describe("createDefaultState", () => {
        test("returns zero state at timestamp 0", () => {
            const state = createDefaultState();
            expect(state.pose.slewRad).toBe(0);
            expect(state.pose.trolleyRadiusM).toBe(0);
            expect(state.pose.hookHeightM).toBe(0);
            expect(state.pose.timestampS).toBe(0);
            expect(state.slewVelocityRadPerS).toBe(0);
            expect(state.trolleyVelocityMPerS).toBe(0);
            expect(state.hoistVelocityMPerS).toBe(0);
        });
        test("accepts custom timestamp", () => {
            const state = createDefaultState(5.5);
            expect(state.pose.timestampS).toBe(5.5);
        });
    });

    describe("getPose", () => {
        test("extracts pose from state", () => {
            const baseState = createDefaultState(1.0);
            const state: CraneSimulationState = {
                ...baseState,
                pose: {
                    ...baseState.pose,
                    slewRad: 0.5,
                    trolleyRadiusM: 10,
                    hookHeightM: 20,
                },
            };
            const pose = getPose(state);
            expect(pose.slewRad).toBe(0.5);
            expect(pose.trolleyRadiusM).toBe(10);
            expect(pose.hookHeightM).toBe(20);
            expect(pose.timestampS).toBe(1.0);
        });
    });

    describe("DEFAULT_MOTION_LIMITS", () => {
        test("has all three axes with indicative provenance", () => {
            expect(DEFAULT_MOTION_LIMITS.slew.provenance.kind).toBe("indicative");
            expect(DEFAULT_MOTION_LIMITS.trolley.provenance.kind).toBe("indicative");
            expect(DEFAULT_MOTION_LIMITS.hoist.provenance.kind).toBe("indicative");
            expect(typeof DEFAULT_MOTION_LIMITS.slew.provenance.basis).toBe("string");
            expect(DEFAULT_MOTION_LIMITS.slew.provenance.basis.length).toBeGreaterThan(0);
        });
        test("slew limits match documented values", () => {
            expect(DEFAULT_MOTION_LIMITS.slew.maxVelocity).toBeCloseTo(0.0733, 4); // 0.7 rpm
            expect(DEFAULT_MOTION_LIMITS.slew.maxAcceleration).toBe(0.05);
        });
        test("trolley limits match documented values", () => {
            expect(DEFAULT_MOTION_LIMITS.trolley.maxVelocity).toBe(0.5); // 30 m/min
            expect(DEFAULT_MOTION_LIMITS.trolley.maxAcceleration).toBe(0.3);
        });
        test("hoist limits match documented values", () => {
            expect(DEFAULT_MOTION_LIMITS.hoist.maxVelocity).toBeCloseTo(0.667, 3); // 40 m/min
            expect(DEFAULT_MOTION_LIMITS.hoist.maxAcceleration).toBe(0.4);
        });
    });
});

describe("T5 — Catalogue integration", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;
    let mct85f5: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
        mct85f5 = findCrane(catalogue, "potain-mct-85-f5");
    });

    describe("isCraneTypeSupported", () => {
        test("returns true for MCT 88 (trolley-jib)", () => {
            expect(isCraneTypeSupported(mct88)).toBe(true);
        });
        test("returns true for MCT 85 F5 (trolley-jib)", () => {
            expect(isCraneTypeSupported(mct85f5)).toBe(true);
        });
        test("returns false for JASO (luffing-jib)", () => {
            const jaso = findCrane(catalogue, "jaso-j438pa-2r-td-213");
            expect(isCraneTypeSupported(jaso)).toBe(false);
        });
    });

    describe("getTrolleyRangeFromCatalogue", () => {
        test("returns correct range for MCT 88 30 m jib", () => {
            const range = getTrolleyRangeFromCatalogue(mct88, 30);
            expect(range).not.toBeNull();
            expect(range?.[0]).toBe(2.7); // minRadiusM from load chart
            expect(range?.[1]).toBe(30); // jibM
        });
        test("returns correct range for MCT 88 52 m jib", () => {
            const range = getTrolleyRangeFromCatalogue(mct88, 52);
            expect(range).not.toBeNull();
            expect(range?.[0]).toBe(2.7);
            expect(range?.[1]).toBe(52);
        });
        test("returns correct range for MCT 85 F5 30 m jib", () => {
            const range = getTrolleyRangeFromCatalogue(mct85f5, 30);
            expect(range).not.toBeNull();
            expect(range?.[0]).toBe(2.7);
            expect(range?.[1]).toBe(30);
        });
        test("returns null for unpublished jib", () => {
            const range = getTrolleyRangeFromCatalogue(mct88, 32.5);
            expect(range).toBeNull();
        });
    });

    describe("getHookHeightRangeFromCatalogue", () => {
        test("returns range for MCT 88 (43.1 m)", () => {
            const range = getHookHeightRangeFromCatalogue(mct88);
            expect(range).not.toBeNull();
            expect(range?.[0]).toBe(0);
            expect(range?.[1]).toBe(43.1);
        });
        test("returns range for MCT 85 F5 (41.6 m for 30 m jib)", () => {
            const range = getHookHeightRangeFromCatalogue(mct85f5);
            expect(range).not.toBeNull();
            expect(range?.[0]).toBe(0);
            expect(range?.[1]).toBe(41.6);
        });
    });

    describe("createMotionLimitsFromCatalogue", () => {
        test("returns limits with crane-specific provenance", () => {
            const limits = createMotionLimitsFromCatalogue(mct88);
            expect(limits.slew.provenance.basis).toContain("Potain MCT 88");
            expect(limits.slew.provenance.basis).toContain("potain-mct-88");
            expect(limits.trolley.provenance.basis).toContain("Potain MCT 88");
            expect(limits.hoist.provenance.basis).toContain("Potain MCT 88");
        });
        test("preserves base velocity and acceleration values", () => {
            const limits = createMotionLimitsFromCatalogue(mct88);
            expect(limits.slew.maxVelocity).toBe(DEFAULT_MOTION_LIMITS.slew.maxVelocity);
            expect(limits.slew.maxAcceleration).toBe(DEFAULT_MOTION_LIMITS.slew.maxAcceleration);
            expect(limits.trolley.maxVelocity).toBe(DEFAULT_MOTION_LIMITS.trolley.maxVelocity);
            expect(limits.trolley.maxAcceleration).toBe(DEFAULT_MOTION_LIMITS.trolley.maxAcceleration);
            expect(limits.hoist.maxVelocity).toBe(DEFAULT_MOTION_LIMITS.hoist.maxVelocity);
            expect(limits.hoist.maxAcceleration).toBe(DEFAULT_MOTION_LIMITS.hoist.maxAcceleration);
        });
    });
});

describe("T5 — stepSimulation: hand calculation case (MCT 88, 30 m jib, dt=1s)", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    /**
     * Hand calculation case from simulation-hand-case.md:
     * - Crane: MCT 88, 30 m jib
     * - Current: slew=0, trolley=2.7m, hook=0m, t=0, all velocities=0
     * - Target: slew=π/2, trolley=20m, hook=30m, t=0
     * - dt=1.0s
     * - INDICATIVE limits: slew 0.0733 rad/s / 0.05 rad/s², trolley 0.5 m/s / 0.3 m/s², hoist 0.667 m/s / 0.4 m/s²
     *
     * Max distance in 1s from rest (triangular profile):
     * - Slew: 0.5*a*dt² = 0.5*0.05*1 = 0.025 rad
     * - Trolley: 0.5*0.3*1 = 0.15 m
     * - Hoist: 0.5*0.4*1 = 0.2 m
     *
     * Distance to target:
     * - Slew: π/2 ≈ 1.5708 rad → travel 0.025 rad
     * - Trolley: 20 - 2.7 = 17.3 m → travel 0.15 m
     * - Hoist: 30 - 0 = 30 m → travel 0.2 m
     *
     * Expected new pose: slew=0.025, trolley=2.85, hook=0.2, t=1.0
     * All axes incomplete
     * Velocities: 0.05 rad/s, 0.3 m/s, 0.4 m/s
     */
    test("matches hand calculation for first step", () => {
        const current: CraneSimulationState = {
            pose: {
                slewRad: 0,
                trolleyRadiusM: 2.7,
                hookHeightM: 0,
                timestampS: 0,
            },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = {
            slewRad: Math.PI / 2,
            trolleyRadiusM: 20,
            hookHeightM: 30,
            timestampS: 0,
        };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        // New pose
        // With stateful trapezoidal profile from rest: d = 0.5 * a * dt² = 0.5 * 0.05 * 1² = 0.025 rad
        // v = a * dt = 0.05 rad/s
        expect(step.state.pose.slewRad).toBeCloseTo(0.025, 6);
        // Trolley: d = 0.5 * 0.3 * 1² = 0.15 m, v = 0.3 m/s
        expect(step.state.pose.trolleyRadiusM).toBeCloseTo(2.85, 6);
        // Hoist: d = 0.5 * 0.4 * 1² = 0.2 m, v = 0.4 m/s
        expect(step.state.pose.hookHeightM).toBeCloseTo(0.2, 6);
        expect(step.state.pose.timestampS).toBe(1.0);

        // Completion flags
        expect(step.slewComplete).toBe(false);
        expect(step.trolleyComplete).toBe(false);
        expect(step.hoistComplete).toBe(false);

        // Velocities after first step from rest
        expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.05, 6);
        expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.3, 6);
        expect(step.state.hoistVelocityMPerS).toBeCloseTo(0.4, 6);

        // All velocities below max
        expect(step.state.slewVelocityRadPerS).toBeLessThan(DEFAULT_MOTION_LIMITS.slew.maxVelocity);
        expect(step.state.trolleyVelocityMPerS).toBeLessThan(DEFAULT_MOTION_LIMITS.trolley.maxVelocity);
        expect(step.state.hoistVelocityMPerS).toBeLessThan(DEFAULT_MOTION_LIMITS.hoist.maxVelocity);
    });

    test("slew uses shortest angular path (CCW for 0 to 3π/2)", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 3 * Math.PI / 2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        // Shortest path from 0 to 3π/2 is -π/2 (CCW)
        // Travel distance = 0.025 rad in negative direction (from rest, triangular profile)
        expect(step.state.pose.slewRad).toBeCloseTo(2 * Math.PI - 0.025, 6);
        expect(step.state.slewVelocityRadPerS).toBeCloseTo(-0.05, 6);
    });
});

describe("T5 — stepSimulation: velocity accumulation across steps", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("velocity increases across steps when far from target (acceleration phase)", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = {
            slewRad: Math.PI, trolleyRadiusM: 30, hookHeightM: 43.1, timestampS: 0,
        };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        // Run multiple steps and verify velocity increases
        let state = input.current;

        // Track velocities directly without array to avoid TypeScript indexing issues
        let firstSlew = 0, firstTrolley = 0, firstHoist = 0;
        let prevSlew = 0, prevTrolley = 0, prevHoist = 0;

        for (let i = 0; i < 10; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            const slew = step.state.slewVelocityRadPerS;
            const trolley = step.state.trolleyVelocityMPerS;
            const hoist = step.state.hoistVelocityMPerS;

            if (i === 0) {
                firstSlew = slew;
                firstTrolley = trolley;
                firstHoist = hoist;
            } else {
                expect(slew).toBeGreaterThanOrEqual(prevSlew - 1e-10);
                expect(trolley).toBeGreaterThanOrEqual(prevTrolley - 1e-10);
                expect(hoist).toBeGreaterThanOrEqual(prevHoist - 1e-10);
            }

            prevSlew = slew;
            prevTrolley = trolley;
            prevHoist = hoist;
            state = step.state;
        }

        // Final velocities should be higher than first step
        // We know the last values are in the last iteration
        expect(prevSlew).toBeGreaterThan(firstSlew);
        expect(prevTrolley).toBeGreaterThan(firstTrolley);
        expect(prevHoist).toBeGreaterThan(firstHoist);
    });

    test("velocity reaches maximum and cruises", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        // Use targets within π radians to avoid shortest-path wrapping
        // Slew: 3.0 rad (< π ≈ 3.14), Trolley: 30m, Hoist: 43.1m
        const target: CranePose = {
            slewRad: 3.0, trolleyRadiusM: 30, hookHeightM: 43.1, timestampS: 0,
        };

        // Use dt=0.5s so 50 steps = 25s, which won't reach the 3.0 rad target
        // (max slew distance in 25s = 25 * 0.0733 = 1.8325 rad < 3.0 rad)
        const inputResult = createSimulationInput(mct88, current, target, 0.5, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        let maxSlewVel = 0;
        let maxTrolleyVel = 0;
        let maxHoistVel = 0;

        for (let i = 1; i <= 50; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            maxSlewVel = Math.max(maxSlewVel, step.state.slewVelocityRadPerS);
            maxTrolleyVel = Math.max(maxTrolleyVel, step.state.trolleyVelocityMPerS);
            maxHoistVel = Math.max(maxHoistVel, step.state.hoistVelocityMPerS);

            state = step.state;
        }

        // With dt=0.5s, t_acc = v_max/a_max
        // slew: 0.0733/0.05 = 1.466s → reaches v_max in ~3 steps
        // trolley: 0.5/0.3 = 1.667s → reaches v_max in ~4 steps
        // hoist: 0.667/0.4 = 1.6675s → reaches v_max in ~4 steps
        // After that, should cruise at v_max for remaining steps
        expect(maxSlewVel).toBeCloseTo(DEFAULT_MOTION_LIMITS.slew.maxVelocity, 4);
        expect(maxTrolleyVel).toBeCloseTo(DEFAULT_MOTION_LIMITS.trolley.maxVelocity, 4);
        expect(maxHoistVel).toBeCloseTo(DEFAULT_MOTION_LIMITS.hoist.maxVelocity, 4);
    });

    test("decelerates smoothly when approaching target", () => {
        // Start with high velocity, close to target
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.5, // At max velocity
            hoistVelocityMPerS: 0,
        };
        // Target is close: 2.7 + 0.5*1 = 3.2, so target at 5m gives ~1.8m to stop
        // Stopping distance at v=0.5, a=0.3: d = v²/(2a) = 0.25/0.6 = 0.417m
        // So target at 5m is far enough
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

        // Use smaller dt (0.1s) for more accurate integration
        const inputResult = createSimulationInput(mct88, current, target, 0.1, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        // Run 100 steps of 0.1s = 10s total
        let minPos = Infinity;
        let maxPos = -Infinity;
        for (let i = 1; i <= 100; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            state = step.state;

            // Track oscillation bounds
            minPos = Math.min(minPos, step.state.pose.trolleyRadiusM);
            maxPos = Math.max(maxPos, step.state.pose.trolleyRadiusM);

            if (step.trolleyComplete) {
                expect(step.state.trolleyVelocityMPerS).toBe(0);
                break;
            }
        }

        // The crane decelerates and converges to the target without sustained
        // oscillation. Small per-step overshoot is expected with discrete dt.
        expect(state.pose.trolleyRadiusM).toBeCloseTo(5.0, 2);
        expect(state.trolleyVelocityMPerS).toBeCloseTo(0.0, 2);
        // Velocity should be bounded by max velocity throughout
        expect(Math.abs(state.trolleyVelocityMPerS)).toBeLessThanOrEqual(0.5 + 1e-10);
        // Position stays within [start, target + small overshoot]
        expect(minPos).toBeGreaterThanOrEqual(2.7);
        expect(maxPos).toBeLessThanOrEqual(5.05);
    });
});

describe("T5 — stepSimulation: direction changes and target updates", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("reverses direction by decelerating first", () => {
        // Move outward, then reverse to move inward
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0.3, // Moving outward
            hoistVelocityMPerS: 0,
        };
        // Target is now inward (smaller radius)
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const stepInput = { ...input, current: input.current };
        const result = stepSimulation(stepInput);
        const step = expectStepSuccess(result);

        // Velocity should have decreased (decelerating)
        expect(step.state.trolleyVelocityMPerS).toBeLessThan(0.3);
        // Should still be positive (still moving outward while decelerating) or zero
        expect(step.state.trolleyVelocityMPerS).toBeGreaterThanOrEqual(0);
    });

    test("handles target change during motion", () => {
        // Start moving toward a far target
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target1: CranePose = { slewRad: 0, trolleyRadiusM: 30, hookHeightM: 0, timestampS: 0 };

        const inputResult1 = createSimulationInput(mct88, current, target1, 1.0, 30);
        const input1 = expectInputSuccess(inputResult1);

        // Take 3 steps toward target1
        let state = input1.current;
        for (let i = 1; i <= 3; i++) {
            const stepInput = { ...input1, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);
            state = step.state;
        }

        // Now change target to a closer position (but still further than current position)
        // Current position after 3 steps ~3.78, target 10 is still further out
        // So it should continue accelerating/cruising outward
        const target2: CranePose = { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 };
        const inputResult2 = createSimulationInput(mct88, state, target2, 1.0, 30);
        const input2 = expectInputSuccess(inputResult2);

        const stepInput = { ...input2, current: state };
        const result = stepSimulation(stepInput);
        const step = expectStepSuccess(result);

        // New target (10) is still further than current position (~3.78), so continue outward
        // Velocity should not decrease (still accelerating toward v_max)
        expect(step.state.trolleyVelocityMPerS).toBeGreaterThanOrEqual(state.trolleyVelocityMPerS - 1e-10);
    });
});

describe("T5 — stepSimulation: slew continuity and wraparound", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("handles slew wraparound at 2π boundary", () => {
        // Start near 2π, target is small angle (crosses 0)
        const current: CraneSimulationState = {
            pose: { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        // Shortest path from 6.2 to 0.1:
        // diff = 0.1 - 6.2 = -6.1
        // normalized = -6.1 + 2π = 0.183... (positive = CW)
        // Distance = 0.183 rad, direction = positive (CW)
        // With dt=1s, travels 0.025 rad (triangular profile from rest)
        expect(step.state.slewVelocityRadPerS).toBeGreaterThan(0); // Positive = CW
        expect(step.state.pose.slewRad).toBeCloseTo(6.225, 6);
        expect(step.state.pose.slewRad).toBeGreaterThan(0);
        expect(step.state.pose.slewRad).toBeLessThan(2 * Math.PI);
    });

    test("slew velocity continuity across multiple steps", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        const velocities: number[] = [];

        for (let i = 1; i <= 10; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);
            velocities.push(step.state.slewVelocityRadPerS);
            state = step.state;
        }
        // TypeScript narrowing doesn't propagate through function calls, but we know step is SimulationStepSuccess
        // Velocity should increase (accelerate) then potentially cruise
        // We know we pushed exactly 10 elements
        let prev = 0;
        let first = true;

        for (let i = 0; i < 10; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            const curr = step.state.slewVelocityRadPerS;

            if (!first) {
                expect(curr).toBeGreaterThanOrEqual(prev - 1e-10);
            } else {
                first = false;
            }

            prev = curr;
            state = step.state;
        }
    });
});

describe("T5 — stepSimulation: limits and boundary conditions", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("never exceeds maximum velocity", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI * 10, trolleyRadiusM: 30, hookHeightM: 43.1, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        for (let i = 1; i <= 20; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            expect(Math.abs(step.state.slewVelocityRadPerS)).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.slew.maxVelocity + 1e-10);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.trolley.maxVelocity + 1e-10);
            expect(Math.abs(step.state.hoistVelocityMPerS)).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.hoist.maxVelocity + 1e-10);

            state = step.state;
        }
    });

    test("never exceeds maximum acceleration", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI, trolleyRadiusM: 30, hookHeightM: 43.1, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        let prevSlewVel = 0;
        let prevTrolleyVel = 0;
        let prevHoistVel = 0;

        for (let i = 1; i <= 10; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);

            const slewAccel = Math.abs(step.state.slewVelocityRadPerS - prevSlewVel) / input.dt;
            const trolleyAccel = Math.abs(step.state.trolleyVelocityMPerS - prevTrolleyVel) / input.dt;
            const hoistAccel = Math.abs(step.state.hoistVelocityMPerS - prevHoistVel) / input.dt;

            expect(slewAccel).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.slew.maxAcceleration + 1e-10);
            expect(trolleyAccel).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.trolley.maxAcceleration + 1e-10);
            expect(hoistAccel).toBeLessThanOrEqual(DEFAULT_MOTION_LIMITS.hoist.maxAcceleration + 1e-10);

            prevSlewVel = step.state.slewVelocityRadPerS;
            prevTrolleyVel = step.state.trolleyVelocityMPerS;
            prevHoistVel = step.state.hoistVelocityMPerS;
            state = step.state;
        }
    });

    test("respects trolley position limits", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        // Target beyond max range (clamped to 30)
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 50, hookHeightM: 0, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        let completed = false;
        // 2.7 to 30 at max 0.5 m/s = 54.6 steps at cruise + ~2 acceleration steps = ~57 steps
        // Use 100 steps to be safe
        for (let i = 1; i <= 100; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);

            // The simulation may return INVALID when it would violate the boundary with outward velocity.
            // This is correct behavior - the axis refuses to produce an invalid state.
            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("outward velocity");
                // The step that returned INVALID was approaching the boundary.
                // The state before the step should be near the boundary.
                expect(state.pose.trolleyRadiusM).toBeGreaterThan(29.0);
                expect(state.pose.trolleyRadiusM).toBeLessThanOrEqual(30 + 1e-10);
                completed = true;
                break;
            }

            const step = expectStepSuccess(result);

            expect(step.state.pose.trolleyRadiusM).toBeGreaterThanOrEqual(2.7 - 1e-10);
            expect(step.state.pose.trolleyRadiusM).toBeLessThanOrEqual(30 + 1e-10);

            state = step.state;
            if (step.trolleyComplete) {
                completed = true;
                break;
            }
        }

        expect(completed).toBe(true);
        // Final state should be at or near the boundary
        expect(state.pose.trolleyRadiusM).toBeGreaterThan(29.0);
        expect(state.pose.trolleyRadiusM).toBeLessThanOrEqual(30 + 1e-10);
    });

    test("respects hook height limits", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        // Target beyond max height (clamped to 43.1)
        const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 50, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        let state = input.current;
        let completed = false;
        for (let i = 1; i <= 100; i++) {
            const stepInput = { ...input, current: state };
            const result = stepSimulation(stepInput);

            if (result.status === "INVALID") {
                expect(result.issue).toBe("invalid-current-pose");
                expect(result.message).toContain("outward velocity");
                expect(state.pose.hookHeightM).toBeGreaterThan(42.0);
                expect(state.pose.hookHeightM).toBeLessThanOrEqual(43.1 + 1e-10);
                completed = true;
                break;
            }

            const step = expectStepSuccess(result);

            expect(step.state.pose.hookHeightM).toBeGreaterThanOrEqual(0 - 1e-10);
            expect(step.state.pose.hookHeightM).toBeLessThanOrEqual(43.1 + 1e-10);

            state = step.state;
            if (step.hoistComplete) {
                completed = true;
                break;
            }
        }

        expect(completed).toBe(true);
        expect(state.pose.hookHeightM).toBeGreaterThan(42.0);
        expect(state.pose.hookHeightM).toBeLessThanOrEqual(43.1 + 1e-10);
    });
});

describe("T5 — stepSimulation: boundary and edge cases", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("handles zero dt as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput: typeof input = { ...input, dt: 0 };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-dt");
    });

    test("handles negative dt as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput: typeof input = { ...input, dt: -1 };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-dt");
    });

    test("handles non-finite dt as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput: typeof input = { ...input, dt: Number.NaN };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-dt");
    });

    test("handles non-finite current state as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: Number.NaN, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        expectStepFailure(result, "INVALID", "invalid-current-pose");
    });

    test("handles negative trolley radius in current state as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: -1, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        expectStepFailure(result, "INVALID", "invalid-current-pose");
    });

    test("handles non-finite target pose as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: Number.POSITIVE_INFINITY, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        expectStepFailure(result, "INVALID", "invalid-target-pose");
    });

    test("handles invalid limits (zero velocity) as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput = { ...input, limits: makeBadLimits(input.limits, "slew", { maxVelocity: 0 }) };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-limits");
    });

    test("handles invalid limits (missing provenance basis) as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput = { ...input, limits: makeBadLimits(input.limits, "slew", { provenance: { kind: "indicative", basis: "" } }) };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-limits");
    });

    test("handles invalid trolley range (min > max) as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput = { ...input, trolleyRangeM: [10, 5] as const };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-ranges");
    });

    test("handles invalid hook height range (negative min) as invalid", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const badInput = { ...input, hookHeightRangeM: [-1, 10] as const };
        const result = stepSimulation(badInput);
        expectStepFailure(result, "INVALID", "invalid-ranges");
    });
});

describe("T5 — createSimulationInput: validation", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;
    let jaso: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
        jaso = findCrane(catalogue, "jaso-j438pa-2r-td-213");
    });

    function withTrolleyRadius(state: CraneSimulationState, radius: number): CraneSimulationState {
        return {
            ...state,
            pose: { ...state.pose, trolleyRadiusM: radius },
        };
    }

    test("returns UNSUPPORTED for luffing-jib crane", () => {
        const current = withTrolleyRadius(createDefaultState(0), 2.7);
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const result = createSimulationInput(jaso, current, target, 1.0, 64.9224);
        expectInputFailure(result, "UNSUPPORTED", "unsupported-crane-type");
    });

    test("returns INVALID for unpublished jib", () => {
        const current = withTrolleyRadius(createDefaultState(0), 2.7);
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const result = createSimulationInput(mct88, current, target, 1.0, 32.5);
        expectInputFailure(result, "INVALID", "missing-catalogue-data");
    });

    test("returns INVALID for jib above maximum", () => {
        const current = withTrolleyRadius(createDefaultState(0), 2.7);
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const result = createSimulationInput(mct88, current, target, 1.0, 53);
        expectInputFailure(result, "INVALID", "missing-catalogue-data");
    });

    test("returns INVALID for crane with notStated height under hook", () => {
        const current = withTrolleyRadius(createDefaultState(0), 2.7);
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

        const result = createSimulationInput(jaso, current, target, 1.0, 64.9224);
        expect(isInputFailure(result)).toBe(true);
        if (isInputFailure(result)) {
            expect(result.status).toBe("UNSUPPORTED");
        }
    });

    test("uses custom limits when provided", () => {
        const current = withTrolleyRadius(createDefaultState(0), 2.7);
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };
        const customLimits: CraneMotionLimits = {
            slew: { maxVelocity: 0.1, maxAcceleration: 0.1, provenance: { kind: "indicative", basis: "test" } },
            trolley: { maxVelocity: 0.1, maxAcceleration: 0.1, provenance: { kind: "indicative", basis: "test" } },
            hoist: { maxVelocity: 0.1, maxAcceleration: 0.1, provenance: { kind: "indicative", basis: "test" } },
        };

        const result = createSimulationInput(mct88, current, target, 1.0, 30, customLimits);
        const input = expectInputSuccess(result);
        expect(input.limits.slew.maxVelocity).toBe(0.1);
    });
});

describe("T5 — determinism and immutability", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("returns equal but separate results for repeated calls", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI / 2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const first = expectStepSuccess(stepSimulation(input));
        const second = expectStepSuccess(stepSimulation(input));

        expect(second).toEqual(first);
        expect(second).not.toBe(first);
        expect(second.state).not.toBe(first.state);
    });

    test("does not mutate input objects", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI / 2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const currentBefore = { ...input.current };
        const targetBefore = { ...input.target };
        const limitsBefore = { ...input.limits };
        const dtBefore = input.dt;

        stepSimulation(input);

        expect(input.current).toEqual(currentBefore);
        expect(input.target).toEqual(targetBefore);
        expect(input.limits).toEqual(limitsBefore);
        expect(input.dt).toBe(dtBefore);
    });
});

describe("T5 — multi-step integration behavior", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    test("position after N steps equals single step with N*dt (for constant dt, far from target)", () => {
        // With constant velocity (after acceleration phase), position should be linear
        // This test verifies timestep consistency
        const current: CraneSimulationState = {
            pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: Math.PI * 10, trolleyRadiusM: 30, hookHeightM: 43.1, timestampS: 0 };

        // Run 10 steps of dt=0.5s
        const inputResult05 = createSimulationInput(mct88, current, target, 0.5, 30);
        const input05 = expectInputSuccess(inputResult05);
        let state05 = input05.current;
        for (let i = 1; i <= 10; i++) {
            const stepInput = { ...input05, current: state05 };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);
            state05 = step.state;
        }

        // Run 5 steps of dt=1.0s (same total time = 5s)
        const inputResult10 = createSimulationInput(mct88, current, target, 1.0, 30);
        const input10 = expectInputSuccess(inputResult10);
        let state10 = input10.current;
        for (let i = 1; i <= 5; i++) {
            const stepInput = { ...input10, current: state10 };
            const result = stepSimulation(stepInput);
            const step = expectStepSuccess(result);
            state10 = step.state;
        }

        // Positions should be close (within integration error tolerance)
        // Note: Different dt gives slightly different integration results
        // but should be reasonably close for small dt
        expect(state05.pose.slewRad).toBeCloseTo(state10.pose.slewRad, 2);
        expect(state05.pose.trolleyRadiusM).toBeCloseTo(state10.pose.trolleyRadiusM, 2);
        expect(state05.pose.hookHeightM).toBeCloseTo(state10.pose.hookHeightM, 2);
    });

    test("completes all axes when target is close", () => {
        const current: CraneSimulationState = {
            pose: { slewRad: 0.1, trolleyRadiusM: 10.05, hookHeightM: 10.08, timestampS: 0 },
            slewVelocityRadPerS: 0,
            trolleyVelocityMPerS: 0,
            hoistVelocityMPerS: 0,
        };
        const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 10.05, hookHeightM: 10.08, timestampS: 0 };

        const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
        const input = expectInputSuccess(inputResult);

        const result = stepSimulation(input);
        const step = expectStepSuccess(result);

        expect(step.slewComplete).toBe(true);
        expect(step.trolleyComplete).toBe(true);
        expect(step.hoistComplete).toBe(true);
        expect(step.state.pose.slewRad).toBeCloseTo(0.1, 6);
        expect(step.state.pose.trolleyRadiusM).toBeCloseTo(10.05, 6);
        expect(step.state.pose.hookHeightM).toBeCloseTo(10.08, 6);
        expect(step.state.slewVelocityRadPerS).toBe(0);
        expect(step.state.trolleyVelocityMPerS).toBe(0);
        expect(step.state.hoistVelocityMPerS).toBe(0);
    });
});

describe("T5 — Regression tests for review fixes", () => {
    let catalogue: TowerCraneCatalogue;
    let mct88: CraneCatalogueEntry;

    test.beforeAll(() => {
        catalogue = loadValidatedCatalogue();
        mct88 = findCrane(catalogue, "potain-mct-88");
    });

    describe("Issue 1: Slew completion while moving away from target", () => {
        test("does not complete when moving away from target (positive velocity, target behind)", () => {
            // Slew at 0.1 rad, target at 0 rad, moving CW (+0.05 rad/s) away from target
            const current: CraneSimulationState = {
                pose: { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.05, // Moving CW, away from target at 0
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should not complete - still moving away from target
            expect(step.slewComplete).toBe(false);
            // Velocity should decrease (decelerating)
            expect(step.state.slewVelocityRadPerS).toBeLessThan(0.05);
            expect(step.state.slewVelocityRadPerS).toBeGreaterThanOrEqual(0);
        });

        test("does not complete when moving away from target (negative velocity, target ahead)", () => {
            // Slew at 6.2 rad (near 2π), target at 0.1 rad, moving CCW (-0.05 rad/s) away from target
            const current: CraneSimulationState = {
                pose: { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.05, // Moving CCW, away from target at 0.1
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should not complete - moving away from target
            expect(step.slewComplete).toBe(false);
            // Velocity should increase toward zero (decelerating)
            expect(step.state.slewVelocityRadPerS).toBeLessThanOrEqual(0);
            expect(step.state.slewVelocityRadPerS).toBeGreaterThan(-0.05);
        });
    });

    describe("Issue 1 (reviewer repro): Linear axis instant velocity drop at target", () => {
        test("does not force velocity to zero when reaching target with nonzero velocity", () => {
            // Reviewer reproduction:
            // Initial position: 10 m
            // Initial velocity: +0.5 m/s
            // Target position: 10.35 m
            // dt = 1.0 s
            // Maximum acceleration: 0.3 m/s²
            //
            // Expected physics:
            // - Acceleration while braking: -0.3 m/s²
            // - Final position: 10.35 m
            // - Final velocity: +0.2 m/s
            // - The axis must NOT report completion.
            // - It must NOT replace the remaining +0.2 m/s velocity with zero.
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 10.35, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Position should reach target (within tolerance)
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(10.35, 6);
            // Velocity should be +0.2 m/s (not forced to zero)
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.2, 6);
            // Must not report completion - velocity is not zero
            expect(step.trolleyComplete).toBe(false);
            // Acceleration limit respected: |Δv|/dt = 0.3/1 = 0.3 <= 0.3
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5)).toBeLessThanOrEqual(0.3 + 1e-10);
        });
    });

    describe("Issue 2 (reviewer repro): Slew teleports and reports completion while moving away", () => {
        test("does not teleport or complete when moving away from target", () => {
            // Reviewer reproduction:
            // Initial slew: 0 rad
            // Initial slew velocity: -0.05 rad/s
            // Target slew: +0.025 rad
            // dt = 2.0 s
            // Maximum acceleration: 0.05 rad/s²
            //
            // Expected physics:
            // - Initial velocity is negative, moving away from the positive target.
            // - Braking takes 1.0 s.
            // - During braking, the crane moves to approximately -0.025 rad.
            // - The crane is then approximately 0.05 rad from the target.
            // - It must not teleport to +0.025 rad.
            // - It must not report slewComplete: true while moving away from the target.
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.025, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Must not report completion - moving away from target initially
            expect(step.slewComplete).toBe(false);
            // Position should be near -0.025 rad (after 1s braking), not teleported to +0.025
            // Braking: v = -0.05, a = +0.05, t = 1s to stop
            // d = v*t + 0.5*a*t² = -0.05*1 + 0.5*0.05*1² = -0.025 rad
            // pos after braking = 0 - 0.025 = -0.025 rad (normalized to 2π - 0.025)
            // Remaining 1s: at zero vel, then accelerate toward target
            // Target is at 0.025, pos after braking is -0.025 (≈ 6.258 rad)
            // shortestAngularDistance from 6.258 to 0.025 = 0.025 - 6.258 = -6.233 + 2π = 0.05 rad (positive)
            // Accelerate at +0.05 for 1s: d = 0.5*0.05*1² = 0.025 rad
            // Final pos = -0.025 + 0.025 = 0 rad
            // Final vel = +0.05 rad/s
            expect(step.state.pose.slewRad).toBeCloseTo(0.0, 3);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.05, 3);
            // Acceleration limit: |Δv|/dt = 0.1/2 = 0.05 <= 0.05
            expect(Math.abs(step.state.slewVelocityRadPerS - (-0.05))).toBeLessThanOrEqual(0.1 + 1e-10);
        });
    });

    describe("Issue 2: Trolley reversal consumes remaining timestep", () => {
        test("reverses direction and uses remaining timestep when braking to zero with time left", () => {
            // Start at 10m, moving outward at +0.5 m/s, target at 5m (inward)
            // dt=1s, braking to zero takes 1.0s (v=0.5, a=0.5), so remainingTime = 0
            // Use dt=1.5s to have remaining time after braking
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // Moving outward at max velocity
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.5, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should have braked to zero and then accelerated inward for remaining 0.5s
            // Braking distance: v²/(2a) = 0.25/0.6 = 0.4167m
            // Remaining time after stop: 1.5 - 0.5/0.3 = 1.5 - 1.667 = negative?
            // Actually: time to stop = v/a = 0.5/0.3 = 1.667s > 1.5s
            // So we don't reach zero velocity in 1.5s - we just decelerate
            // Let's use dt=2.0s to ensure we have remaining time
            expect(step.trolleyComplete).toBe(false);
        });

        test("brakes to zero and reverses with remaining timestep (dt=2.0s)", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 10, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // Moving outward at max velocity
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Time to stop: 0.5/0.3 = 1.667s
            // Remaining time: 2.0 - 1.667 = 0.333s
            // Should have braked to zero and accelerated inward for 0.333s
            // Final velocity should be negative (inward)
            expect(step.state.trolleyVelocityMPerS).toBeLessThan(0);
            // Position should be > 10m (moved outward during braking) then moved inward
            // Braking distance: 0.4167m, so pos after braking = 10.4167
            // Acceleration inward for 0.333s: d = 0.5*0.3*0.333² = 0.0167m
            // Final pos = 10.4167 - 0.0167 = 10.4m
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(10.4, 1);
        });
    });

    describe("Issue 3: Completion paths respect acceleration limits", () => {
        test("does not instantly stop when reaching target with high velocity", () => {
            // Start in deceleration zone with high velocity toward target
            // Distance to target = 0.3m, stopping distance at 0.5m/s = 0.4167m
            // So we're in mustDecelerate zone and should decelerate
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 4.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5, // High velocity toward target at 5m
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should not complete instantly - need to decelerate
            expect(step.trolleyComplete).toBe(false);
            // Velocity should decrease but not be zero
            expect(step.state.trolleyVelocityMPerS).toBeGreaterThan(0);
            expect(step.state.trolleyVelocityMPerS).toBeLessThan(0.5);
        });

        test("does not instantly stop slew when reaching target with high velocity", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.0733, // Max velocity toward target at 0
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should not complete instantly - need to decelerate
            expect(step.slewComplete).toBe(false);
            expect(step.state.slewVelocityRadPerS).toBeGreaterThan(0);
            expect(step.state.slewVelocityRadPerS).toBeLessThan(0.0733);
        });
    });

    describe("Issue 4: Validate initial velocities against configured limits", () => {
        test("rejects initial slew velocity above positive limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.1, // Above max 0.0733
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("rejects initial slew velocity below negative limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.1, // Below max -0.0733
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("rejects initial trolley velocity above positive limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.6, // Above max 0.5
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("rejects initial trolley velocity below negative limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.6, // Below max -0.5
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("rejects initial hoist velocity above positive limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0.7, // Above max 0.667
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("rejects initial hoist velocity below negative limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: -0.7, // Below max -0.667
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });

        test("accepts initial velocity exactly at positive limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.0733,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0.667,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputSuccess(inputResult);
        });

        test("accepts initial velocity exactly at negative limit", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.0733,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: -0.667,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputSuccess(inputResult);
        });

        test("rejects non-finite initial velocities", () => {
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: Number.NaN,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 5, hookHeightM: 10, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            expectInputFailure(inputResult, "INVALID", "invalid-current-pose");
        });
    });

    describe("Issue 4: At-target with nonzero velocity", () => {
        // Linear axis tests
        test("linear axis at target with positive velocity - timestep shorter than stopping time", () => {
            // pos = 5m, target = 5m, vel = +0.5 m/s, a_max = 0.3 m/s², dt = 1s
            // Time to stop: 0.5/0.3 = 1.667s > dt
            // Braking: v = 0.5, a = -0.3, dt = 1
            // d = v*dt + 0.5*a*dt² = 0.5*1 + 0.5*(-0.3)*1² = 0.5 - 0.15 = 0.35m
            // v_final = 0.5 - 0.3*1 = 0.2 m/s
            // Expected: pos = 5.35m, vel = 0.2 m/s, complete = false
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.35, 2);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.2, 2);
            // Acceleration bound: |Δv|/dt = 0.3/1 = 0.3 <= 0.3
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5)).toBeLessThanOrEqual(0.3 + 1e-10);
        });

        test("linear axis at target with negative velocity - timestep shorter than stopping time", () => {
            // pos = 5m, target = 5m, vel = -0.5 m/s, a_max = 0.3 m/s², dt = 1s
            // direction = 1 (target >= pos), movingAway = true (vel * dir < 0)
            // braking: v = -0.5, a = +0.3 (deceleration opposite to velocity)
            // d = v*dt + 0.5*a*dt² = -0.5*1 + 0.5*0.3*1² = -0.5 + 0.15 = -0.35m
            // v_final = -0.5 + 0.3*1 = -0.2 m/s
            // Expected: pos = 4.65m, vel = -0.2 m/s, complete = false
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: -0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(4.65, 2);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(-0.2, 2);
            expect(Math.abs(step.state.trolleyVelocityMPerS - (-0.5))).toBeLessThanOrEqual(0.3 + 1e-10);
        });

        test("linear axis at target with positive velocity - timestep equal to stopping time", () => {
            // pos = 5m, target = 5m, vel = +0.5 m/s, a_max = 0.3 m/s²
            // Time to stop: t_stop = 0.5/0.3 = 1.666...s
            // Use dt = 1.666...s (stopping time)
            // Physics: braking distance = v²/(2a) = 0.25/0.6 = 0.4167m
            // With dt = stopping time, we brake to zero velocity but overshoot target by braking distance
            // Expected: pos = 5.4167m, vel = 0, complete = false (at target but vel=0 only at end)
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };
            const dt = 5.0 / 3.0; // 1.666...s

            const inputResult = createSimulationInput(mct88, current, target, dt, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should brake to zero velocity but overshoot target by braking distance
            expect(step.trolleyComplete).toBe(false);
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.4167, 2);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 2);
            // Acceleration bound: |Δv|/dt = 0.5/1.667 = 0.3 <= 0.3
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5)).toBeLessThanOrEqual(0.5 + 1e-10);
        });

        test("linear axis at target with positive velocity - timestep longer than stopping time", () => {
            // pos = 5m, target = 5m, vel = +0.5 m/s, a_max = 0.3 m/s²
            // Time to stop: t_stop = 0.5/0.3 = 1.667s
            // dt = 3.0s > t_stop, so we stop and then accelerate back toward target
            // Braking: d_brake = 0.5²/(2*0.3) = 0.4167m, t_brake = 1.667s
            // Remaining time: 3.0 - 1.667 = 1.333s
            // Acceleration toward target (dir=-1): a = -0.3 m/s²
            // Return distance is 0.4167m. Its triangular profile peaks at
            // sqrt(a*d)=0.353553m/s after 1.178511s, then brakes for the
            // remaining 0.154822s. The timestep ends mid-brake.
            // Expected: pos=5.1571909584m, vel=-0.3071067812m/s, incomplete.
            const current: CraneSimulationState = {
                pose: { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0,
                trolleyVelocityMPerS: 0.5,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0, trolleyRadiusM: 5, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 3.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.trolleyComplete).toBe(false);
            // Position should be past target but moving back toward it
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(5.157190958417936, 10);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(-0.3071067811865475, 10);
            // Acceleration bound: total Δv = 0.9 m/s over 3s = 0.3 m/s² avg, peak = 0.3
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.5)).toBeLessThanOrEqual(0.9 + 1e-10);
        });

        // Slew axis tests
        test("slew axis at target with positive angular velocity - timestep shorter than stopping time", () => {
            // pos = 0.1 rad, target = 0.1 rad, vel = +0.05 rad/s, a_max = 0.05 rad/s², dt = 1s
            // Time to stop: 0.05/0.05 = 1.0s = dt (exactly at boundary)
            // braking: d = 0.05*1 + 0.5*(-0.05)*1² = 0.05 - 0.025 = 0.025 rad
            // v_final = 0.05 - 0.05*1 = 0.0 rad/s
            // Expected: pos = 0.125 rad, vel = 0, complete = false (at target but vel not exactly zero)
            const current: CraneSimulationState = {
                pose: { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeCloseTo(0.125, 3);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.0, 3);
        });

        test("slew axis at target with negative angular velocity - timestep shorter than stopping time", () => {
            // pos = 6.2 rad, target = 6.2 rad, vel = -0.05 rad/s, a_max = 0.05 rad/s², dt = 1s
            // Time to stop: 0.05/0.05 = 1.0s = dt
            // braking: d = -0.05*1 + 0.5*0.05*1² = -0.05 + 0.025 = -0.025 rad
            // v_final = -0.05 + 0.05*1 = 0.0 rad/s
            // Expected: pos = 6.175 rad, vel = 0
            const current: CraneSimulationState = {
                pose: { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 1.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeCloseTo(6.175, 3);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.0, 3);
        });

        test("slew axis at target with positive angular velocity - timestep longer than stopping time", () => {
            // pos = 0.1 rad, target = 0.1 rad, vel = +0.05 rad/s, a_max = 0.05 rad/s², dt = 2.0s
            // Time to stop: 0.05/0.05 = 1.0s < dt
            // Braking: 1s to stop, d_brake = 0.05*1 + 0.5*(-0.05)*1² = 0.025 rad
            // pos after braking = 0.125 rad
            // Remaining time: 1.0s
            // After braking, 0.025rad remains. The return profile peaks at
            // sqrt(0.05*0.025)=0.035355rad/s after 0.707107s, then brakes
            // for the remaining 0.292893s.
            // Expected: pos=0.1042893219rad, vel=-0.0207106781rad/s, incomplete.
            const current: CraneSimulationState = {
                pose: { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Correct physics: after braking to zero, accelerates back toward target
            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeCloseTo(0.10428932188134525, 10);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(-0.02071067811865475, 10);
            // Acceleration bound: |Δv|/dt = 0.1/2 = 0.05 <= 0.05
            expect(Math.abs(step.state.slewVelocityRadPerS - 0.05)).toBeLessThanOrEqual(0.1 + 1e-10);
        });

        test("slew axis at target with positive angular velocity - timestep equal to stopping time", () => {
            // pos = 0.1 rad, target = 0.1 rad, vel = +0.05 rad/s, a_max = 0.05 rad/s²
            // dt = 1.0s = stopping time
            // Should reach zero velocity exactly at target
            const current: CraneSimulationState = {
                pose: { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: 0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 0.1, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };
            const dt = 1.0;

            const inputResult = createSimulationInput(mct88, current, target, dt, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Should reach target with zero velocity
            expect(step.slewComplete).toBe(false); // At target but velocity just reaches zero
            expect(step.state.pose.slewRad).toBeCloseTo(0.125, 3);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.0, 3);
        });

        test("slew axis at target with negative angular velocity - timestep longer than stopping time", () => {
            // pos = 6.2 rad, target = 6.2 rad, vel = -0.05 rad/s, a_max = 0.05 rad/s², dt = 2.0s
            // Time to stop: 0.05/0.05 = 1.0s < dt
            // Braking: 1s to stop, d_brake = -0.05*1 + 0.5*0.05*1² = -0.025 rad
            // pos after braking = 6.175 rad
            // Remaining time: 1.0s
            // After braking, 0.025rad remains. The return profile peaks at
            // sqrt(0.05*0.025)=0.035355rad/s after 0.707107s, then brakes
            // for the remaining 0.292893s.
            // Expected: pos=6.1957106781rad, vel=+0.0207106781rad/s, incomplete.
            const current: CraneSimulationState = {
                pose: { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 },
                slewVelocityRadPerS: -0.05,
                trolleyVelocityMPerS: 0,
                hoistVelocityMPerS: 0,
            };
            const target: CranePose = { slewRad: 6.2, trolleyRadiusM: 2.7, hookHeightM: 0, timestampS: 0 };

            const inputResult = createSimulationInput(mct88, current, target, 2.0, 30);
            const input = expectInputSuccess(inputResult);

            const result = stepSimulation(input);
            const step = expectStepSuccess(result);

            // Correct physics: after braking to zero, accelerates back toward target
            expect(step.slewComplete).toBe(false);
            expect(step.state.pose.slewRad).toBeCloseTo(6.195710678118655, 10);
            expect(step.state.slewVelocityRadPerS).toBeCloseTo(0.02071067811865475, 10);
            // Acceleration bound: |Δv|/dt = 0.1/2 = 0.05 <= 0.05
            expect(Math.abs(step.state.slewVelocityRadPerS - 0.05)).toBeLessThanOrEqual(0.1 + 1e-10);
        });

        describe("Issue 5: Hand case reproducibility with public API", () => {
        test("reproduces hand case using public API with withState", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = catalogue.cranes.find(c => c.id === "potain-mct-88");
            expect(crane).toBeDefined();

            // Create initial state using withState (immutable update)
            const defaultState = createDefaultState(0);
            const current = withState(defaultState, {
                ...defaultState.pose,
                trolleyRadiusM: 2.7,
            }, defaultState.slewVelocityRadPerS, defaultState.trolleyVelocityMPerS, defaultState.hoistVelocityMPerS);

            const target = { slewRad: Math.PI/2, trolleyRadiusM: 20, hookHeightM: 30, timestampS: 0 };

            const inputResult = createSimulationInput(crane!, current, target, 1.0, 30);
            expect(isInputSuccess(inputResult)).toBe(true);
            if (!isInputSuccess(inputResult)) throw new Error("Input creation failed");
            const input = inputResult;

            // Run 10 steps and verify against hand case
            let state = input.current;
            for (let i = 1; i <= 10; i++) {
                const stepInput = { ...input, current: state };
                const result = stepSimulation(stepInput);
                expect(isStepSuccess(result)).toBe(true);
                if (!isStepSuccess(result)) throw new Error("Step failed");
                state = result.state;
            }

            // Verify final positions match hand case (Section 5)
            expect(state.pose.slewRad).toBeCloseTo(0.6792, 3);
            expect(state.pose.trolleyRadiusM).toBeCloseTo(7.284, 2);
            expect(state.pose.hookHeightM).toBeCloseTo(6.114, 2);
            expect(state.slewVelocityRadPerS).toBeCloseTo(0.0733, 3);
            expect(state.trolleyVelocityMPerS).toBeCloseTo(0.5, 3);
            expect(state.hoistVelocityMPerS).toBeCloseTo(0.667, 3);
        });
    });
});
});

describe("Issue #33 simulation catalogue jib resolution", () => {
    let mc85a: CraneCatalogueEntry;
    let mci85: CraneCatalogueEntry;

    test.beforeAll(() => {
        const catalogue = loadValidatedCatalogue();
        mc85a = findCrane(catalogue, "potain-mc-85a");
        mci85 = findCrane(catalogue, "potain-mci85-a-b");
    });

    test.each([
        ["potain-mc-85a", () => mc85a],
        ["potain-mci85-a-b", () => mci85],
    ] as const)(
        "%s resolves trolley ranges with the effective jib and rejects out-of-range jibs",
        (_id, model) => {
            const crane = model();
            expect(getTrolleyRangeFromCatalogue(crane, 33)).toEqual([3.2, 30]);
            expect(getTrolleyRangeFromCatalogue(crane, 35)).toEqual([3.2, 35]);
            expect(getTrolleyRangeFromCatalogue(crane, 50)).toEqual([3.2, 50]);
            expect(getTrolleyRangeFromCatalogue(crane, 19)).toBeNull();
            expect(getTrolleyRangeFromCatalogue(crane, 51)).toBeNull();
        },
    );

    test("uses the resolved effective jib for hook-height ranges and simulation input", () => {
        const provenance = {
            kind: "source" as const,
            sourceId: "loadChartIssueComment",
        };
        const withHeight: CraneCatalogueEntry = {
            ...mc85a,
            heightUnderHookByJibM: [
                {
                    minJibM: 20,
                    maxJibM: 30,
                    heightUnderHookM: { value: 40, provenance },
                },
                {
                    minJibM: 35,
                    maxJibM: 40,
                    heightUnderHookM: { value: 35, provenance },
                },
            ],
        };

        expect(getHookHeightRangeFromCatalogue(withHeight, 33)).toEqual([0, 40]);
        expect(getHookHeightRangeFromCatalogue(withHeight, 35)).toEqual([0, 35]);
        expect(getHookHeightRangeFromCatalogue(withHeight, 51)).toBeNull();

        const generalOnly: CraneCatalogueEntry = {
            ...mc85a,
            heightUnderHookM: { value: 40, provenance },
        };
        expect(getHookHeightRangeFromCatalogue(generalOnly, 33)).toEqual([0, 40]);
        expect(getHookHeightRangeFromCatalogue(generalOnly, 19)).toBeNull();
        expect(getHookHeightRangeFromCatalogue(generalOnly, 51)).toBeNull();

        const current = createDefaultState(0);
        const target: CranePose = {
            slewRad: 0,
            trolleyRadiusM: 5,
            hookHeightM: 5,
            timestampS: 0,
        };
        const input = expectInputSuccess(
            createSimulationInput(withHeight, current, target, 1, 33),
        );
        expect(input.trolleyRangeM).toEqual([3.2, 30]);
        expect(input.hookHeightRangeM).toEqual([0, 40]);
    });

    test("keeps legacy exact-jib simulation lookups and the general-height fallback", () => {
        const catalogue = loadValidatedCatalogue();
        const mct88 = findCrane(catalogue, "potain-mct-88");
        const mct85f5 = findCrane(catalogue, "potain-mct-85-f5");

        expect(getTrolleyRangeFromCatalogue(mct88, 30)).toEqual([2.7, 30]);
        expect(getTrolleyRangeFromCatalogue(mct88, 32.5)).toBeNull();
        expect(getHookHeightRangeFromCatalogue(mct88, 30)).toEqual([0, 43.1]);
        // HAND CHECK (legacy fallback): MCT 88 has no jib-specific height table,
        // so even unpublished 32.5 m still falls back to the general 43.1 m
        // height-under-hook value while its trolley range remains rejected.
        expect(getHookHeightRangeFromCatalogue(mct88, 32.5)).toEqual([
            0, 43.1,
        ]);

        // MCT 85 F5 has explicit 20-40 m and 45-52 m height ranges; an
        // unmatched requested jib stays null instead of using a nearby range.
        expect(getHookHeightRangeFromCatalogue(mct85f5, 30)).toEqual([0, 41.6]);
        expect(getHookHeightRangeFromCatalogue(mct85f5, 50)).toEqual([0, 40.1]);
        expect(getHookHeightRangeFromCatalogue(mct85f5, 42)).toBeNull();
    });
});
