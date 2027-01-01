import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { capacityAt } from "../../src/tower/capacity";
import { resolveJibM } from "../../src/tower/modelRules";
import type {
    CapacityLookupFailure,
    CapacityLookupIssue,
    CapacityLookupResult,
    CapacityLookupSuccess,
} from "../../src/tower/capacity";
import type {
    CraneCatalogueEntry,
    SourceMetadata,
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

function requireDefined<T>(value: T | undefined, context: string): T {
    if (value === undefined) {
        throw new Error(`Expected ${context} to exist.`);
    }

    return value;
}

function expectSuccess(result: CapacityLookupResult): CapacityLookupSuccess {
    expect(result.status).toBe("OK");

    if (result.status !== "OK") {
        throw new Error(
            `Expected a successful lookup, received ${result.status}: ${result.message}`,
        );
    }

    return result;
}

function expectFailure(
    result: CapacityLookupResult,
    status: CapacityLookupFailure["status"],
    issue: CapacityLookupIssue,
): CapacityLookupFailure {
    expect(result.status).toBe(status);

    if (result.status === "OK") {
        throw new Error(`Expected ${status}, received OK.`);
    }

    expect(result.issue).toBe(issue);
    expect(result.message.length).toBeGreaterThan(0);
    expect(result.capacityT).toBeNull();
    expect(result.chartRadiusM).toBeNull();
    expect(result.method).toBeNull();
    return result;
}

describe("MCT 88 published-chart acceptance", () => {
    // Source: Potain MCT 88 technical documentation, 2006 edition
    // (02D_FEM1001mt_MCT88_2006_40-21.pdf), PDF page 4,
    // upper 5 t hook table.

    test("30 m jib, 20 m radius returns the exact 3.90 t point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 20, 30));

        expect(result.jibM).toBe(30);
        expect(result.requestedRadiusM).toBe(20);
        expect(result.chartRadiusM).toBe(20);
        expect(result.capacityT).toBe(3.9);
        expect(result.method).toBe("EXACT");
    });

    test("30 m jib, 25 m radius returns the exact 3.00 t point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 25, 30));

        expect(result.chartRadiusM).toBe(25);
        expect(result.capacityT).toBe(3);
        expect(result.method).toBe("EXACT");
    });

    test("30 m jib, 26 m radius steps to the 27 m point at 2.75 t", () => {
        // 26 m lies between 25 m (3.00 t) and 27 m (2.75 t). The
        // conservative rule selects the next larger published radius.
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 26, 30));

        expect(result.requestedRadiusM).toBe(26);
        expect(result.chartRadiusM).toBe(27);
        expect(result.capacityT).toBe(2.75);
        expect(result.method).toBe("NEXT_LARGER");
    });

    test("30 m jib, 28 m radius steps to the 29 m point at 2.50 t", () => {
        // 28 m lies between 27 m (2.75 t) and 29 m (2.50 t). No
        // interpolation is performed.
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 28, 30));

        expect(result.requestedRadiusM).toBe(28);
        expect(result.chartRadiusM).toBe(29);
        expect(result.capacityT).toBe(2.5);
        expect(result.method).toBe("NEXT_LARGER");
    });

    test("30 m jib, 30 m radius returns the exact 2.50 t endpoint", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 30, 30));

        expect(result.chartRadiusM).toBe(30);
        expect(result.capacityT).toBe(2.5);
        expect(result.method).toBe("EXACT");
    });

    test("52 m jib, 39.20 m radius steps to the 40 m point at 1.55 t", () => {
        // 39.20 m lies between 37 m (1.70 t) and 40 m (1.55 t).
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 39.2, 52));

        expect(result.requestedRadiusM).toBe(39.2);
        expect(result.chartRadiusM).toBe(40);
        expect(result.capacityT).toBe(1.55);
        expect(result.method).toBe("NEXT_LARGER");
    });

    test("52 m jib, 52 m radius returns the exact 1.10 t endpoint", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 52, 52));

        expect(result.chartRadiusM).toBe(52);
        expect(result.capacityT).toBe(1.1);
        expect(result.method).toBe("EXACT");
    });
});

describe("plateau and radius boundaries", () => {
    test("accepts the 2.7 m minimum radius on the 5 t plateau", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 2.7, 30));

        expect(result.method).toBe("PLATEAU");
        expect(result.chartRadiusM).toBe(16.3);
        expect(result.capacityT).toBe(5);
    });

    test("rejects a radius below the 2.7 m minimum", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            capacityAt(crane, 2.69, 30),
            "OUT_OF_RANGE",
            "radius-below-minimum",
        );
    });

    test("applies the plateau between 2.7 m and the first point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 10, 30));

        expect(result.requestedRadiusM).toBe(10);
        expect(result.chartRadiusM).toBe(16.3);
        expect(result.capacityT).toBe(5);
        expect(result.method).toBe("PLATEAU");
    });

    test("returns the exact first chart point at 16.3 m", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 16.3, 30));

        expect(result.chartRadiusM).toBe(16.3);
        expect(result.capacityT).toBe(5);
        expect(result.method).toBe("EXACT");
    });

    test("steps to 17 m immediately above the 16.3 m point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 16.3 + 1e-12, 30));

        expect(result.chartRadiusM).toBe(17);
        expect(result.capacityT).toBe(4.8);
        expect(result.method).toBe("NEXT_LARGER");
    });

    test("rejects a radius immediately above the installed 30 m jib", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            capacityAt(crane, 30 + 1e-12, 30),
            "OUT_OF_RANGE",
            "radius-above-jib",
        );
    });

    test("uses the different 52 m plateau endpoint at 13.7 m", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 10, 52));

        expect(result.chartRadiusM).toBe(13.7);
        expect(result.capacityT).toBe(5);
        expect(result.method).toBe("PLATEAU");
    });

    test("returns the exact 50 m first point at 15.9 m", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 15.9, 50));

        expect(result.chartRadiusM).toBe(15.9);
        expect(result.capacityT).toBe(5);
        expect(result.method).toBe("EXACT");
    });

    test("rejects a radius beyond the last chart point within the jib", () => {
        const catalogue = loadValidatedCatalogue();
        const source = findCrane(catalogue, "potain-mct-88");
        const crane: CraneCatalogueEntry = {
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

        expectFailure(
            capacityAt(crane, 29.5, 30),
            "OUT_OF_RANGE",
            "radius-beyond-last-chart-point",
        );
    });

    test("does not invent plateau capacity for an undocumented future model", () => {
        const catalogue = loadValidatedCatalogue();
        const source = findCrane(catalogue, "potain-mct-88");
        const futureCrane: CraneCatalogueEntry = {
            ...source,
            id: "future-trolley",
            modelId: "future-trolley",
            name: "Future trolley crane",
        };

        expectFailure(
            capacityAt(futureCrane, 10, 30),
            "OUT_OF_RANGE",
            "plateau-not-documented",
        );
    });
});

