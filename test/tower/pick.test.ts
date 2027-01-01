import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import {
    evaluateCrane,
    evaluatePick,
    findCranesPassingAllPicks,
    SIMULATED_WIND_ASSUMPTION,
} from "../../src/tower/pick";
import type {
    CraneEvaluationResult,
    PickConfiguration,
    PickEvaluationFailure,
    PickEvaluationIssue,
    PickEvaluationResult,
    PickEvaluationSuccess,
    PickInput,
} from "../../src/tower/pick";
import type {
    CraneCatalogueEntry,
    TowerCraneCatalogue,
} from "../../src/tower/types";

function loadValidatedCatalogue(): TowerCraneCatalogue {
    const result = loadTowerCatalogue();
    expect(result.ok).toBe(true);

    if (!result.ok) {
        throw new Error(
            `Expected the catalogue to validate, but received: ${JSON.stringify(result.errors)}`,
        );
    }

    return result.catalogue;
}

function findCrane(
    catalogue: TowerCraneCatalogue,
    id: string,
): CraneCatalogueEntry {
    const crane = catalogue.cranes.find((entry) => entry.id === id);

    if (crane === undefined) {
        throw new Error(`The catalogue does not contain ${id}.`);
    }

    return crane;
}

function requireAt<T>(
    items: readonly T[],
    index: number,
    context: string,
): T {
    const value = items[index];

    if (value === undefined) {
        throw new Error(`Expected ${context} at index ${index}.`);
    }

    return value;
}

function expectCraneCounts(
    evaluation: CraneEvaluationResult,
    expected: {
        total: number;
        passed: number;
        failed: number;
        unresolved: number;
    },
): void {
    expect(evaluation.results).toHaveLength(expected.total);
    expect(evaluation.totalCount).toBe(expected.total);
    expect(evaluation.passedCount).toBe(expected.passed);
    expect(evaluation.failedCount).toBe(expected.failed);
    expect(evaluation.unresolvedCount).toBe(expected.unresolved);
    expect(evaluation.totalCount).toBe(
        evaluation.passedCount +
            evaluation.failedCount +
            evaluation.unresolvedCount,
    );
}

function isEvaluatedPick(
    result: PickEvaluationResult,
): result is PickEvaluationSuccess {
    return result.status === "PASS" || result.status === "FAIL";
}

function expectEvaluated(
    result: PickEvaluationResult,
): PickEvaluationSuccess {
    expect(isEvaluatedPick(result)).toBe(true);

    if (!isEvaluatedPick(result)) {
        throw new Error(
            `Expected an evaluated pick, received ${result.status}: ${result.message}`,
        );
    }

    return result;
}

function expectFailure(
    result: PickEvaluationResult,
    status: PickEvaluationFailure["status"],
    issue: PickEvaluationIssue,
): PickEvaluationFailure {
    expect(result.status).toBe(status);

    if (isEvaluatedPick(result)) {
        throw new Error(`Expected ${status}, received ${result.status}.`);
    }

    expect(result.issue).toBe(issue);
    expect(result.message.length).toBeGreaterThan(0);
    expect(result.capacityT).toBeNull();
    expect(result.chartRadiusM).toBeNull();
    expect(result.method).toBeNull();
    expect(result.windFactor).toBeNull();
    expect(result.adjustedCapacityT).toBeNull();
    expect(result.utilisationPct).toBeNull();
    return result;
}

function pickWithLoad(loadT: unknown, radiusM = 30): PickInput {
    return {
        radiusM,
        loadT: loadT as number,
    };
}

function pickWithRadius(radiusM: unknown): PickInput {
    return {
        radiusM: radiusM as number,
        loadT: 1,
    };
}

function configurationWithJib(jibM: unknown): PickConfiguration {
    return {
        jibM: jibM as number,
    };
}

function truncatedThirtyMetreChart(
    source: CraneCatalogueEntry,
): CraneCatalogueEntry {
    return {
        ...source,
        loadChart: source.loadChart.map((row) =>
            row.jibM.value === 30
                ? {
                      ...row,
                      points: row.points.filter(
                          (point) => point.radiusM.value < 30,
                      ),
                  }
                : row,
        ),
    };
}

describe("December 11 acceptance", () => {
    // Source: Potain MCT 88 technical documentation, 2006 edition
    // (02D_FEM1001mt_MCT88_2006_40-21.pdf), PDF page 4,
    // upper 5 t hook table.
    //
    // Published capacity at 30 m = 2.50 t.
    // Wind factor = 1.0, so adjusted capacity = 2.50 * 1.0 = 2.50 t.
    // Utilisation = (4.00 / 2.50) * 100 = 160%.
    test("4 t at 30 m returns 2.50 t, 160% and FAIL", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                {
                    id: "dec-11",
                    radiusM: 30,
                    loadT: 4,
                },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("FAIL");
        expect(result.pickId).toBe("dec-11");
        expect(result.jibM).toBe(30);
        expect(result.requestedRadiusM).toBe(30);
        expect(result.chartRadiusM).toBe(30);
        expect(result.capacityT).toBe(2.5);
        expect(result.effectiveWindKmh).toBeNull();
        expect(result.windFactor).toBe(1);
        expect(result.adjustedCapacityT).toBe(2.5);
        expect(result.utilisationPct).toBe(160);
        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT88_2006_40-21"),
            page: 4,
        });
        expect(result.source.section).toBe("Load curves - upper 5 t hook table");
    });

    test("2.5 t at 20 m returns 3.90 t, about 64.103% and PASS", () => {
        // 2.5 / 3.90 * 100 = 64.1025641025641%.
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 20, loadT: 2.5 },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("PASS");
        expect(result.chartRadiusM).toBe(20);
        expect(result.capacityT).toBe(3.9);
        expect(result.windFactor).toBe(1);
        expect(result.adjustedCapacityT).toBe(3.9);
        expect(result.utilisationPct).toBeCloseTo(64.1025641025641, 12);
    });

    test("3.0 t at 25 m returns 3.00 t, 100% and PASS", () => {
        // 3.0 / 3.00 * 100 = 100%. Exactly 100% passes.
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 25, loadT: 3 },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("PASS");
        expect(result.chartRadiusM).toBe(25);
        expect(result.capacityT).toBe(3);
        expect(result.adjustedCapacityT).toBe(3);
        expect(result.utilisationPct).toBe(100);
    });
});

describe("wind threshold policy", () => {
    const windCases: ReadonlyArray<
        readonly [
            string,
            number | null | undefined,
            number | null,
            number,
            number,
        ]
    > = [
        ["zero", 0, 0, 1, 2.5],
        ["just below 20", 20 - 1e-12, 20 - 1e-12, 1, 2.5],
        ["exactly 20", 20, 20, 0.8, 2],
        ["above 20", 21, 21, 0.8, 2],
        ["undefined", undefined, null, 1, 2.5],
        ["null", null, null, 1, 2.5],
    ];

    test.each(windCases)(
        "uses the documented factor for %s wind",
        (_label, windKmh, expectedWind, expectedFactor, expectedCapacity) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, "potain-mct-88");

            const result = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 1, windKmh },
                    { jibM: 30 },
                ),
            );

            expect(result.effectiveWindKmh).toBe(expectedWind);
            expect(result.windFactor).toBe(expectedFactor);
            expect(result.adjustedCapacityT).toBe(expectedCapacity);
        },
    );

    test("20 km/h and 2.00 t is exactly 100% and PASS", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 2, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("PASS");
        expect(result.adjustedCapacityT).toBe(2);
        expect(result.utilisationPct).toBe(100);
    });

    test("20 km/h and 2.01 t is above 100% and FAIL", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 2.01, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("FAIL");
        expect(result.adjustedCapacityT).toBe(2);
        expect(result.utilisationPct).toBeCloseTo(100.5, 12);
    });

    test("20 km/h and 2.50 t is 125% and FAIL", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 2.5, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(result.status).toBe("FAIL");
        expect(result.adjustedCapacityT).toBe(2);
        expect(result.utilisationPct).toBe(125);
    });

    test("retains conservative FAIL at a floating-point wind-adjusted capacity boundary", () => {
        // Source: Potain MCT 88 2006 datasheet, PDF p. 4, upper 5 t hook table:
        // 52 m jib, 50 m radius -> 1.15 t.
        //
        // Mathematically, 1.15 t x 0.8 = 0.92 t. JavaScript binary
        // floating-point arithmetic represents this product as
        // 0.9199999999999999 t. The requested 0.92 t load therefore exceeds
        // the unrounded adjusted capacity. The existing comparison
        // conservatively returns FAIL. This regression records that behaviour
        // without introducing rounding or a tolerance that could convert an
        // over-capacity lift into PASS.
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 50, loadT: 0.92, windKmh: 20 },
                { jibM: 52 },
            ),
        );

        expect(result.status).toBe("FAIL");
        expect(result.capacityT).toBe(1.15);
        expect(result.chartRadiusM).toBe(50);
        expect(result.method).toBe("EXACT");
        expect(result.effectiveWindKmh).toBe(20);
        expect(result.windFactor).toBe(0.8);
        expect(result.adjustedCapacityT).toBe(0.9199999999999999);
        expect(result.adjustedCapacityT).toBeLessThan(0.92);
        expect(result.utilisationPct).toBeGreaterThan(100);
        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT88_2006_40-21"),
            page: 4,
        });
        expect(result.source.section).toBe("Load curves - upper 5 t hook table");
        expect(result.chartRadiusProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
        expect(result.capacityProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
    });

    test("applies derating exactly once", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 20 },
                { jibM: 30, windKmh: 20 },
            ),
        );

        expect(result.windFactor).toBe(0.8);
        expect(result.adjustedCapacityT).toBe(2);
        expect(result.adjustedCapacityT).not.toBe(1.6);
    });

    const invalidWinds: ReadonlyArray<readonly [string, unknown]> = [
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "20"],
        ["object", {}],
    ];

    test.each(invalidWinds)("rejects %s wind", (_label, windKmh) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                {
                    radiusM: 30,
                    loadT: 1,
                    windKmh: windKmh as number,
                },
                { jibM: 30 },
            ),
            "INVALID",
            "invalid-wind",
        );
    });
});

