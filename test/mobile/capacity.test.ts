import { describe, expect, test } from "vitest";
import {
    GMK5250L_1_CHART_CONFIGURATION,
    lookupMobileCraneCapacity,
} from "../../src/mobile/capacity";
import { calculateHorizontalDistance } from "../../src/mobile/radius";

const VERIFIED_CHART_CELLS: ReadonlyArray<readonly [number, number, number]> = [
    [13.3, 5, 121.0],
    [13.3, 8, 84.5],
    [13.3, 10, 64.5],
    [23.6, 5, 111.0],
    [23.6, 8, 83.5],
    [23.6, 10, 68.0],
    [23.6, 11, 62.0],
    [23.6, 12, 57.0],
    [23.6, 15, 45.0],
    [23.6, 20, 27.0],
    [38.0, 5, 59.0],
    [38.0, 8, 58.5],
    [38.0, 10, 53.0],
    [38.0, 11, 50.5],
    [38.0, 12, 47.5],
    [38.0, 15, 40.0],
    [38.0, 20, 30.5],
    [38.0, 30, 17.2],
    [52.4, 10, 31.0],
    [52.4, 11, 31.0],
    [52.4, 12, 31.0],
    [52.4, 15, 28.5],
    [52.4, 20, 23.5],
    [52.4, 30, 15.0],
    [70.0, 12, 14.5],
    [70.0, 15, 14.5],
    [70.0, 20, 14.5],
    [70.0, 30, 12.1],
];

describe("M1 mobile crane capacity lookup", () => {
    test.each(VERIFIED_CHART_CELLS)(
        "matches manufacturer chart: %s m boom at %s m radius",
        (boomLengthM, radiusM, capacityT) => {
            const result = lookupMobileCraneCapacity({ boomLengthM, radiusM });

            expect(result).toMatchObject({
                status: "available",
                capacityT,
                configuration: GMK5250L_1_CHART_CONFIGURATION,
            });
        },
    );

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

    test("looks up capacity using a radius calculated from caller coordinates", () => {
        const radiusM = calculateHorizontalDistance(
            { x: 0.1, y: 3.1 },
            { x: 3.1, y: 7.1 },
        );
        const result = lookupMobileCraneCapacity({ boomLengthM: 38.0, radiusM });

        expect(result).toMatchObject({
            status: "available",
            capacityT: 59.0,
            configuration: GMK5250L_1_CHART_CONFIGURATION,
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

    test("returns not available for a radius outside the matching tolerance", () => {
        const result = lookupMobileCraneCapacity({ boomLengthM: 38, radiusM: 15.001 });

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
