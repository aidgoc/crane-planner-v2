import { describe, expect, it } from "vitest";
import { assessedLoadT, describeLiftLoad } from "../../src/tower/liftLoad";

const total = (payloadT: number, riggingT: number, hookBlockT: number) =>
    ({ mode: "total_suspended", payloadT, riggingT, hookBlockT }) as const;

describe("lift load", () => {
    it("uses the payload unchanged in payload mode", () => {
        for (const payloadT of [2, 0, -1]) expect(assessedLoadT({ mode: "payload_only", payloadT })).toBe(payloadT);
    });

    it("adds payload, rigging and hook block in total mode", () => {
        expect(assessedLoadT(total(2, 0.4, 0.25))).toBe(2.65);
        expect(assessedLoadT(total(2, 0, 0))).toBe(2);
        expect(assessedLoadT(total(0.1, 0.2, 0))).toBeCloseTo(0.3, 12);
    });

    it("does not round away a small excess", () => {
        expect(assessedLoadT(total(2, 1.9000000004, 0))).toBeGreaterThan(3.9);
    });

    it("rejects a bad part even when the sum is positive", () => {
        for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
            expect(() => assessedLoadT(total(bad, 5, 5))).toThrow("payload");
            expect(() => assessedLoadT(total(5, bad, 5))).toThrow("rigging");
            expect(() => assessedLoadT(total(5, 5, bad))).toThrow("hook block");
        }
        expect(() => assessedLoadT(total(0, 1, 1))).toThrow("payload");
    });

    it("names the mode and every part with units", () => {
        expect(describeLiftLoad({ mode: "payload_only", payloadT: 2 })).toContain("Payload only: 2 t. Rigging and hook block are not included");
        expect(describeLiftLoad(total(2, 0.4, 0.25))).toBe("Total suspended load: payload 2 t + rigging 0.4 t + hook block 0.25 t = 2.65 t.");
    });
});