describe("wind override semantics", () => {
    test("per-pick omission inherits configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1 },
                { jibM: 30, windKmh: 25 },
            ),
        );

        expect(result.effectiveWindKmh).toBe(25);
        expect(result.windFactor).toBe(0.8);
        expect(result.adjustedCapacityT).toBe(2);
    });

    test("defined per-pick wind overrides configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 10 },
                { jibM: 30, windKmh: 25 },
            ),
        );

        expect(result.effectiveWindKmh).toBe(10);
        expect(result.windFactor).toBe(1);
        expect(result.adjustedCapacityT).toBe(2.5);
    });

    test("per-pick null disables configuration wind derating", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: null },
                { jibM: 30, windKmh: 25 },
            ),
        );

        expect(result.effectiveWindKmh).toBeNull();
        expect(result.windFactor).toBe(1);
        expect(result.adjustedCapacityT).toBe(2.5);
    });

    test("valid per-pick wind overrides an invalid configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 10 },
                { jibM: 30, windKmh: -1 },
            ),
        );

        expect(result.effectiveWindKmh).toBe(10);
        expect(result.windFactor).toBe(1);
    });

    test("invalid per-pick wind overrides valid configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: -1 },
                { jibM: 30, windKmh: 25 },
            ),
            "INVALID",
            "invalid-wind",
        );
    });

    test("undefined per-pick and undefined configuration wind use factor 1", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: undefined },
                { jibM: 30, windKmh: undefined },
            ),
        );

        expect(result.effectiveWindKmh).toBeNull();
        expect(result.windFactor).toBe(1);
    });

    test("configuration zero wind is valid and uses factor 1", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1 },
                { jibM: 30, windKmh: 0 },
            ),
        );

        expect(result.effectiveWindKmh).toBe(0);
        expect(result.windFactor).toBe(1);
    });
});

describe("invalid load and precedence", () => {
    const invalidLoads: ReadonlyArray<readonly [string, unknown]> = [
        ["zero", 0],
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "4"],
        ["null", null],
        ["undefined", undefined],
    ];

    test.each(invalidLoads)("rejects a %s load", (_label, loadT) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(crane, pickWithLoad(loadT), { jibM: 30 }),
            "INVALID",
            "invalid-load",
        );
    });

    test("invalid load takes precedence over invalid wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 0, windKmh: -1 },
                { jibM: 30 },
            ),
            "INVALID",
            "invalid-load",
        );
    });
});

describe("capacity failure propagation", () => {
    const invalidRadii: ReadonlyArray<readonly [string, unknown]> = [
        ["zero", 0],
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "30"],
        ["null", null],
    ];

    test.each(invalidRadii)("propagates an invalid %s radius", (_label, radius) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(crane, pickWithRadius(radius), { jibM: 30 }),
            "INVALID",
            "invalid-radius",
        );
    });

    const invalidJibs: ReadonlyArray<readonly [string, unknown]> = [
        ["zero", 0],
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "30"],
        ["null", null],
    ];

    test.each(invalidJibs)("propagates an invalid %s jib", (_label, jib) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1 },
                configurationWithJib(jib),
            ),
            "INVALID",
            "invalid-jib",
        );
    });

    test("propagates an unpublished jib", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 20, loadT: 1 },
                { jibM: 32.5 },
            ),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test("propagates a jib above the published maximum", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 20, loadT: 1 },
                { jibM: 53 },
            ),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test("propagates a radius below the published minimum", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 2.69, loadT: 1 },
                { jibM: 30 },
            ),
            "OUT_OF_RANGE",
            "radius-below-minimum",
        );
    });

    test("propagates a radius above the installed jib", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 30 + 1e-12, loadT: 1 },
                { jibM: 30 },
            ),
            "OUT_OF_RANGE",
            "radius-above-jib",
        );
    });

    test("propagates a radius beyond the published chart coverage", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = truncatedThirtyMetreChart(
            findCrane(catalogue, "potain-mct-88"),
        );

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 29.5, loadT: 1 },
                { jibM: 30 },
            ),
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
        );
    });

    test("propagates missing required source metadata without passing or selecting", () => {
        const catalogue = loadValidatedCatalogue();
        const sourceCrane = findCrane(catalogue, "potain-mct-88");
        const malformedCrane: CraneCatalogueEntry = {
            ...sourceCrane,
            sources: Object.fromEntries(
                Object.entries(sourceCrane.sources).filter(
                    ([id]) => id !== "datasheetLoadCharts",
                ),
            ),
        };
        const before = structuredClone(malformedCrane);
        const picks: readonly PickInput[] = [{ radiusM: 20, loadT: 2.5 }];

        const pick = expectFailure(
            evaluatePick(
                malformedCrane,
                { radiusM: 20, loadT: 2.5 },
                { jibM: 30 },
            ),
            "INVALID",
            "missing-source-metadata",
        );
        expect(pick).not.toHaveProperty("source");
        expect(pick.capacityT).toBeNull();
        expect(pick.chartRadiusM).toBeNull();
        expect(pick.method).toBeNull();

        const evaluation = evaluateCrane(malformedCrane, picks, { jibM: 30 });
        expectCraneCounts(evaluation, {
            total: 1,
            passed: 0,
            failed: 0,
            unresolved: 1,
        });
        expect(evaluation.allPass).toBe(false);
        expectFailure(
            requireAt(
                evaluation.results,
                0,
                "missing-source aggregate result",
            ),
            "INVALID",
            "missing-source-metadata",
        );

        expect(
            findCranesPassingAllPicks([malformedCrane], picks, { jibM: 30 }),
        ).toEqual([]);
        expect(malformedCrane).toEqual(before);
    });
});

describe("JASO unsupported precedence", () => {
    const jasoIds = [
        "jaso-j438pa-2r-td-213",
        "jaso-j438pa-2r-2r-213",
    ] as const;

    test.each(jasoIds)("%s is unsupported", (id) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, id);

        const result = expectFailure(
            evaluatePick(crane, { radiusM: 30, loadT: 1 }, { jibM: 30 }),
            "UNSUPPORTED",
            "unsupported-crane-type",
        );

        expect(result.loadT).toBeNull();
        expect(result.requestedRadiusM).toBeNull();
        expect(result.effectiveWindKmh).toBeNull();
    });

    test.each(jasoIds)(
        "%s rejects invalid load, wind, jib and radius as unsupported",
        (id) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, id);

            const result = expectFailure(
                evaluatePick(
                    crane,
                    {
                        radiusM: Number.NaN,
                        loadT: 0,
                        windKmh: -1,
                    },
                    { jibM: 32.5 },
                ),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );

            expect(result.loadT).toBeNull();
            expect(result.requestedRadiusM).toBeNull();
        },
    );
});

