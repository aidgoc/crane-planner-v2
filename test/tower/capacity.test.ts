import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { capacityAt } from "../../src/tower/capacity";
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
        expect(result.source.document).toContain(
            "02D_FEM1001mt_MCT88_2006_40-21",
        );
        expect(result.source.page).toBe(4);
        expect(result.source.section).toBe("Load curves - upper 5 t hook table");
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
        expect(result.source.document).toContain(
            "02D_FEM1001mt_MCT85F5_2026_05-0",
        );
        expect(result.source.page).toBe(3);
        expect(result.source.section).toBe("Load curves - 5 t hook curve");
    });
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
