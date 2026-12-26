import { describe, expect, test } from "vitest";
import { stepSimulation } from "../../src/tower/simulation";

describe("T5 — Within-timestep braking regression", () => {
    const limits = {
        slew: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
        trolley: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
        hoist: { maxVelocity: 1, maxAcceleration: 1, provenance: { kind: "indicative" as const, basis: "test" } },
    };

    describe("Reviewer reproduction: within-timestep acceleration and braking", () => {
        test("trolley: pos=0, vel=0, target=1, dt=2, vmax=1, amax=1 should stop at target", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 1, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(1.0, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(1.0 + 1e-10);
            expect(Math.abs(step.state.trolleyVelocityMPerS - 0.0) / 2.0).toBeLessThanOrEqual(1.0 + 1e-10);
        });

        test("hoist: pos=0, vel=0, target=1, dt=2, vmax=1, amax=1 should stop at target", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 1, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.hookHeightM).toBeCloseTo(1.0, 3);
            expect(step.state.hoistVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.hoistComplete).toBe(true);
        });
    });

    describe("Additional within-timestep braking scenarios", () => {
        test("splits acceleration and braking when the switch occurs inside the timestep", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 0.5, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 1.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            // Rest-to-rest distance 0.5m requires 2*sqrt(0.5/1) ~= 1.414s.
            // In the first second, accelerate to sqrt(0.5) at t=sqrt(0.5),
            // then brake for the remainder without crossing the target.
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(0.4142135623730951, 12);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.4142135623730951, 12);
            expect(step.state.pose.trolleyRadiusM).toBeLessThan(0.5);
            expect(step.trolleyComplete).toBe(false);
        });

        test("exact stopping distance boundary", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 1, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 0.5, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(0.5, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
        });

        test("target just inside stopping distance should complete at target", () => {
            // Start at pos=1.0 with vel=1, target=1.4, so available=0.4 < stopping=0.5
            // Physics: brake for 1s to pos=1.5, vel=0; then accelerate back to target
            // From pos=1.5, target is 0.1m away - within braking distance from rest,
            // so the crane completes at the target with zero velocity.
            const current = { pose: { slewRad: 0, trolleyRadiusM: 1.0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 1, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 1.4, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            // Crane brakes to 1.5, then accelerates back to complete at 1.4
            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(1.4, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
        });

        test("initial nonzero velocity toward target completes within timestep", () => {
            // pos=1, vel=-0.5 (moving toward target at 0.5), dt=2.0
            // Triangular profile: peak vel = sqrt((0.5^2 + 2*1*0.5)/2) = 0.79
            // Time to complete: ~1.08s < 2.0s, so should complete
            const current = { pose: { slewRad: 0, trolleyRadiusM: 1, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: -0.5, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 0.5, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(0.5, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
            expect(Math.abs(step.state.trolleyVelocityMPerS)).toBeLessThanOrEqual(1.0 + 1e-10);
        });

        test("trolley using shared integrator", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 1, hookHeightM: 0, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.trolleyRadiusM).toBeCloseTo(1.0, 3);
            expect(step.state.trolleyVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.trolleyComplete).toBe(true);
        });

        test("hoist using shared integrator", () => {
            const current = { pose: { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 0, timestampS: 0 }, slewVelocityRadPerS: 0, trolleyVelocityMPerS: 0, hoistVelocityMPerS: 0 };
            const target = { slewRad: 0, trolleyRadiusM: 0, hookHeightM: 1, timestampS: 0 };
            const input = { current, target, dt: 2.0, limits, trolleyRangeM: [0, 10] as const, hookHeightRangeM: [0, 10] as const };

            const result = stepSimulation(input);
            const step = result.status === "OK" ? result : (() => { throw new Error(`Expected OK, got ${result.status}: ${result.message}`) })();

            expect(step.state.pose.hookHeightM).toBeCloseTo(1.0, 3);
            expect(step.state.hoistVelocityMPerS).toBeCloseTo(0.0, 3);
            expect(step.hoistComplete).toBe(true);
        });
    });
});