describe("verdict boundaries and derived values", () => {
    test("a load immediately above adjusted capacity fails", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const justAbove = 2 * (1 + Number.EPSILON);

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: justAbove, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(justAbove).toBeGreaterThan(2);
        expect(result.status).toBe("FAIL");
        expect(result.utilisationPct).toBeGreaterThan(100);
    });

    test("a load immediately below adjusted capacity passes", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const justBelow = 2 * (1 - Number.EPSILON / 2);

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: justBelow, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(justBelow).toBeLessThan(2);
        expect(result.status).toBe("PASS");
        expect(result.utilisationPct).toBeLessThan(100);
    });

    test("rejects a non-finite derived utilisation", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: Number.MAX_VALUE },
                { jibM: 30 },
            ),
            "INVALID",
            "non-finite-derived-value",
        );
    });

    test("uses and preserves the default jib provenance", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(crane, { radiusM: 20, loadT: 2.5 }),
        );

        expect(result.jibM).toBe(30);
        expect(result.usedDefaultJib).toBe(true);
        expect(result.defaultJibProvenance).toMatchObject({
            kind: "indicative",
        });

        if (result.defaultJibProvenance?.kind === "indicative") {
            expect(result.defaultJibProvenance.basis).toContain(
                "project configuration default",
            );
        }
    });
});

describe("model-specific selection and provenance", () => {
    test("MCT 85 F5 uses the 3.02 t chart point at 25 m", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-85-f5");
        const tipSummary = crane.tipLoadByJib.find(
            (entry) => entry.jibM.value === 25,
        );

        expect(tipSummary?.tipT.value).toBe(3);

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 25, loadT: 3.02 },
                { jibM: 25 },
            ),
        );

        expect(result.status).toBe("PASS");
        expect(result.capacityT).toBe(3.02);
        expect(result.capacityT).not.toBe(tipSummary?.tipT.value);
        expect(result.utilisationPct).toBe(100);
        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT85F5_2026_05-0"),
            page: 3,
        });
    });

    test("MCT 88 preserves the selected chart-point provenance", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 28, loadT: 2.5 },
                { jibM: 30 },
            ),
        );

        expect(result.requestedRadiusM).toBe(28);
        expect(result.chartRadiusM).toBe(29);
        expect(result.method).toBe("NEXT_LARGER");
        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT88_2006_40-21"),
            page: 4,
        });
        expect(result.chartRadiusProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
        expect(result.capacityProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
    });

    test.each([
        ["potain-mc-85a", 'fourFallCharts["Potain MC 85A"]'],
        ["potain-mci85-a-b", 'fourFallCharts["Potain MCi85 A/B"]'],
    ] as const)(
        "%s pick retains Issue #33 source metadata",
        (craneId, section) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, craneId);

            const result = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 2 },
                    { jibM: 30 },
                ),
            );

            expect(result.status).toBe("PASS");
            expect(result.sourceId).toBe("loadChartIssueComment");
            expect(result.source).toMatchObject({
                kind: "issueComment",
                issue: 33,
                commentId: 8138940812,
                attribution:
                    "Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests",
                section,
                url: "https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812",
            });
            expect(result.source).not.toHaveProperty("document");
            expect(result.source).not.toHaveProperty("page");
            expect(result.chartRadiusProvenance.sourceId).toBe(
                "loadChartIssueComment",
            );
            expect(result.capacityProvenance.sourceId).toBe(
                "loadChartIssueComment",
            );
        },
    );

    test("labels wind as a separate SIMULATED / INDICATIVE assumption", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 20 },
                { jibM: 30 },
            ),
        );

        expect(result.windAssumption).toBe(SIMULATED_WIND_ASSUMPTION);
        expect(result.windAssumption).toMatchObject({
            kind: "SIMULATED",
            provenance: "INDICATIVE",
            thresholdKmh: 20,
            aboveThresholdFactor: 0.8,
        });
        expect(result.windAssumption.note).toContain(
            "not a manufacturer-published wind limit",
        );
        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({ page: 4 });
    });
});

describe("determinism and immutability", () => {
    test("returns equal but separate results for repeated calls", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const first = evaluatePick(
            crane,
            { radiusM: 28, loadT: 2.5, windKmh: 20 },
            { jibM: 30 },
        );
        const second = evaluatePick(
            crane,
            { radiusM: 28, loadT: 2.5, windKmh: 20 },
            { jibM: 30 },
        );

        expect(second).toEqual(first);
        expect(second).not.toBe(first);
    });

    test("does not mutate the catalogue, pick or configuration", () => {
        const catalogue = loadValidatedCatalogue();
        const catalogueBefore = structuredClone(catalogue);
        const crane = findCrane(catalogue, "potain-mct-88");
        const pick: PickInput = {
            id: "immutability",
            radiusM: 30,
            loadT: 4,
            windKmh: 20,
        };
        const configuration: PickConfiguration = {
            jibM: 30,
            windKmh: 25,
        };
        const pickBefore = structuredClone(pick);
        const configurationBefore = structuredClone(configuration);

        evaluatePick(crane, pick, configuration);
        evaluatePick(crane, { radiusM: 30, loadT: 0 }, configuration);
        evaluatePick(crane, { radiusM: 30, loadT: 1, windKmh: -1 });

        expect(catalogue).toEqual(catalogueBefore);
        expect(pick).toEqual(pickBefore);
        expect(configuration).toEqual(configurationBefore);
    });
});

describe("wind assumption hardening", () => {
    test("freezes the simulated wind assumption at runtime", () => {
        expect(Object.isFrozen(SIMULATED_WIND_ASSUMPTION)).toBe(true);

        expect(
            Reflect.set(SIMULATED_WIND_ASSUMPTION, "thresholdKmh", 25),
        ).toBe(false);
        expect(
            Reflect.set(SIMULATED_WIND_ASSUMPTION, "aboveThresholdFactor", 0.5),
        ).toBe(false);
        expect(
            Reflect.set(SIMULATED_WIND_ASSUMPTION, "note", "changed"),
        ).toBe(false);

        expect(SIMULATED_WIND_ASSUMPTION.thresholdKmh).toBe(20);
        expect(SIMULATED_WIND_ASSUMPTION.aboveThresholdFactor).toBe(0.8);
        expect(SIMULATED_WIND_ASSUMPTION.note).toContain(
            "Project wind assumption",
        );
    });

    test("uses the frozen threshold and factor for derating", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        // 2.50 t base capacity at the 30 m jib tip.
        // Below 20 km/h: 2.50 t. At 20 km/h: 2.50 * 0.8 = 2.00 t.
        const below = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 2.5, windKmh: 19.999999 },
                { jibM: 30 },
            ),
        );
        const atThreshold = expectEvaluated(
            evaluatePick(
                crane,
                {
                    radiusM: 30,
                    loadT: 2.5,
                    windKmh: SIMULATED_WIND_ASSUMPTION.thresholdKmh,
                },
                { jibM: 30 },
            ),
        );

        expect(below.windFactor).toBe(1);
        expect(below.adjustedCapacityT).toBe(2.5);
        expect(atThreshold.windFactor).toBe(
            SIMULATED_WIND_ASSUMPTION.aboveThresholdFactor,
        );
        expect(atThreshold.adjustedCapacityT).toBeCloseTo(2, 12);
    });
});

