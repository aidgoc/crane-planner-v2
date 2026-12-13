import { describe, expect, test } from "vitest";
import {
    GMK5250L_1_CHART_CONFIGURATION,
    lookupMobileCraneCapacity,
} from "../../src/mobile/capacity";

describe("M1 mobile crane capacity lookup", () => {
    test("looks up the manufacturer-chart 38.0 m boom / 15 m radius cell", () => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 38.0, radiusM: 15 });

        expect(result).toMatchObject({
            status: "available",
            capacityT: 40.0,
            configuration: GMK5250L_1_CHART_CONFIGURATION,
            source: {
                document: "Grove GMK5250L-1 Product Guide",
                publisher: "Manitowoc",
                page: 17,
            },
        });
    });

    test.each([
        [23.6, 15, 45.0],
        [52.4, 15, 28.5],
        [52.4, 20, 23.5],
    ])("looks up the %s m boom / %i m radius cell", (boomLengthM, radiusM, capacityT) => {
        const result = lookupMobileCraneCapacity({ boomLengthM, radiusM });

        expect(result).toMatchObject({
            status: "available",
            capacityT,
            configuration: GMK5250L_1_CHART_CONFIGURATION,
        });
    });

    test.each([
        [12, 14.5],
        [15, 14.5],
        [20, 14.5],
        [30, 12.1],
    ])("looks up the 70.0 m boom / %i m radius cell", (radiusM, capacityT) => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 70.0, radiusM });

        expect(result).toMatchObject({
            status: "available",
            capacityT,
            configuration: GMK5250L_1_CHART_CONFIGURATION,
        });
    });

    test("returns not available for a blank chart cell, not zero", () => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 13.3, radiusM: 15 });

        expect(result).toMatchObject({
            status: "not-available",
            reason: "blank-cell",
            capacityT: null,
        });
    });

    test("returns not available for an unlisted boom length", () => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 40, radiusM: 15 });

        expect(result).toMatchObject({
            status: "not-available",
            reason: "unlisted-boom-length",
            capacityT: null,
        });
    });

    test("returns not available for an unlisted radius without rounding", () => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 38, radiusM: 15.5 });

        expect(result).toMatchObject({
            status: "not-available",
            reason: "unlisted-radius",
            capacityT: null,
        });
    });

    test("returns not available for an unsupported configuration", () => {
        const result = lookupMobileCraneCapacity({
            boomLengthM: 38,
            radiusM: 15,
            configuration: {
                ...GMK5250L_1_CHART_CONFIGURATION,
                counterweightT: 50,
            },
        });

        expect(result).toMatchObject({
            status: "not-available",
            reason: "unsupported-configuration",
            configuration: GMK5250L_1_CHART_CONFIGURATION,
            requestedConfiguration: {
                counterweightT: 50,
            },
            capacityT: null,
        });
    });

    test.each([
        ["negative boom length", { boomLengthM: -1, radiusM: 15 }],
        ["negative radius", { boomLengthM: 38, radiusM: -1 }],
        ["non-finite boom length", { boomLengthM: Number.NaN, radiusM: 15 }],
        ["non-finite radius", { boomLengthM: 38, radiusM: Number.POSITIVE_INFINITY }],
    ])("rejects %s", (_description, input) => {
        expect(() => lookupMobileCraneCapacity(input)).toThrow(RangeError);
    });
});