describe("invalid radius input", () => {
    const invalidRadii: ReadonlyArray<readonly [string, unknown]> = [
        ["zero", 0],
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "20"],
        ["null", null],
    ];

    test.each(invalidRadii)("rejects a %s radius", (_label, radius) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectFailure(
            capacityAt(crane, radius as number, 30),
            "INVALID",
            "invalid-radius",
        );

        expect(result.jibM).toBe(30);
    });
});

describe("jib selection and invalid jib input", () => {
    const invalidJibs: ReadonlyArray<readonly [string, unknown]> = [
        ["zero", 0],
        ["negative", -1],
        ["NaN", Number.NaN],
        ["positive infinity", Number.POSITIVE_INFINITY],
        ["negative infinity", Number.NEGATIVE_INFINITY],
        ["numeric string", "30"],
        ["null", null],
    ];

    test.each(invalidJibs)("rejects a %s explicit jib", (_label, jib) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectFailure(
            capacityAt(crane, 20, jib as number),
            "INVALID",
            "invalid-jib",
        );

        expect(result.usedDefaultJib).toBe(false);
    });

    test("rejects an unpublished intermediate jib without using the default", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectFailure(
            capacityAt(crane, 20, 32.5),
            "INVALID",
            "jib-outside-published-range",
        );

        expect(result.jibM).toBe(32.5);
        expect(result.usedDefaultJib).toBe(false);
    });

    test("rejects a jib above the maximum published length", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        expectFailure(
            capacityAt(crane, 20, 53),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test("uses the indicative default jib when omitted", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 20));

        expect(result.jibM).toBe(30);
        expect(result.usedDefaultJib).toBe(true);
        expect(result.capacityT).toBe(3.9);
        expect(result.defaultJibProvenance).toMatchObject({
            kind: "indicative",
        });

        if (result.defaultJibProvenance?.kind === "indicative") {
            expect(result.defaultJibProvenance.basis).toContain(
                "project configuration default",
            );
        }
    });

    test("uses the default jib when jibM is explicitly undefined", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 20, undefined));

        expect(result.jibM).toBe(30);
        expect(result.usedDefaultJib).toBe(true);
    });

    test("allows an explicit valid jib to override the default", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 52, 52));

        expect(result.jibM).toBe(52);
        expect(result.usedDefaultJib).toBe(false);
        expect(result.defaultJibProvenance).toBeNull();
        expect(result.capacityT).toBe(1.1);
    });
});

describe("MCT 85 F5 model-specific chart selection", () => {
    test("uses the 3.02 t chart endpoint, not the 3.00 t tip summary", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-85-f5");
        const tipSummary = crane.tipLoadByJib.find(
            (entry) => entry.jibM.value === 25,
        );

        expect(tipSummary?.tipT.value).toBe(3);

        const result = expectSuccess(capacityAt(crane, 25, 25));

        expect(result.capacityT).toBe(3.02);
        expect(result.capacityT).not.toBe(tipSummary?.tipT.value);
        expect(result.method).toBe("EXACT");
    });

    test("selects representative values from the MCT 85 F5 chart", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-85-f5");

        const at20 = expectSuccess(capacityAt(crane, 20, 30));
        expect(at20.capacityT).toBe(3.9);
        expect(at20.chartRadiusM).toBe(20);

        const at3920 = expectSuccess(capacityAt(crane, 39.2, 52));
        expect(at3920.capacityT).toBe(1.55);
        expect(at3920.chartRadiusM).toBe(40);

        expect(at20.craneId).toBe("potain-mct-85-f5");
        expect(at3920.craneId).toBe("potain-mct-85-f5");
    });
});