describe("multiple-pick aggregation", () => {
    // Source: Potain MCT 88 technical documentation, 2006 edition
    // (02D_FEM1001mt_MCT88_2006_40-21.pdf), PDF p. 4, upper 5 t hook table.
    //
    // P1: 2.50 / 3.90 * 100 = 64.102564...% -> PASS
    // P2: 3.00 / 3.00 * 100 = 100% -> PASS
    // P3: 4.00 / 2.50 * 100 = 160% -> FAIL
    test("aggregates the required PASS/PASS/FAIL three-pick case", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "P1", radiusM: 20, loadT: 2.5 },
                { id: "P2", radiusM: 25, loadT: 3 },
                { id: "P3", radiusM: 30, loadT: 4 },
            ],
            { jibM: 30 },
        );

        expect(evaluation.craneId).toBe("potain-mct-88");
        expect(evaluation.modelId).toBe("potain-mct-88");
        expectCraneCounts(evaluation, {
            total: 3,
            passed: 2,
            failed: 1,
            unresolved: 0,
        });
        expect(evaluation.allPass).toBe(false);
        expect(evaluation.results.map((result) => result.status)).toEqual([
            "PASS",
            "PASS",
            "FAIL",
        ]);
        expect(evaluation.results.map((result) => result.pickId)).toEqual([
            "P1",
            "P2",
            "P3",
        ]);

        const p1 = expectEvaluated(
            requireAt(evaluation.results, 0, "three-pick first result"),
        );
        const p2 = expectEvaluated(
            requireAt(evaluation.results, 1, "three-pick second result"),
        );
        const p3 = expectEvaluated(
            requireAt(evaluation.results, 2, "three-pick third result"),
        );

        expect(p1.capacityT).toBe(3.9);
        expect(p1.utilisationPct).toBeCloseTo((2.5 / 3.9) * 100, 12);
        expect(p2.capacityT).toBe(3);
        expect(p2.utilisationPct).toBe(100);
        expect(p3.capacityT).toBe(2.5);
        expect(p3.utilisationPct).toBe(160);
        expect(p3.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT88_2006_40-21"),
            page: 4,
        });
    });

    test("aggregates the three-pick all-PASS case", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "P1", radiusM: 20, loadT: 2.5 },
                { id: "P2", radiusM: 25, loadT: 3 },
                { id: "P3", radiusM: 30, loadT: 2.5 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 3,
            passed: 3,
            failed: 0,
            unresolved: 0,
        });
        expect(evaluation.allPass).toBe(true);

        const p3 = expectEvaluated(
            requireAt(evaluation.results, 2, "all-pass third result"),
        );
        expect(p3.capacityT).toBe(2.5);
        expect(p3.utilisationPct).toBe(100);
        expect(p3.status).toBe("PASS");
    });

    test("continues after a failing pick and retains every result", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "fails-first", radiusM: 30, loadT: 4 },
                { id: "passes-second", radiusM: 20, loadT: 2.5 },
                { id: "passes-third", radiusM: 25, loadT: 3 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 3,
            passed: 2,
            failed: 1,
            unresolved: 0,
        });
        expect(evaluation.results.map((result) => result.status)).toEqual([
            "FAIL",
            "PASS",
            "PASS",
        ]);
        expect(evaluation.allPass).toBe(false);
    });
});

