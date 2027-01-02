import { describe, expect, it } from "vitest";
import { evaluateMobileLift } from "../../src/mobile/liftCheck";

const evaluateConfirmedLift = (input: Omit<Parameters<typeof evaluateMobileLift>[0], "chartSetupConfirmed">) =>
    evaluateMobileLift({ ...input, chartSetupConfirmed: true });

describe("evaluateMobileLift", () => {
    it("uses the governing set point at an exact chart radius", () => {
        // HAND CHECK: pick hypot(6,8)=10 m; set hypot(9,12)=15 m; 20+1=21 t; 21/40=52.5%.
        const result = evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 6, y: 8 }, setM: { x: 9, y: 12 }, boomLengthM: 38, loadT: 20, riggingT: 1 });
        expect(result).toMatchObject({ status: "PASS", governingPoint: "set", chartRadiusM: 15, method: "EXACT", capacityT: 40, totalT: 21, utilisation: 0.525 });
    });

    it("fails when the unrounded total exceeds the chart capacity", () => {
        // HAND CHECK: set hypot(12,16)=20 m; 30+1=31 t; 31/30.5=101.639...%.
        const result = evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 6, y: 8 }, setM: { x: 12, y: 16 }, boomLengthM: 38, loadT: 30, riggingT: 1 });
        expect(result).toMatchObject({ status: "FAIL", chartRadiusM: 20, capacityT: 30.5, totalT: 31 });
    });

    it("rounds radius selection upward to a published cell", () => {
        // HAND CHECK: pick radius 5 m; set radius hypot(8.4,11.2)=14 m; next published radius is 15 m, capacity 40 t.
        const result = evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 3, y: 4 }, setM: { x: 8.4, y: 11.2 }, boomLengthM: 38, loadT: 1, riggingT: 0 });
        expect(result).toMatchObject({ status: "PASS", requiredRadiusM: 14, chartRadiusM: 15, method: "NEXT_LARGER", capacityT: 40 });
    });

    it("matches a radius within tolerance before choosing the next larger cell", () => {
        // HAND CHECK: (0.1,0.2)+(9,12) has a computed radius of 15 m within the chart match tolerance.
        const result = evaluateConfirmedLift({ craneM: { x: 0.1, y: 0.2 }, pickM: { x: 0.1, y: 0.2 }, setM: { x: 9.1, y: 12.2 }, boomLengthM: 38, loadT: 1, riggingT: 0 });
        expect(result).toMatchObject({ requiredRadiusM: 15, chartRadiusM: 15, method: "EXACT" });
    });

    it("reports upper and blank-cell chart limits", () => {
        // HAND CHECK: 31 m exceeds the largest published radius 30 m; the 13.3 m row is blank at 11 m.
        expect(evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 0, y: 0 }, setM: { x: 31, y: 0 }, boomLengthM: 38, loadT: 1, riggingT: 0 }).status).toBe("OUT_OF_RANGE");
        expect(evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 11, y: 0 }, setM: { x: 0, y: 0 }, boomLengthM: 13.3, loadT: 1, riggingT: 0 }).status).toBe("OUT_OF_RANGE");
        // HAND CHECK: the 70.0 m row is blank at 5 m and has first capacity at 12 m; radius zero is below chart coverage.
        expect(evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 0, y: 0 }, setM: { x: 0, y: 0 }, boomLengthM: 70, loadT: 1, riggingT: 0 }).status).toBe("OUT_OF_RANGE");
    });

    it("handles unsupported and invalid inputs", () => {
        // HAND CHECK: boom 30 m is absent from the listed boom lengths; invalid load, rigging and coordinates are rejected.
        const base = { craneM: { x: 0, y: 0 }, pickM: { x: 1, y: 0 }, setM: { x: 2, y: 0 }, boomLengthM: 30, loadT: 1, riggingT: 0 };
        expect(evaluateConfirmedLift(base).status).toBe("NOT_CHECKED");
        expect(evaluateConfirmedLift({ ...base, loadT: 0 }).status).toBe("INVALID");
        expect(evaluateConfirmedLift({ ...base, riggingT: -1 }).status).toBe("INVALID");
        expect(evaluateConfirmedLift({ ...base, pickM: { x: Number.NaN, y: 0 } }).status).toBe("INVALID");
    });

    it("does not hide a small excess through rounding", () => {
        // HAND CHECK: capacity is 40 t; 39+1.0000000004=40.0000000004 t, so the lift fails.
        const result = evaluateConfirmedLift({ craneM: { x: 0, y: 0 }, pickM: { x: 0, y: 0 }, setM: { x: 15, y: 0 }, boomLengthM: 38, loadT: 39, riggingT: 1.0000000004 });
        expect(result.status).toBe("FAIL");
    });

    it("requires chart setup confirmation for passing and failing loads", () => {
        const base = { craneM: { x: 0, y: 0 }, pickM: { x: 6, y: 8 }, setM: { x: 9, y: 12 }, boomLengthM: 38, riggingT: 1 };
        const unconfirmedPass = evaluateMobileLift({ ...base, loadT: 20, chartSetupConfirmed: false });
        const unconfirmedFail = evaluateMobileLift({ ...base, loadT: 40, chartSetupConfirmed: false });
        expect(unconfirmedPass).toMatchObject({ status: "NOT_CHECKED", message: "Confirm the crane is set up as the chart states to check capacity.", capacityT: null });
        expect(unconfirmedFail).toMatchObject({ status: "NOT_CHECKED", message: "Confirm the crane is set up as the chart states to check capacity.", capacityT: null });
        expect(evaluateMobileLift({ ...base, loadT: 20, chartSetupConfirmed: true }).status).toBe("PASS");
        expect(evaluateMobileLift({ ...base, loadT: 40, chartSetupConfirmed: true }).status).toBe("FAIL");
    });
});