describe("JASO luffing-jib safeguard", () => {
    const jasoIds = [
        "jaso-j438pa-2r-td-213",
        "jaso-j438pa-2r-2r-213",
    ] as const;

    test.each(jasoIds)("%s is unsupported", (id) => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, id);

        const result = expectFailure(
            capacityAt(crane, 30, 30),
            "UNSUPPORTED",
            "unsupported-crane-type",
        );

        expect(result.usedDefaultJib).toBe(false);
    });

    test.each(jasoIds)(
        "%s remains unsupported for invalid jib and radius input",
        (id) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, id);

            const result = expectFailure(
                capacityAt(crane, Number.NaN, null as unknown as number),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );

            expect(result.jibM).toBeNull();
            expect(result.requestedRadiusM).toBeNull();
        },
    );

    test("does not normalize converted imperial values", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "jaso-j438pa-2r-td-213");

        expect(crane.maxJibLengthM.value).toBe(64.92240000000001);
        expect(
            requireDefined(crane.loadChart[0], "JASO first load-chart row")
                .jibM.value,
        ).toBe(64.92240000000001);

        expectFailure(
            capacityAt(crane, 30, 64.9224),
            "UNSUPPORTED",
            "unsupported-crane-type",
        );

        expect(crane.maxJibLengthM.value).toBe(64.92240000000001);
        expect(
            requireDefined(crane.loadChart[0], "JASO first load-chart row")
                .jibM.value,
        ).toBe(64.92240000000001);
    });
});

describe("source provenance", () => {
    test("identifies the MCT 88 load-chart source and selected point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 20, 30));

        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(Object.hasOwn(crane.sources, result.sourceId)).toBe(true);
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT88_2006_40-21"),
            page: 4,
            section: "Load curves - upper 5 t hook table",
        });
        expect(result.chartRadiusProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
        expect(result.capacityProvenance.sourceId).toBe(
            "datasheetLoadCharts",
        );
        expect(result.source).toBe(crane.sources.datasheetLoadCharts);
    });

    test("identifies the MCT 85 F5 load-chart source and selected point", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-85-f5");

        const result = expectSuccess(capacityAt(crane, 25, 25));

        expect(result.sourceId).toBe("datasheetLoadCharts");
        expect(result.source).toMatchObject({
            document: expect.stringContaining("02D_FEM1001mt_MCT85F5_2026_05-0"),
            page: 3,
            section: "Load curves - 5 t hook curve",
        });
    });

    test.each([
        ["potain-mc-85a", 'fourFallCharts["Potain MC 85A"]'],
        ["potain-mci85-a-b", 'fourFallCharts["Potain MCi85 A/B"]'],
    ] as const)(
        "identifies the Issue #33 load-chart source for %s",
        (craneId, section) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, craneId);

            const result = expectSuccess(capacityAt(crane, 20, 30));

            expect(result.sourceId).toBe("loadChartIssueComment");
            expect(Object.hasOwn(crane.sources, result.sourceId)).toBe(true);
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
            expect(result.source).toBe(crane.sources.loadChartIssueComment);
            expect(result.chartRadiusProvenance.sourceId).toBe(
                "loadChartIssueComment",
            );
            expect(result.capacityProvenance.sourceId).toBe(
                "loadChartIssueComment",
            );
        },
    );
});

describe("source metadata guard", () => {
    const sourceId = "datasheetLoadCharts";

    function inheritedSourceRegistry(
        crane: CraneCatalogueEntry,
    ): CraneCatalogueEntry["sources"] {
        const registry: Record<string, SourceMetadata> = {};
        Object.setPrototypeOf(registry, {
            [sourceId]: requireDefined(
                crane.sources[sourceId],
                "MCT 88 source metadata",
            ),
        });
        return registry;
    }

    test("rejects a missing required capacity source entry and exposes no capacity", () => {
        const catalogue = loadValidatedCatalogue();
        const sourceCrane = findCrane(catalogue, "potain-mct-88");
        const sources = Object.fromEntries(
            Object.entries(sourceCrane.sources).filter(
                ([id]) => id !== sourceId,
            ),
        );
        const malformedCrane: CraneCatalogueEntry = {
            ...sourceCrane,
            sources,
        };
        const before = structuredClone(malformedCrane);

        const result = expectFailure(
            capacityAt(malformedCrane, 20, 30),
            "INVALID",
            "missing-source-metadata",
        );

        expect(result).not.toHaveProperty("source");
        expect(result.capacityT).toBeNull();
        expect(result.chartRadiusM).toBeNull();
        expect(result.method).toBeNull();
        expect(malformedCrane).toEqual(before);
    });

    test("rejects a missing required chart-radius source entry", () => {
        const catalogue = loadValidatedCatalogue();
        const sourceCrane = findCrane(catalogue, "potain-mct-88");
        const malformedCrane: CraneCatalogueEntry = {
            ...sourceCrane,
            loadChart: sourceCrane.loadChart.map((row) =>
                row.jibM.value === 30
                    ? {
                          ...row,
                          points: row.points.map((point) =>
                              point.radiusM.value === 20
                                  ? {
                                        ...point,
                                        radiusM: {
                                            ...point.radiusM,
                                            provenance: {
                                                ...point.radiusM.provenance,
                                                sourceId:
                                                    "missingRadiusSource",
                                            },
                                        },
                                    }
                                  : point,
                          ),
                      }
                    : row,
            ),
        };

        expectFailure(
            capacityAt(malformedCrane, 20, 30),
            "INVALID",
            "missing-source-metadata",
        );
    });

    test("does not accept inherited source metadata", () => {
        const catalogue = loadValidatedCatalogue();
        const sourceCrane = findCrane(catalogue, "potain-mct-88");
        const malformedCrane: CraneCatalogueEntry = {
            ...sourceCrane,
            sources: inheritedSourceRegistry(sourceCrane),
        };

        expect(Object.hasOwn(malformedCrane.sources, sourceId)).toBe(false);
        expect(malformedCrane.sources[sourceId]).toBeDefined();

        expectFailure(
            capacityAt(malformedCrane, 20, 30),
            "INVALID",
            "missing-source-metadata",
        );
    });
});