describe("crane selection", () => {
    // Source distinction:
    // - MCT 88 2006 datasheet, PDF p. 4, upper 5 t table:
    //   25 m jib endpoint -> 3.00 t.
    // - MCT 85 F5 datasheet, PDF p. 3 chart:
    //   25 m jib endpoint -> 3.02 t. The p. 1 tip summary says 3.00 t and
    //   must not be substituted for the chart point.
    //
    // At 3.01 t: MCT 88 fails (3.01 > 3.00), MCT 85 F5 passes (3.01 <= 3.02).
    test("selects only the MCT 85 F5 for 3.01 t at 25 m on a 25 m jib", () => {
        const catalogue = loadValidatedCatalogue();
        const picks: readonly PickInput[] = [
            { id: "model-specific", radiusM: 25, loadT: 3.01 },
        ];
        const configuration: PickConfiguration = { jibM: 25 };

        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            picks,
            configuration,
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual([
            "potain-mct-85-f5",
        ]);

        const selection = requireAt(
            selections,
            0,
            "MCT 85 F5 selection",
        );
        expect(selection.evaluation.allPass).toBe(true);
        expectCraneCounts(selection.evaluation, {
            total: 1,
            passed: 1,
            failed: 0,
            unresolved: 0,
        });

        const selected = expectEvaluated(
            requireAt(
                selection.evaluation.results,
                0,
                "MCT 85 F5 selected pick",
            ),
        );
        expect(selected.craneId).toBe("potain-mct-85-f5");
        expect(selected.jibM).toBe(25);
        expect(selected.chartRadiusM).toBe(25);
        expect(selected.capacityT).toBe(3.02);
        expect(selected.capacityT).not.toBe(3);
        expect(selected.utilisationPct).toBeCloseTo((3.01 / 3.02) * 100, 12);
        expect(selected.status).toBe("PASS");
        expect(selected.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT85F5_2026_05-0"),
            page: 3,
        });

        const mct88Evaluation = evaluateCrane(
            findCrane(catalogue, "potain-mct-88"),
            picks,
            configuration,
        );
        expectCraneCounts(mct88Evaluation, {
            total: 1,
            passed: 0,
            failed: 1,
            unresolved: 0,
        });
        const mct88 = expectEvaluated(
            requireAt(mct88Evaluation.results, 0, "MCT 88 evaluated pick"),
        );
        expect(mct88.status).toBe("FAIL");
        expect(mct88.capacityT).toBe(3);
        expect(mct88.utilisationPct).toBeCloseTo((3.01 / 3) * 100, 12);

        const jasoEntries = catalogue.cranes.filter(
            (crane) => crane.craneType === "luffing-jib",
        );
        expect(jasoEntries).toHaveLength(2);

        for (const jaso of jasoEntries) {
            const evaluation = evaluateCrane(jaso, picks, configuration);
            expectCraneCounts(evaluation, {
                total: 1,
                passed: 0,
                failed: 0,
                unresolved: 1,
            });
            expect(evaluation.allPass).toBe(false);
            expectFailure(
                requireAt(evaluation.results, 0, "JASO evaluated pick"),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
        }
    });

    test("selects all supported Potain cranes when all pass", () => {
        const catalogue = loadValidatedCatalogue();
        const expectedIds = catalogue.cranes
            .filter((crane) => crane.craneType === "trolley-jib")
            .map((crane) => crane.id);

        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            [{ radiusM: 25, loadT: 2.9 }],
            { jibM: 25 },
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual(
            expectedIds,
        );
        expect(selections).toHaveLength(4);

        for (const selection of selections) {
            expect(selection.evaluation.allPass).toBe(true);
            expect(selection.evaluation.passedCount).toBe(1);
        }
    });

    test("selects the MCT 88 and excludes unsupported supplied candidates", () => {
        // The real charts are identical except at the 25 m endpoint, where the
        // MCT 85 F5 is higher. No real-data case makes the MCT 88 pass while
        // the MCT 85 F5 fails. This test restricts the candidate list rather
        // than inventing a chart difference.
        const catalogue = loadValidatedCatalogue();
        const mct88 = findCrane(catalogue, "potain-mct-88");
        const jasoEntries = catalogue.cranes.filter(
            (crane) => crane.craneType === "luffing-jib",
        );

        const selections = findCranesPassingAllPicks(
            [mct88, ...jasoEntries],
            [{ radiusM: 20, loadT: 2.5 }],
            { jibM: 30 },
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual([
            "potain-mct-88",
        ]);
        expect(
            requireAt(selections, 0, "MCT 88-only selection").evaluation
                .allPass,
        ).toBe(true);
    });

    test("returns no crane when no candidate passes", () => {
        const catalogue = loadValidatedCatalogue();

        // MCT 88 25 m endpoint = 3.00 t; MCT 85 F5 25 m endpoint = 3.02 t.
        // 3.03 t exceeds both, while the JASO entries are unsupported.
        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            [{ radiusM: 25, loadT: 3.03 }],
            { jibM: 25 },
        );

        expect(selections).toEqual([]);
    });

    test("returns no crane when all candidates are unsupported", () => {
        const catalogue = loadValidatedCatalogue();
        const jasoEntries = catalogue.cranes.filter(
            (crane) => crane.craneType === "luffing-jib",
        );

        const selections = findCranesPassingAllPicks(
            jasoEntries,
            [{ radiusM: 30, loadT: 1 }],
            { jibM: 30 },
        );

        expect(selections).toEqual([]);
    });

    test("returns no crane for an empty candidate list", () => {
        const selections = findCranesPassingAllPicks(
            [],
            [{ radiusM: 20, loadT: 1 }],
            { jibM: 30 },
        );

        expect(selections).toEqual([]);
    });

    test("returns no crane for an empty pick list", () => {
        const catalogue = loadValidatedCatalogue();

        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            [],
            { jibM: 30 },
        );

        expect(selections).toEqual([]);
    });

    test("returns no crane for an explicit unpublished jib on exact-jib models", () => {
        const catalogue = loadValidatedCatalogue();
        const picks: readonly PickInput[] = [{ radiusM: 20, loadT: 1 }];
        const exactJibCranes = catalogue.cranes.filter(
            (crane) =>
                crane.id !== "potain-mc-85a" &&
                crane.id !== "potain-mci85-a-b",
        );

        const selections = findCranesPassingAllPicks(
            exactJibCranes,
            picks,
            { jibM: 32.5 },
        );
        expect(selections).toEqual([]);

        const evaluation = evaluateCrane(
            findCrane(catalogue, "potain-mct-88"),
            picks,
            { jibM: 32.5 },
        );
        expectCraneCounts(evaluation, {
            total: 1,
            passed: 0,
            failed: 0,
            unresolved: 1,
        });
        expectFailure(
            requireAt(evaluation.results, 0, "unpublished-jib result"),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test("uses each candidate's default jib and retains its provenance", () => {
        const catalogue = loadValidatedCatalogue();

        const selections = findCranesPassingAllPicks(catalogue.cranes, [
            { radiusM: 20, loadT: 2.5 },
        ]);
        const expectedIds = catalogue.cranes
            .filter((crane) => crane.craneType === "trolley-jib")
            .map((crane) => crane.id);

        expect(selections.map((selection) => selection.crane.id)).toEqual(
            expectedIds,
        );

        for (const selection of selections) {
            const evaluation = selection.evaluation;
            expect(evaluation.allPass).toBe(true);

            for (const result of evaluation.results) {
                const evaluated = expectEvaluated(result);
                expect(evaluated.jibM).toBe(selection.crane.defaultJibM.value);
                expect(evaluated.usedDefaultJib).toBe(true);
                expect(evaluated.defaultJibProvenance).not.toBeNull();
                expect(evaluated.defaultJibProvenance?.kind).toBe("indicative");
            }
        }
    });

    test("preserves catalogue candidate order", () => {
        const catalogue = loadValidatedCatalogue();
        const expectedOrder = catalogue.cranes
            .filter((crane) => crane.craneType === "trolley-jib")
            .map((crane) => crane.id);

        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            [{ radiusM: 20, loadT: 2.5 }],
            { jibM: 30 },
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual(
            expectedOrder,
        );
    });

    test("uses per-pick wind overrides when selecting", () => {
        const catalogue = loadValidatedCatalogue();
        const picks: readonly PickInput[] = [
            { id: "inherits", radiusM: 20, loadT: 3 },
            { id: "disables", radiusM: 25, loadT: 3.01, windKmh: null },
        ];

        // Configuration wind 20 km/h: the first pick uses 3.90 * 0.8 = 3.12 t.
        // The second pick disables derating and uses 3.02 t on the MCT 85 F5.
        // The MCT 88 fails the second pick at 3.00 t.
        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            picks,
            { jibM: 25, windKmh: 20 },
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual([
            "potain-mct-85-f5",
        ]);
        const selection = requireAt(
            selections,
            0,
            "wind-override crane selection",
        );
        expectCraneCounts(selection.evaluation, {
            total: 2,
            passed: 2,
            failed: 0,
            unresolved: 0,
        });

        const inherited = expectEvaluated(
            requireAt(
                selection.evaluation.results,
                0,
                "inherited-wind result",
            ),
        );
        const disabled = expectEvaluated(
            requireAt(
                selection.evaluation.results,
                1,
                "disabled-wind result",
            ),
        );

        expect(inherited.effectiveWindKmh).toBe(20);
        expect(inherited.windFactor).toBe(0.8);
        expect(inherited.adjustedCapacityT).toBeCloseTo(3.12, 12);
        expect(disabled.effectiveWindKmh).toBeNull();
        expect(disabled.windFactor).toBe(1);
        expect(disabled.capacityT).toBe(3.02);
    });
});

describe("aggregate boundary cases", () => {
    test("aggregates PASS plus INVALID without counting it as a failure", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 20, loadT: 2.5 },
                { radiusM: 30, loadT: 0 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 1,
            failed: 0,
            unresolved: 1,
        });
        expect(evaluation.results.map((result) => result.status)).toEqual([
            "PASS",
            "INVALID",
        ]);
        expect(evaluation.allPass).toBe(false);
        expectFailure(
            requireAt(evaluation.results, 1, "PASS plus INVALID result"),
            "INVALID",
            "invalid-load",
        );
    });

    test("aggregates PASS plus OUT_OF_RANGE without a usable result", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 20, loadT: 2.5 },
                { radiusM: 2.69, loadT: 1 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 1,
            failed: 0,
            unresolved: 1,
        });
        expect(evaluation.allPass).toBe(false);
        expectFailure(
            requireAt(
                evaluation.results,
                1,
                "PASS plus OUT_OF_RANGE result",
            ),
            "OUT_OF_RANGE",
            "radius-below-minimum",
        );
    });

    test("aggregates PASS plus FAIL", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 20, loadT: 2.5 },
                { radiusM: 30, loadT: 4 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 1,
            failed: 1,
            unresolved: 0,
        });
        expect(evaluation.allPass).toBe(false);
    });

    test("aggregates all INVALID picks", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 30, loadT: 0 },
                { radiusM: 30, loadT: -1 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 0,
            failed: 0,
            unresolved: 2,
        });
        expect(evaluation.allPass).toBe(false);

        for (const result of evaluation.results) {
            expectFailure(result, "INVALID", "invalid-load");
        }
    });

    test("aggregates all OUT_OF_RANGE picks", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 2.69, loadT: 1 },
                { radiusM: 31, loadT: 1 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 0,
            failed: 0,
            unresolved: 2,
        });
        expect(evaluation.allPass).toBe(false);
        expectFailure(
            requireAt(
                evaluation.results,
                0,
                "first OUT_OF_RANGE result",
            ),
            "OUT_OF_RANGE",
            "radius-below-minimum",
        );
        expectFailure(
            requireAt(
                evaluation.results,
                1,
                "second OUT_OF_RANGE result",
            ),
            "OUT_OF_RANGE",
            "radius-above-jib",
        );
    });

    test("aggregates all UNSUPPORTED picks", () => {
        const catalogue = loadValidatedCatalogue();
        const jaso = findCrane(catalogue, "jaso-j438pa-2r-td-213");

        const evaluation = evaluateCrane(
            jaso,
            [
                { radiusM: 30, loadT: 1 },
                { radiusM: 40, loadT: 2 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 0,
            failed: 0,
            unresolved: 2,
        });
        expect(evaluation.allPass).toBe(false);

        for (const result of evaluation.results) {
            expectFailure(result, "UNSUPPORTED", "unsupported-crane-type");
        }
    });

    test("aggregates mixed PASS, FAIL and unresolved results", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "pass", radiusM: 20, loadT: 2.5 },
                { id: "fail", radiusM: 30, loadT: 4 },
                { id: "invalid", radiusM: 30, loadT: 0 },
                { id: "out-of-range", radiusM: 2.69, loadT: 1 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 4,
            passed: 1,
            failed: 1,
            unresolved: 2,
        });
        expect(evaluation.results.map((result) => result.status)).toEqual([
            "PASS",
            "FAIL",
            "INVALID",
            "OUT_OF_RANGE",
        ]);
        expect(evaluation.allPass).toBe(false);
        expectFailure(
            requireAt(evaluation.results, 2, "mixed INVALID result"),
            "INVALID",
            "invalid-load",
        );
        expectFailure(
            requireAt(
                evaluation.results,
                3,
                "mixed OUT_OF_RANGE result",
            ),
            "OUT_OF_RANGE",
            "radius-below-minimum",
        );
    });

    test("returns zero counts and no all-pass verdict for empty picks", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(crane, [], { jibM: 30 });

        expect(evaluation.results).toEqual([]);
        expectCraneCounts(evaluation, {
            total: 0,
            passed: 0,
            failed: 0,
            unresolved: 0,
        });
        expect(evaluation.allPass).toBe(false);
    });
});