describe("determinism and catalogue immutability", () => {
    test("returns equal but separate results for repeated lookups", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const first = capacityAt(crane, 28, 30);
        const second = capacityAt(crane, 28, 30);

        expect(second).toEqual(first);
        expect(second).not.toBe(first);
    });

    test("does not mutate the catalogue, chart order or source metadata", () => {
        const catalogue = loadValidatedCatalogue();
        const before = structuredClone(catalogue);
        const crane = findCrane(catalogue, "potain-mct-88");
        const jibOrder = crane.loadChart.map((row) => row.jibM.value);

        capacityAt(crane, 20, 30);
        capacityAt(crane, 28, 30);
        capacityAt(crane, Number.NaN, 30);
        capacityAt(crane, 20, 32.5);
        capacityAt(crane, 30 + 1e-12, 30);

        expect(catalogue).toEqual(before);
        expect(crane.loadChart.map((row) => row.jibM.value)).toEqual(jibOrder);
    });

    test("returns no PASS or FAIL verdict or pick fields", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const result = expectSuccess(capacityAt(crane, 20, 30));
        const serialized = JSON.stringify(result);

        expect(serialized).not.toMatch(/\bPASS\b/);
        expect(serialized).not.toMatch(/\bFAIL\b/);
        expect(serialized).not.toMatch(/utilisation/i);
        expect(result).not.toHaveProperty("utilisation");
        expect(result).not.toHaveProperty("verdict");
    });
});

const ISSUE33_MODEL_IDS = ["potain-mc-85a", "potain-mci85-a-b"] as const;