describe("aggregate wind and configuration", () => {
    test("applies configuration wind to every pick without an override", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 30, loadT: 1 },
                { radiusM: 30, loadT: 1.5 },
            ],
            { jibM: 30, windKmh: 20 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 2,
            failed: 0,
            unresolved: 0,
        });
        expect(evaluation.allPass).toBe(true);

        for (const result of evaluation.results) {
            const evaluated = expectEvaluated(result);
            expect(evaluated.effectiveWindKmh).toBe(20);
            expect(evaluated.windFactor).toBe(0.8);
            expect(evaluated.adjustedCapacityT).toBe(2);
        }
    });

    test("allows one pick to override configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "inherits", radiusM: 30, loadT: 1 },
                { id: "overrides", radiusM: 30, loadT: 1, windKmh: 10 },
            ],
            { jibM: 30, windKmh: 20 },
        );

        const inherited = expectEvaluated(
            requireAt(evaluation.results, 0, "inherited-wind result"),
        );
        const overridden = expectEvaluated(
            requireAt(evaluation.results, 1, "overridden-wind result"),
        );

        expect(inherited.effectiveWindKmh).toBe(20);
        expect(inherited.windFactor).toBe(0.8);
        expect(inherited.adjustedCapacityT).toBe(2);
        expect(overridden.effectiveWindKmh).toBe(10);
        expect(overridden.windFactor).toBe(1);
        expect(overridden.adjustedCapacityT).toBe(2.5);
    });

    test("allows null to disable derating for only that pick", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "disabled", radiusM: 30, loadT: 1, windKmh: null },
                { id: "inherits", radiusM: 30, loadT: 1 },
            ],
            { jibM: 30, windKmh: 20 },
        );

        const disabled = expectEvaluated(
            requireAt(evaluation.results, 0, "disabled-wind result"),
        );
        const inherited = expectEvaluated(
            requireAt(evaluation.results, 1, "inherited-wind result"),
        );

        expect(disabled.effectiveWindKmh).toBeNull();
        expect(disabled.windFactor).toBe(1);
        expect(disabled.adjustedCapacityT).toBe(2.5);
        expect(inherited.effectiveWindKmh).toBe(20);
        expect(inherited.windFactor).toBe(0.8);
        expect(inherited.adjustedCapacityT).toBe(2);
    });

    test("accepts zero configuration wind across every pick", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 30, loadT: 1 },
                { radiusM: 30, loadT: 2 },
            ],
            { jibM: 30, windKmh: 0 },
        );

        expectCraneCounts(evaluation, {
            total: 2,
            passed: 2,
            failed: 0,
            unresolved: 0,
        });

        for (const result of evaluation.results) {
            const evaluated = expectEvaluated(result);
            expect(evaluated.effectiveWindKmh).toBe(0);
            expect(evaluated.windFactor).toBe(1);
            expect(evaluated.adjustedCapacityT).toBe(2.5);
        }
    });

    test("excludes candidates with an invalid effective wind", () => {
        const catalogue = loadValidatedCatalogue();
        const picks: readonly PickInput[] = [{ radiusM: 30, loadT: 1 }];
        const configuration: PickConfiguration = { jibM: 30, windKmh: -1 };

        const evaluation = evaluateCrane(
            findCrane(catalogue, "potain-mct-88"),
            picks,
            configuration,
        );
        expectCraneCounts(evaluation, {
            total: 1,
            passed: 0,
            failed: 0,
            unresolved: 1,
        });
        expectFailure(
            requireAt(evaluation.results, 0, "invalid-wind result"),
            "INVALID",
            "invalid-wind",
        );

        const selections = findCranesPassingAllPicks(
            catalogue.cranes,
            picks,
            configuration,
        );
        expect(selections).toEqual([]);
    });

    test("allows a valid per-pick wind to supersede invalid configuration wind", () => {
        const catalogue = loadValidatedCatalogue();
        const picks: readonly PickInput[] = [
            { radiusM: 30, loadT: 1, windKmh: 10 },
        ];
        const configuration: PickConfiguration = { jibM: 30, windKmh: -1 };

        const selections = findCranesPassingAllPicks(
            [findCrane(catalogue, "potain-mct-88")],
            picks,
            configuration,
        );

        expect(selections.map((selection) => selection.crane.id)).toEqual([
            "potain-mct-88",
        ]);
        const selection = requireAt(
            selections,
            0,
            "valid per-pick wind selection",
        );
        const result = expectEvaluated(
            requireAt(
                selection.evaluation.results,
                0,
                "valid per-pick wind result",
            ),
        );
        expect(result.effectiveWindKmh).toBe(10);
        expect(result.windFactor).toBe(1);
    });

    test("does not apply wind derating twice", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [{ radiusM: 30, loadT: 1, windKmh: 20 }],
            { jibM: 30, windKmh: 20 },
        );
        const result = expectEvaluated(
            requireAt(evaluation.results, 0, "single-derating result"),
        );

        expect(result.windFactor).toBe(0.8);
        expect(result.adjustedCapacityT).toBe(2);
        expect(result.adjustedCapacityT).not.toBe(1.6);
    });

    test("uses the same installed jib for every pick", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 20, loadT: 1 },
                { radiusM: 25, loadT: 1 },
                { radiusM: 30, loadT: 1 },
            ],
            { jibM: 30 },
        );

        for (const result of evaluation.results) {
            const evaluated = expectEvaluated(result);
            expect(evaluated.jibM).toBe(30);
            expect(evaluated.usedDefaultJib).toBe(false);
        }
    });

    test("does not average wind values across picks", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { radiusM: 30, loadT: 1, windKmh: 10 },
                { radiusM: 30, loadT: 1, windKmh: 21 },
            ],
            { jibM: 30, windKmh: 25 },
        );

        const first = expectEvaluated(
            requireAt(evaluation.results, 0, "first un-averaged wind"),
        );
        const second = expectEvaluated(
            requireAt(evaluation.results, 1, "second un-averaged wind"),
        );

        expect(first.effectiveWindKmh).toBe(10);
        expect(first.windFactor).toBe(1);
        expect(second.effectiveWindKmh).toBe(21);
        expect(second.windFactor).toBe(0.8);
    });
});

describe("aggregate order and immutability", () => {
    test("returns equal but separate results for repeated evaluations", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const picks: readonly PickInput[] = [
            { id: "one", radiusM: 20, loadT: 2.5 },
            { id: "two", radiusM: 30, loadT: 4, windKmh: 20 },
        ];

        const first = evaluateCrane(crane, picks, { jibM: 30 });
        const second = evaluateCrane(crane, picks, { jibM: 30 });

        expect(second).toEqual(first);
        expect(second).not.toBe(first);
        expect(second.results).not.toBe(first.results);
        expect(requireAt(second.results, 0, "repeated first result")).not.toBe(
            requireAt(first.results, 0, "original first result"),
        );
        expect(requireAt(second.results, 1, "repeated second result")).not.toBe(
            requireAt(first.results, 1, "original second result"),
        );
    });

    test("preserves order and duplicate pick IDs", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const evaluation = evaluateCrane(
            crane,
            [
                { id: "duplicate", radiusM: 20, loadT: 2.5 },
                { id: "duplicate", radiusM: 30, loadT: 4 },
                { id: "unique", radiusM: 25, loadT: 3 },
            ],
            { jibM: 30 },
        );

        expectCraneCounts(evaluation, {
            total: 3,
            passed: 2,
            failed: 1,
            unresolved: 0,
        });
        expect(evaluation.results.map((result) => result.pickId)).toEqual([
            "duplicate",
            "duplicate",
            "unique",
        ]);
        expect(evaluation.results.map((result) => result.status)).toEqual([
            "PASS",
            "FAIL",
            "PASS",
        ]);
    });

    test("does not mutate or reorder the input picks", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const picks: PickInput[] = [
            { id: "first", radiusM: 20, loadT: 2.5, windKmh: 20 },
            { id: "second", radiusM: 30, loadT: 4 },
        ];
        const picksBefore = structuredClone(picks);
        const orderBefore = picks.map((pick) => pick.id);

        evaluateCrane(crane, picks, { jibM: 30, windKmh: 25 });
        findCranesPassingAllPicks(catalogue.cranes, picks, { jibM: 30 });

        expect(picks).toEqual(picksBefore);
        expect(picks.map((pick) => pick.id)).toEqual(orderBefore);
    });

    test("does not mutate the catalogue, crane entries or sources", () => {
        const catalogue = loadValidatedCatalogue();
        const catalogueBefore = structuredClone(catalogue);
        const crane = findCrane(catalogue, "potain-mct-88");
        const sourcesBefore = structuredClone(crane.sources);

        evaluateCrane(
            crane,
            [
                { radiusM: 20, loadT: 2.5 },
                { radiusM: 30, loadT: 4, windKmh: 20 },
            ],
            { jibM: 30 },
        );
        findCranesPassingAllPicks(
            catalogue.cranes,
            [{ radiusM: 25, loadT: 3 }],
            { jibM: 25 },
        );

        expect(catalogue).toEqual(catalogueBefore);
        expect(crane.sources).toEqual(sourcesBefore);
    });

    test("does not mutate the configuration input", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const configuration: PickConfiguration = {
            jibM: 30,
            windKmh: 20,
        };
        const configurationBefore = structuredClone(configuration);

        evaluateCrane(
            crane,
            [{ radiusM: 30, loadT: 1 }],
            configuration,
        );
        findCranesPassingAllPicks(
            catalogue.cranes,
            [{ radiusM: 30, loadT: 1 }],
            configuration,
        );

        expect(configuration).toEqual(configurationBefore);
    });

    test("does not leak a hidden mutable evaluation cache", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");
        const picks: readonly PickInput[] = [{ radiusM: 20, loadT: 2.5 }];

        const first = evaluateCrane(crane, picks, { jibM: 30 });
        const firstResult = requireAt(
            first.results,
            0,
            "first hidden-cache result",
        );
        expect(firstResult.status).toBe("PASS");

        // Deliberately corrupt the returned object. A later call must not
        // observe it, which would indicate a hidden shared cache.
        Object.defineProperty(firstResult, "status", { value: "FAIL" });

        const second = evaluateCrane(crane, picks, { jibM: 30 });
        expect(
            requireAt(second.results, 0, "second hidden-cache result").status,
        ).toBe("PASS");
    });
});