for (const modelId of ISSUE33_MODEL_IDS) {
    describe(`Issue #33 ${modelId} capacity lookup`, () => {
        test("uses every published jib row and every 4-fall chart point exactly", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);
            const expectedJibs = [20, 25, 30, 35, 40, 45, 50];

            expect(crane.loadChart.map((row) => row.jibM.value)).toEqual(
                expectedJibs,
            );

            for (const row of crane.loadChart) {
                for (const point of row.points) {
                    const result = expectSuccess(
                        capacityAt(
                            crane,
                            point.radiusM.value,
                            row.jibM.value,
                        ),
                    );

                    expect(result.jibM).toBe(row.jibM.value);
                    expect(result.requestedJibM).toBe(row.jibM.value);
                    expect(result.effectiveJibM).toBe(row.jibM.value);
                    expect(result.reeving).toBe("4-fall");
                    expect(result.usedDefaultJib).toBe(false);
                    expect(result.requestedRadiusM).toBe(point.radiusM.value);
                    expect(result.chartRadiusM).toBe(point.radiusM.value);
                    expect(result.publishedCapacityT).toBe(point.capacityT.value);
                    expect(result.capacityT).toBe(point.capacityT.value);
                    expect(result.capacityBasis).toBe("published-4-fall");
                    expect(result.method).toBe("EXACT");
                    expect(result.capacityProvenance).toEqual(
                        point.capacityT.provenance,
                    );
                    expect(result.chartRadiusProvenance).toEqual(
                        point.radiusM.provenance,
                    );
                    expect(result.sourceId).toBe("loadChartIssueComment");
                    expect(result.source).toEqual(
                        requireDefined(
                            crane.sources.loadChartIssueComment,
                            `${modelId} issue-comment source`,
                        ),
                    );
                }
            }
        });

        test("derives every 2-fall chart point as min(2.5 t, 4-fall capacity)", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            for (const row of crane.loadChart) {
                for (const point of row.points) {
                    const result = expectSuccess(
                        capacityAt(
                            crane,
                            point.radiusM.value,
                            row.jibM.value,
                            "2-fall",
                        ),
                    );

                    expect(result.reeving).toBe("2-fall");
                    expect(result.publishedCapacityT).toBe(point.capacityT.value);
                    expect(result.capacityT).toBe(
                        Math.min(2.5, point.capacityT.value),
                    );
                    expect(result.capacityBasis).toBe("derived-2-fall");
                    expect(result.chartRadiusM).toBe(point.radiusM.value);
                    expect(result.method).toBe("EXACT");
                    expect(result.sourceId).toBe("loadChartIssueComment");
                    expect(result.capacityProvenance).toEqual(
                        point.capacityT.provenance,
                    );
                }
            }
        });

        test("defaults to 4-fall and retains the selected reeving", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const omitted = expectSuccess(capacityAt(crane, 20, 30));
            expect(omitted.reeving).toBe("4-fall");
            expect(omitted.capacityT).toBe(3.9);
            expect(omitted.publishedCapacityT).toBe(3.9);
            expect(omitted.capacityBasis).toBe("published-4-fall");

            const explicitFour = expectSuccess(
                capacityAt(crane, 20, 30, "4-fall"),
            );
            expect(explicitFour.reeving).toBe("4-fall");
            expect(explicitFour.capacityT).toBe(3.9);
            expect(explicitFour.capacityBasis).toBe("published-4-fall");

            const viaOptions = expectSuccess(
                capacityAt(crane, 20, 30, { reeving: "2-fall" }),
            );
            expect(viaOptions.reeving).toBe("2-fall");
            expect(viaOptions.publishedCapacityT).toBe(3.9);
            expect(viaOptions.capacityT).toBe(2.5);
            expect(viaOptions.capacityBasis).toBe("derived-2-fall");
            expect(viaOptions.sourceId).toBe("loadChartIssueComment");
        });

        test("uses the default 30 m jib and retains its provenance when omitted", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectSuccess(capacityAt(crane, 20));
            expect(result.jibM).toBe(30);
            expect(result.requestedJibM).toBeNull();
            expect(result.effectiveJibM).toBe(30);
            expect(result.reeving).toBe("4-fall");
            expect(result.usedDefaultJib).toBe(true);
            expect(result.defaultJibProvenance).toMatchObject({
                kind: "indicative",
            });
            expect(result.capacityT).toBe(3.9);
        });

        test("rounds requested jibs down to the nearest published jib", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);
            const cases: ReadonlyArray<readonly [number, number]> = [
                [20, 20],
                [20.5, 20],
                [24.999, 20],
                [25, 25],
                [29.999, 25],
                [30, 30],
                [32.999, 30],
                [33, 30],
                [34.999, 30],
                [35, 35],
                [39.999, 35],
                [40, 40],
                [45, 45],
                [49.999, 45],
                [50, 50],
            ];

            for (const [requested, expected] of cases) {
                const result = expectSuccess(
                    capacityAt(crane, 20, requested),
                );
                expect(result.requestedJibM).toBe(requested);
                expect(result.effectiveJibM).toBe(expected);
                expect(result.jibM).toBe(expected);
                expect(result.capacityT).toBe(
                    requireDefined(
                        crane.loadChart.find(
                            (row) => row.jibM.value === expected,
                        ),
                        `${modelId} ${expected} m row`,
                    ).points.find((point) => point.radiusM.value === 20)?.capacityT.value,
                );
            }
        });

        test("uses the resolved chart row for capacity, not the requested jib", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            // 33 m rounds to 30 m: the 30 m row has an exact 30 m point (2.4 t).
            // The 35 m row would instead select its next larger point at 2.5 t.
            const rounded33 = expectSuccess(capacityAt(crane, 30, 33));
            expect(rounded33.requestedJibM).toBe(33);
            expect(rounded33.effectiveJibM).toBe(30);
            expect(rounded33.jibM).toBe(30);
            expect(rounded33.capacityT).toBe(2.4);
            expect(rounded33.chartRadiusM).toBe(30);
            expect(rounded33.method).toBe("EXACT");

            const exact35 = expectSuccess(capacityAt(crane, 30, 35));
            expect(exact35.requestedJibM).toBe(35);
            expect(exact35.effectiveJibM).toBe(35);
            expect(exact35.jibM).toBe(35);
            expect(exact35.capacityT).toBe(2.5);
            expect(exact35.method).toBe("NEXT_LARGER");
        });

        test("rejects jibs below 20 m without using the 20 m chart", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            for (const requested of [19.999, 19, 0.1]) {
                const result = expectFailure(
                    capacityAt(crane, 20, requested),
                    "OUT_OF_RANGE",
                    "jib-outside-published-range",
                );
                expect(result.requestedJibM).toBe(requested);
                expect(result.effectiveJibM).toBeNull();
                expect(result.jibM).toBe(requested);
                expect(result.reeving).toBe("4-fall");
                expect(result.message).toContain(
                    "below the minimum published jib length 20 m",
                );
            }

            const withReeving = expectFailure(
                capacityAt(crane, 20, 19, "2-fall"),
                "OUT_OF_RANGE",
                "jib-outside-published-range",
            );
            expect(withReeving.reeving).toBe("2-fall");
        });

        test("rejects jibs above 50 m without clamping to 50 m", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            for (const requested of [50.001, 51, 100]) {
                const result = expectFailure(
                    capacityAt(crane, 20, requested),
                    "OUT_OF_RANGE",
                    "jib-outside-published-range",
                );
                expect(result.requestedJibM).toBe(requested);
                expect(result.effectiveJibM).toBeNull();
                expect(result.jibM).toBe(requested);
                expect(result.reeving).toBe("4-fall");
                expect(result.message).toContain(
                    "above the maximum published jib length 50 m",
                );
                expect(result.message).toContain("not clamped");
            }

            const withReeving = expectFailure(
                capacityAt(crane, 20, 51, "2-fall"),
                "OUT_OF_RANGE",
                "jib-outside-published-range",
            );
            expect(withReeving.reeving).toBe("2-fall");
        });

        test("uses exact radius matches and next-larger published radii without interpolation", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const first = expectSuccess(capacityAt(crane, 3.2, 30));
            expect(first.chartRadiusM).toBe(3.2);
            expect(first.capacityT).toBe(5);
            expect(first.method).toBe("EXACT");

            const betweenFirstAndSecond = expectSuccess(
                capacityAt(crane, 10, 30),
            );
            expect(betweenFirstAndSecond.chartRadiusM).toBe(16.3);
            expect(betweenFirstAndSecond.capacityT).toBe(5);
            expect(betweenFirstAndSecond.method).toBe("NEXT_LARGER");

            const exact20 = expectSuccess(capacityAt(crane, 20, 30));
            expect(exact20.chartRadiusM).toBe(20);
            expect(exact20.capacityT).toBe(3.9);
            expect(exact20.method).toBe("EXACT");

            const between20And22 = expectSuccess(
                capacityAt(crane, 20.5, 30),
            );
            expect(between20And22.requestedRadiusM).toBe(20.5);
            expect(between20And22.chartRadiusM).toBe(22);
            expect(between20And22.capacityT).toBe(3.5);
            expect(between20And22.method).toBe("NEXT_LARGER");
            // No interpolation between 20 m (3.9 t) and 22 m (3.5 t).
            expect(between20And22.capacityT).not.toBeCloseTo(3.8, 5);

            const justAbove20 = expectSuccess(
                capacityAt(crane, 20 + 1e-12, 30),
            );
            expect(justAbove20.chartRadiusM).toBe(22);
            expect(justAbove20.capacityT).toBe(3.5);
            expect(justAbove20.method).toBe("NEXT_LARGER");

            const endpoint = expectSuccess(capacityAt(crane, 30, 30));
            expect(endpoint.chartRadiusM).toBe(30);
            expect(endpoint.capacityT).toBe(2.4);
            expect(endpoint.method).toBe("EXACT");
        });

        test("rejects radii below 3.2 m and beyond the maximum chart radius", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const below = expectFailure(
                capacityAt(crane, 3.19, 30),
                "OUT_OF_RANGE",
                "radius-below-minimum",
            );
            expect(below.requestedJibM).toBe(30);
            expect(below.effectiveJibM).toBe(30);
            expect(below.requestedRadiusM).toBe(3.19);
            expect(below.reeving).toBe("4-fall");
            expect(below.message).toContain("3.2");

            const beyond = expectFailure(
                capacityAt(crane, 30.001, 30),
                "OUT_OF_RANGE",
                "radius-above-jib",
            );
            expect(beyond.requestedJibM).toBe(30);
            expect(beyond.effectiveJibM).toBe(30);
            expect(beyond.message).toContain("exceeds the installed 30 m jib");

            const truncated: CraneCatalogueEntry = {
                ...crane,
                loadChart: crane.loadChart.map((row) =>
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
            const beyondLastPoint = expectFailure(
                capacityAt(truncated, 29.5, 30),
                "OUT_OF_RANGE",
                "radius-beyond-last-chart-point",
            );
            expect(beyondLastPoint.message).toContain(
                "last published chart radius",
            );
        });

        test("rejects an invalid reeving value without returning capacity", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectFailure(
                capacityAt(crane, 20, 30, "3-fall" as never),
                "INVALID",
                "invalid-reeving",
            );
            expect(result.reeving).toBeNull();
            expect(result.requestedJibM).toBe(30);
            expect(result.message).toContain("2-fall");
            expect(result.message).toContain("4-fall");
        });

        test("retains requested and effective jib, reeving and source metadata on resolved lookups", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);

            const result = expectSuccess(
                capacityAt(crane, 20, 33, "2-fall"),
            );
            expect(result.requestedJibM).toBe(33);
            expect(result.effectiveJibM).toBe(30);
            expect(result.jibM).toBe(30);
            expect(result.reeving).toBe("2-fall");
            expect(result.publishedCapacityT).toBe(3.9);
            expect(result.capacityT).toBe(2.5);
            expect(result.capacityBasis).toBe("derived-2-fall");
            expect(result.sourceId).toBe("loadChartIssueComment");
            expect(result.source).toEqual(
                requireDefined(
                    crane.sources.loadChartIssueComment,
                    `${modelId} issue-comment source`,
                ),
            );
            expect(result.capacityProvenance).toEqual({
                kind: "source",
                sourceId: "loadChartIssueComment",
            });
        });

        test("does not mutate the catalogue, chart order or source metadata", () => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, modelId);
            const before = structuredClone(catalogue);

            capacityAt(crane, 20, 33);
            capacityAt(crane, 30, 30, "2-fall");
            capacityAt(crane, 3.19, 30);
            capacityAt(crane, 20, 51);

            expect(catalogue).toEqual(before);
            expect(crane).toBe(findCrane(catalogue, modelId));
        });
    });
}

describe("Issue #33 minimum-radius and exact-chart-point regressions", () => {
    test.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "%s handles 3.2 m minimum radius as the exact 5 t first point",
        (id) => {
            const crane = findCrane(loadValidatedCatalogue(), id);

            for (const row of crane.loadChart) {
                expect(row.minRadiusM.value).toBe(3.2);
                expect(row.points[0]?.radiusM.value).toBe(3.2);
                expect(row.points[0]?.capacityT.value).toBe(5);

                const lookup = expectSuccess(capacityAt(crane, 3.2, row.jibM.value));
                expect(lookup.method).toBe("EXACT");
                expect(lookup.chartRadiusM).toBe(3.2);
                expect(lookup.publishedCapacityT).toBe(5);
                expect(lookup.capacityT).toBe(5);
            }

            const belowMinimum = capacityAt(crane, 3.19, 30);
            expect(belowMinimum.status).toBe("OUT_OF_RANGE");
            if (belowMinimum.status !== "OK") {
                expect(belowMinimum.issue).toBe("radius-below-minimum");
            }
        },
    );
});

describe("Issue #33 independently hand-worked capacity cases", () => {
    test("MC 85A 50 m jib at 45 m returns the exact 1.35 t chart point", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MC 85A, 50 m jib,
        // radius 45 m is the published point [45, 1.35]. The 4-fall capacity
        // at an exact published radius is therefore 1.35 t with no derivation.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mc-85a");
        const result = expectSuccess(capacityAt(crane, 45, 50));

        expect(result.jibM).toBe(50);
        expect(result.reeving).toBe("4-fall");
        expect(result.capacityBasis).toBe("published-4-fall");
        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(45);
        expect(result.publishedCapacityT).toBe(1.35);
        expect(result.capacityT).toBe(1.35);
        expect(result.sourceId).toBe("loadChartIssueComment");
    });

    test("MC 85A 35 m jib at 31 m steps to the next larger 32 m point at 2.3 t", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MC 85A, 35 m jib.
        // Radius 31 m lies between published points [30.2, 2.5] and [32, 2.3].
        // The next larger published radius is 32 m, so capacity = 2.3 t.
        // Linear interpolation would give 2.5 - 0.8/1.8 * 0.2 = 2.411... t
        // and must not be used.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mc-85a");
        const result = expectSuccess(capacityAt(crane, 31, 35));

        expect(result.method).toBe("NEXT_LARGER");
        expect(result.chartRadiusM).toBe(32);
        expect(result.capacityT).toBe(2.3);
        expect(result.capacityT).not.toBeCloseTo(2.411111111, 5);
    });

    test("MC 85A 45 m jib at 25 m derives 2-fall capacity capped at 2.5 t", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MC 85A, 45 m jib,
        // radius 25 m is the published point [25, 2.75]. The comment's rule is
        // 2-fall = min(2.5, 2.75) = 2.5 t; the underlying 4-fall value stays
        // 2.75 t and the 2-fall result is a derived, not published, value.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mc-85a");
        const result = expectSuccess(capacityAt(crane, 25, 45, "2-fall"));

        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(25);
        expect(result.publishedCapacityT).toBe(2.75);
        expect(result.capacityT).toBe(Math.min(2.5, 2.75));
        expect(result.capacityT).toBe(2.5);
        expect(result.capacityBasis).toBe("derived-2-fall");
    });

    test("MC 85A 40 m jib at 37 m derives 2-fall capacity below the cap", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MC 85A, 40 m jib,
        // radius 37 m is the published point [37, 1.95]. 2-fall =
        // min(2.5, 1.95) = 1.95 t, so the derived value equals the published
        // 4-fall point but must still be identified as derived.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mc-85a");
        const result = expectSuccess(capacityAt(crane, 37, 40, "2-fall"));

        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(37);
        expect(result.publishedCapacityT).toBe(1.95);
        expect(result.capacityT).toBe(Math.min(2.5, 1.95));
        expect(result.capacityT).toBe(1.95);
        expect(result.capacityBasis).toBe("derived-2-fall");
    });

    test("MC 85A rounds a requested 49.9 m jib down to 45 m before lookup", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MC 85A requested
        // jib 49.9 m rounds down to the published 45 m jib (the next published
        // jib is 50 m, which is longer than requested). On the 45 m row,
        // radius 40 m is the published point [40, 1.75], so capacity = 1.75 t.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mc-85a");
        const result = expectSuccess(capacityAt(crane, 40, 49.9));

        expect(result.requestedJibM).toBe(49.9);
        expect(result.effectiveJibM).toBe(45);
        expect(result.jibM).toBe(45);
        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(40);
        expect(result.capacityT).toBe(1.75);
    });

    test("MCi85 A/B 35 m jib at 32 m returns the exact 2.45 t chart point", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B, 35 m
        // jib, radius 32 m is the published point [32, 2.45]. The exact
        // 4-fall capacity is 2.45 t.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const result = expectSuccess(capacityAt(crane, 32, 35));

        expect(result.jibM).toBe(35);
        expect(result.reeving).toBe("4-fall");
        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(32);
        expect(result.publishedCapacityT).toBe(2.45);
        expect(result.capacityT).toBe(2.45);
    });

    test("MCi85 A/B 35 m jib at 31.8 m steps to the next larger 32 m point at 2.45 t", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B, 35 m
        // jib. Radius 31.8 m lies between published points [31.6, 2.5] and
        // [32, 2.45]. The next larger published radius is 32 m, so capacity =
        // 2.45 t. Linear interpolation would give 2.475 t and must not be used.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const result = expectSuccess(capacityAt(crane, 31.8, 35));

        expect(result.method).toBe("NEXT_LARGER");
        expect(result.chartRadiusM).toBe(32);
        expect(result.capacityT).toBe(2.45);
        expect(result.capacityT).not.toBeCloseTo(2.475, 5);
    });

    test("MCi85 A/B 45 m jib at 20 m derives 2-fall capacity capped at 2.5 t", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B, 45 m
        // jib, radius 20 m is the published point [20, 3.8]. 2-fall =
        // min(2.5, 3.8) = 2.5 t, while the underlying published 4-fall value
        // remains 3.8 t.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const result = expectSuccess(capacityAt(crane, 20, 45, "2-fall"));

        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(20);
        expect(result.publishedCapacityT).toBe(3.8);
        expect(result.capacityT).toBe(Math.min(2.5, 3.8));
        expect(result.capacityT).toBe(2.5);
        expect(result.capacityBasis).toBe("derived-2-fall");
    });

    test("MCi85 A/B 50 m jib at 30 m derives 2-fall capacity below the cap", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B, 50 m
        // jib, radius 30 m is the published point [30, 2.4]. 2-fall =
        // min(2.5, 2.4) = 2.4 t; it is derived even though it numerically
        // equals the published 4-fall value.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const result = expectSuccess(capacityAt(crane, 30, 50, "2-fall"));

        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(30);
        expect(result.publishedCapacityT).toBe(2.4);
        expect(result.capacityT).toBe(Math.min(2.5, 2.4));
        expect(result.capacityT).toBe(2.4);
        expect(result.capacityBasis).toBe("derived-2-fall");
    });

    test("MCi85 A/B 35 m jib at 31.6 m sits exactly on the 2.5 t 2-fall cap boundary", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B, 35 m
        // jib, radius 31.6 m is the published point [31.6, 2.5]. 4-fall =
        // 2.5 t and 2-fall = min(2.5, 2.5) = 2.5 t on the cap boundary, still
        // reported as derived 2-fall rather than a directly published value.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const fourFall = expectSuccess(capacityAt(crane, 31.6, 35));
        const twoFall = expectSuccess(capacityAt(crane, 31.6, 35, "2-fall"));

        expect(fourFall.method).toBe("EXACT");
        expect(fourFall.capacityT).toBe(2.5);
        expect(twoFall.method).toBe("EXACT");
        expect(twoFall.publishedCapacityT).toBe(2.5);
        expect(twoFall.capacityT).toBe(Math.min(2.5, 2.5));
        expect(twoFall.capacityT).toBe(2.5);
        expect(twoFall.capacityBasis).toBe("derived-2-fall");
    });

    test("MCi85 A/B rounds a requested 33 m jib down to 30 m before lookup", () => {
        // HAND CHECK (Issue #33 comment 8138940812): Potain MCi85 A/B requested
        // jib 33 m rounds down to the published 30 m jib. On the 30 m row,
        // radius 22 m is the published point [22, 3.5], so capacity = 3.5 t.
        const crane = findCrane(loadValidatedCatalogue(), "potain-mci85-a-b");
        const result = expectSuccess(capacityAt(crane, 22, 33));

        expect(result.requestedJibM).toBe(33);
        expect(result.effectiveJibM).toBe(30);
        expect(result.jibM).toBe(30);
        expect(result.method).toBe("EXACT");
        expect(result.chartRadiusM).toBe(22);
        expect(result.capacityT).toBe(3.5);
    });
});