const ISSUE33_PICK_MODEL_IDS = ["potain-mc-85a", "potain-mci85-a-b"] as const;

for (const modelId of ISSUE33_PICK_MODEL_IDS) {
    describe(`Issue #33 ${modelId} pick evaluation`, () => {
        test("defaults to 4-fall and reports requested/effective jib, capacity and source", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectEvaluated(
                evaluatePick(
                    crane,
                    {
                        id: "issue33-default",
                        radiusM: 20,
                        loadT: 3.9,
                    },
                    { jibM: 33 },
                ),
            );

            expect(result.status).toBe("PASS");
            expect(result.pickId).toBe("issue33-default");
            expect(result.jibM).toBe(30);
            expect(result.requestedJibM).toBe(33);
            expect(result.effectiveJibM).toBe(30);
            expect(result.reeving).toBe("4-fall");
            expect(result.chartRadiusM).toBe(20);
            expect(result.publishedCapacityT).toBe(3.9);
            expect(result.capacityT).toBe(3.9);
            expect(result.capacityBasis).toBe("published-4-fall");
            expect(result.adjustedCapacityT).toBe(3.9);
            expect(result.method).toBe("EXACT");
            expect(result.sourceId).toBe("loadChartIssueComment");
            expect(result.source).toMatchObject({
                kind: "issueComment",
                issue: 33,
                commentId: 8138940812,
            });
            expect(result.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });
            expect(result.windFactor).toBe(1);
            expect(result.windAssumption).toEqual(SIMULATED_WIND_ASSUMPTION);
        });

        test("supports explicit 2-fall and 4-fall selection from pick or configuration", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const pickTwoFall = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 2.5, reeving: "2-fall" },
                    { jibM: 30 },
                ),
            );
            expect(pickTwoFall.reeving).toBe("2-fall");
            expect(pickTwoFall.publishedCapacityT).toBe(3.9);
            expect(pickTwoFall.capacityT).toBe(2.5);
            expect(pickTwoFall.capacityBasis).toBe("derived-2-fall");
            expect(pickTwoFall.adjustedCapacityT).toBe(2.5);
            expect(pickTwoFall.status).toBe("PASS");

            const configTwoFall = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 2.5 },
                    { jibM: 30, reeving: "2-fall" },
                ),
            );
            expect(configTwoFall.reeving).toBe("2-fall");
            expect(configTwoFall.publishedCapacityT).toBe(3.9);
            expect(configTwoFall.capacityT).toBe(2.5);
            expect(configTwoFall.capacityBasis).toBe("derived-2-fall");
            expect(configTwoFall.status).toBe("PASS");

            const pickFourOverridesConfigTwo = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 3.9, reeving: "4-fall" },
                    { jibM: 30, reeving: "2-fall" },
                ),
            );
            expect(pickFourOverridesConfigTwo.reeving).toBe("4-fall");
            expect(pickFourOverridesConfigTwo.capacityT).toBe(3.9);
            expect(pickFourOverridesConfigTwo.capacityBasis).toBe("published-4-fall");
            expect(pickFourOverridesConfigTwo.status).toBe("PASS");
        });

        test("keeps 2-fall equal to the 4-fall capacity once below the 2.5 t cap", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 2.4, reeving: "2-fall" },
                    { jibM: 30 },
                ),
            );
            expect(result.publishedCapacityT).toBe(2.4);
            expect(result.capacityT).toBe(2.4);
            expect(result.capacityBasis).toBe("derived-2-fall");
            expect(result.adjustedCapacityT).toBe(2.4);
            expect(result.reeving).toBe("2-fall");
            expect(result.status).toBe("PASS");

            const capped = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 2.6, reeving: "2-fall" },
                    { jibM: 30 },
                ),
            );
            expect(capped.capacityT).toBe(2.5);
            expect(capped.status).toBe("FAIL");
        });

        test("rounds requested jib down for pick capacity and outputs both jibs", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const rounded = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 1 },
                    { jibM: 33 },
                ),
            );
            expect(rounded.jibM).toBe(30);
            expect(rounded.requestedJibM).toBe(33);
            expect(rounded.effectiveJibM).toBe(30);
            expect(rounded.capacityT).toBe(2.4);
            expect(rounded.chartRadiusM).toBe(30);
            expect(rounded.method).toBe("EXACT");

            const exact35 = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 1 },
                    { jibM: 35 },
                ),
            );
            expect(exact35.jibM).toBe(35);
            expect(exact35.requestedJibM).toBe(35);
            expect(exact35.effectiveJibM).toBe(35);
            expect(exact35.capacityT).toBe(2.5);
            expect(exact35.method).toBe("NEXT_LARGER");
        });

        test("reports clear below-20 and above-50 jib failures with requested jib and reeving", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const below = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 1, reeving: "2-fall" },
                    { jibM: 19 },
                ),
                "OUT_OF_RANGE",
                "jib-outside-published-range",
            );
            expect(below.jibM).toBe(19);
            expect(below.requestedJibM).toBe(19);
            expect(below.effectiveJibM).toBeNull();
            expect(below.publishedCapacityT).toBeNull();
            expect(below.capacityBasis).toBeNull();
            expect(below.reeving).toBe("2-fall");
            expect(below.message).toContain(
                "below the minimum published jib length 20 m",
            );

            const above = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 1 },
                    { jibM: 51 },
                ),
                "OUT_OF_RANGE",
                "jib-outside-published-range",
            );
            expect(above.jibM).toBe(51);
            expect(above.requestedJibM).toBe(51);
            expect(above.effectiveJibM).toBeNull();
            expect(above.reeving).toBe("4-fall");
            expect(above.message).toContain(
                "above the maximum published jib length 50 m",
            );
            expect(above.message).toContain("not clamped");
        });

        test("uses the resolved effective jib for radius validation and failure details", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const below = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 3.19, loadT: 1 },
                    { jibM: 33 },
                ),
                "OUT_OF_RANGE",
                "radius-below-minimum",
            );
            expect(below.jibM).toBe(30);
            expect(below.requestedJibM).toBe(33);
            expect(below.effectiveJibM).toBe(30);
            expect(below.reeving).toBe("4-fall");
            expect(below.message).toContain("3.2");

            const above = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 30.001, loadT: 1 },
                    { jibM: 33 },
                ),
                "OUT_OF_RANGE",
                "radius-above-jib",
            );
            expect(above.jibM).toBe(30);
            expect(above.requestedJibM).toBe(33);
            expect(above.effectiveJibM).toBe(30);
            expect(above.message).toContain(
                "exceeds the installed 30 m jib",
            );
        });

        test("applies wind after deriving 2-fall capacity exactly once", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const belowThreshold = expectEvaluated(
                evaluatePick(
                    crane,
                    {
                        radiusM: 20,
                        loadT: 2.5,
                        windKmh: 19.999,
                        reeving: "2-fall",
                    },
                    { jibM: 30 },
                ),
            );
            expect(belowThreshold.publishedCapacityT).toBe(3.9);
            expect(belowThreshold.capacityT).toBe(2.5);
            expect(belowThreshold.capacityBasis).toBe("derived-2-fall");
            expect(belowThreshold.windFactor).toBe(1);
            expect(belowThreshold.adjustedCapacityT).toBe(2.5);
            expect(belowThreshold.status).toBe("PASS");

            const atThreshold = expectEvaluated(
                evaluatePick(
                    crane,
                    {
                        radiusM: 20,
                        loadT: 2.01,
                        windKmh: 20,
                        reeving: "2-fall",
                    },
                    { jibM: 30 },
                ),
            );
            expect(atThreshold.publishedCapacityT).toBe(3.9);
            expect(atThreshold.capacityT).toBe(2.5);
            expect(atThreshold.capacityBasis).toBe("derived-2-fall");
            expect(atThreshold.windFactor).toBe(0.8);
            expect(atThreshold.effectiveWindKmh).toBe(20);
            expect(atThreshold.adjustedCapacityT).toBeCloseTo(2.0, 12);
            expect(atThreshold.status).toBe("FAIL");
            expect(atThreshold.sourceId).toBe("loadChartIssueComment");
            expect(atThreshold.source).toMatchObject({
                kind: "issueComment",
                issue: 33,
            });
            expect(atThreshold.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });
            expect(atThreshold.windAssumption).toEqual(
                SIMULATED_WIND_ASSUMPTION,
            );

            const aboveThreshold = expectEvaluated(
                evaluatePick(
                    crane,
                    {
                        radiusM: 20,
                        loadT: 2,
                        windKmh: 25,
                        reeving: "2-fall",
                    },
                    { jibM: 30 },
                ),
            );
            expect(aboveThreshold.publishedCapacityT).toBe(3.9);
            expect(aboveThreshold.capacityT).toBe(2.5);
            expect(aboveThreshold.capacityBasis).toBe("derived-2-fall");
            expect(aboveThreshold.windFactor).toBe(0.8);
            expect(aboveThreshold.adjustedCapacityT).toBeCloseTo(2.0, 12);
            expect(aboveThreshold.status).toBe("PASS");
        });

        test("keeps 4-fall raw source and capacity separate from wind adjustment", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectEvaluated(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 3.12, windKmh: 20 },
                    { jibM: 30 },
                ),
            );

            expect(result.reeving).toBe("4-fall");
            expect(result.publishedCapacityT).toBe(3.9);
            expect(result.capacityT).toBe(3.9);
            expect(result.capacityBasis).toBe("published-4-fall");
            expect(result.windFactor).toBe(0.8);
            expect(result.adjustedCapacityT).toBeCloseTo(3.12, 12);
            expect(result.status).toBe("PASS");
            expect(result.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });
            expect(result.sourceId).toBe("loadChartIssueComment");
            expect(result.windAssumption).toEqual(SIMULATED_WIND_ASSUMPTION);
            expect(result.windAssumption.kind).toBe("SIMULATED");
            expect(result.windAssumption.provenance).toBe("INDICATIVE");
        });

        test("rejects invalid reeving in pick or configuration", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const fromPick = expectFailure(
                evaluatePick(
                    crane,
                    {
                        radiusM: 20,
                        loadT: 1,
                        reeving: "3-fall" as never,
                    },
                    { jibM: 30 },
                ),
                "INVALID",
                "invalid-reeving",
            );
            expect(fromPick.reeving).toBeNull();
            expect(fromPick.requestedJibM).toBe(30);
            expect(fromPick.effectiveJibM).toBe(30);
            expect(fromPick.capacityT).toBeNull();

            const fromConfig = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 20, loadT: 1 },
                    { jibM: 30, reeving: "3-fall" as never },
                ),
                "INVALID",
                "invalid-reeving",
            );
            expect(fromConfig.reeving).toBeNull();
        });
    });
}

describe("Issue #33 pick regressions for existing models and wind", () => {
    test("MCT 88 wind threshold, single derating and source status remain unchanged", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const below = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 19.999 },
                { jibM: 30 },
            ),
        );
        expect(below.capacityT).toBe(2.5);
        expect(below.windFactor).toBe(1);
        expect(below.adjustedCapacityT).toBe(2.5);
        expect(below.status).toBe("PASS");

        const atThreshold = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 1, windKmh: 20 },
                { jibM: 30 },
            ),
        );
        expect(atThreshold.capacityT).toBe(2.5);
        expect(atThreshold.windFactor).toBe(0.8);
        expect(atThreshold.adjustedCapacityT).toBeCloseTo(2.0, 12);
        expect(atThreshold.status).toBe("PASS");
        expect(atThreshold.sourceId).toBe("datasheetLoadCharts");
        expect(atThreshold.windAssumption).toEqual(
            SIMULATED_WIND_ASSUMPTION,
        );

        const fail = expectEvaluated(
            evaluatePick(
                crane,
                { radiusM: 30, loadT: 4, windKmh: 25 },
                { jibM: 30 },
            ),
        );
        expect(fail.adjustedCapacityT).toBeCloseTo(2.0, 12);
        expect(fail.utilisationPct).toBeCloseTo(200, 12);
        expect(fail.status).toBe("FAIL");
    });

    test("MCT 88 and MCT 85 F5 reject 2-fall, keep 4-fall, and reject unpublished jibs", () => {
        const catalogue = loadValidatedCatalogue();
        const mct88 = findCrane(catalogue, "potain-mct-88");
        const mct85 = findCrane(catalogue, "potain-mct-85-f5");

        const mct88TwoFall = expectFailure(
            evaluatePick(
                mct88,
                { radiusM: 20, loadT: 2.5, reeving: "2-fall" },
                { jibM: 30 },
            ),
            "UNSUPPORTED",
            "unsupported-reeving",
        );
        expect(mct88TwoFall.capacityT).toBeNull();
        expect(mct88TwoFall.publishedCapacityT).toBeNull();
        expect(mct88TwoFall.capacityBasis).toBeNull();
        expect(mct88TwoFall.adjustedCapacityT).toBeNull();
        expect(mct88TwoFall.reeving).toBe("2-fall");
        expect(mct88TwoFall.message).toContain("2-fall");
        expect(mct88TwoFall.message).toContain("4-fall");

        const mct88FourFall = expectEvaluated(
            evaluatePick(
                mct88,
                { radiusM: 20, loadT: 2.5 },
                { jibM: 30 },
            ),
        );
        expect(mct88FourFall.capacityT).toBe(3.9);
        expect(mct88FourFall.capacityBasis).toBe("published-4-fall");
        expect(mct88FourFall.reeving).toBe("4-fall");
        expect(mct88FourFall.status).toBe("PASS");

        const mct85TwoFall = expectFailure(
            evaluatePick(
                mct85,
                { radiusM: 25, loadT: 3.02, reeving: "2-fall" },
                { jibM: 25 },
            ),
            "UNSUPPORTED",
            "unsupported-reeving",
        );
        expect(mct85TwoFall.capacityT).toBeNull();
        expect(mct85TwoFall.publishedCapacityT).toBeNull();
        expect(mct85TwoFall.capacityBasis).toBeNull();
        expect(mct85TwoFall.adjustedCapacityT).toBeNull();
        expect(mct85TwoFall.reeving).toBe("2-fall");

        const mct85FourFall = expectEvaluated(
            evaluatePick(
                mct85,
                { radiusM: 25, loadT: 3.02, reeving: "4-fall" },
                { jibM: 25 },
            ),
        );
        expect(mct85FourFall.capacityT).toBe(3.02);
        expect(mct85FourFall.capacityBasis).toBe("published-4-fall");
        expect(mct85FourFall.reeving).toBe("4-fall");
        expect(mct85FourFall.status).toBe("PASS");

        expectFailure(
            evaluatePick(
                mct88,
                { radiusM: 20, loadT: 1 },
                { jibM: 32.5 },
            ),
            "INVALID",
            "jib-outside-published-range",
        );
        expectFailure(
            evaluatePick(
                mct85,
                { radiusM: 20, loadT: 1 },
                { jibM: 42 },
            ),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test.each([
        "jaso-j438pa-2r-td-213",
        "jaso-j438pa-2r-2r-213",
    ] as const)(
        "%s remains unsupported even when 2-fall is selected",
        (id) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, id);
            const publishedJibM =
                crane.loadChart[0]?.jibM.value ?? Number.NaN;

            const result = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 1, reeving: "2-fall" },
                    { jibM: publishedJibM },
                ),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
            expect(result.reeving).toBe("2-fall");
            expect(result.capacityT).toBeNull();
            expect(result.publishedCapacityT).toBeNull();
            expect(result.capacityBasis).toBeNull();
            expect(result.adjustedCapacityT).toBeNull();

            const defaultReeving = expectFailure(
                evaluatePick(
                    crane,
                    { radiusM: 30, loadT: 1 },
                    { jibM: publishedJibM },
                ),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
            expect(defaultReeving.reeving).toBe("4-fall");
            expect(defaultReeving.capacityT).toBeNull();
        },
    );
});