describe("Issue #33 regression safety for existing models", () => {
    test("MCT 88 keeps exact-jib 4-fall lookup and rejects unsupported 2-fall", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-88");

        const fourFall = expectSuccess(capacityAt(crane, 20, 30));
        expect(fourFall.capacityT).toBe(3.9);
        expect(fourFall.publishedCapacityT).toBe(3.9);
        expect(fourFall.capacityBasis).toBe("published-4-fall");
        expect(fourFall.reeving).toBe("4-fall");

        const twoFall = expectFailure(
            capacityAt(crane, 20, 30, "2-fall"),
            "UNSUPPORTED",
            "unsupported-reeving",
        );
        expect(twoFall.capacityT).toBeNull();
        expect(twoFall.publishedCapacityT).toBeNull();
        expect(twoFall.capacityBasis).toBeNull();
        expect(twoFall.reeving).toBe("2-fall");
        expect(twoFall.message).toContain("2-fall");
        expect(twoFall.message).toContain("4-fall");

        const explicitFour = expectSuccess(
            capacityAt(crane, 20, 30, { reeving: "4-fall" }),
        );
        expect(explicitFour.capacityT).toBe(3.9);
        expect(explicitFour.capacityBasis).toBe("published-4-fall");

        expectFailure(
            capacityAt(crane, 20, 32.5),
            "INVALID",
            "jib-outside-published-range",
        );
        expectFailure(
            capacityAt(crane, 20, 53),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test("MCT 85 F5 keeps exact-jib 4-fall lookup and the 3.02 t endpoint while rejecting 2-fall", () => {
        const catalogue = loadValidatedCatalogue();
        const crane = findCrane(catalogue, "potain-mct-85-f5");

        const fourFall = expectSuccess(capacityAt(crane, 25, 25));
        expect(fourFall.capacityT).toBe(3.02);
        expect(fourFall.publishedCapacityT).toBe(3.02);
        expect(fourFall.capacityBasis).toBe("published-4-fall");

        const twoFall = expectFailure(
            capacityAt(crane, 25, 25, "2-fall"),
            "UNSUPPORTED",
            "unsupported-reeving",
        );
        expect(twoFall.capacityT).toBeNull();
        expect(twoFall.publishedCapacityT).toBeNull();
        expect(twoFall.capacityBasis).toBeNull();
        expect(twoFall.reeving).toBe("2-fall");
        expect(twoFall.message).toContain("2-fall");
        expect(twoFall.message).toContain("4-fall");

        expectFailure(
            capacityAt(crane, 20, 42),
            "INVALID",
            "jib-outside-published-range",
        );
    });

    test.each([
        "jaso-j438pa-2r-td-213",
        "jaso-j438pa-2r-2r-213",
    ] as const)(
        "%s keeps exact-jib resolution and remains unsupported for capacity",
        (id) => {
            const catalogue = loadValidatedCatalogue();
            const crane = findCrane(catalogue, id);
            const publishedJibM = requireDefined(
                crane.loadChart[0],
                `${id} chart row`,
            ).jibM.value;

            const exact = resolveJibM(crane, publishedJibM);
            expect(exact).toMatchObject({
                ok: true,
                requestedJibM: publishedJibM,
                effectiveJibM: publishedJibM,
                roundedDown: false,
                usedDefaultJib: false,
            });

            const unpublished = resolveJibM(crane, publishedJibM - 1);
            expect(unpublished.ok).toBe(false);
            if (!unpublished.ok) {
                expect(unpublished.issue).toBe("jib-outside-published-range");
                expect(unpublished.requestedJibM).toBe(publishedJibM - 1);
            }

            expectFailure(
                capacityAt(crane, 30, publishedJibM),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
            expectFailure(
                capacityAt(crane, 30, publishedJibM - 1),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
            const twoFall = expectFailure(
                capacityAt(crane, 30, publishedJibM, "2-fall"),
                "UNSUPPORTED",
                "unsupported-crane-type",
            );
            expect(twoFall.capacityT).toBeNull();
            expect(twoFall.publishedCapacityT).toBeNull();
            expect(twoFall.capacityBasis).toBeNull();
            expect(twoFall.reeving).toBeNull();
            expect(twoFall.message).toContain("luffing-jib");
        },
    );
});
