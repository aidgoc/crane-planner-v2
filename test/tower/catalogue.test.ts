import { describe, expect, test } from "vitest";
import rawCatalogue from "../../data/tower/crane-catalogue.json";
import {
    loadTowerCatalogue,
    validateCatalogue,
} from "../../src/tower/catalogue";
import type {
    CatalogueValidationError,
    CatalogueValidationResult,
} from "../../src/tower/catalogue";
import type {
    CraneCatalogueEntry,
    TowerCraneCatalogue,
} from "../../src/tower/types";

type JsonObject = Record<string, unknown>;
type JsonPath = readonly (string | number)[];

interface ErrorExpectation {
    readonly path: string;
    readonly message: string;
}

interface MutationCase extends ErrorExpectation {
    readonly name: string;
    readonly mutate: (catalogue: JsonObject) => void;
}

interface InvalidNumericCase {
    readonly name: string;
    readonly value: unknown;
    readonly message: string;
}

const realCatalogueData: unknown = rawCatalogue;

function isJsonObject(value: unknown): value is JsonObject {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneCatalogue(): JsonObject {
    const clone: unknown = structuredClone(realCatalogueData);

    if (!isJsonObject(clone)) {
        throw new Error("The real catalogue fixture must be a JSON object.");
    }

    return clone;
}

function getAt(root: unknown, path: JsonPath): unknown {
    let current = root;

    for (const segment of path) {
        if (typeof segment === "number") {
            if (!Array.isArray(current)) {
                throw new Error(`Expected an array at segment ${segment}.`);
            }

            current = current[segment];
        } else {
            if (!isJsonObject(current)) {
                throw new Error(`Expected an object at segment ${segment}.`);
            }

            current = current[segment];
        }
    }

    return current;
}

function objectAt(root: unknown, path: JsonPath): JsonObject {
    const value = getAt(root, path);

    if (!isJsonObject(value)) {
        throw new Error(`Expected an object at ${path.join(".")}.`);
    }

    return value;
}

function arrayAt(root: unknown, path: JsonPath): unknown[] {
    const value = getAt(root, path);

    if (!Array.isArray(value)) {
        throw new Error(`Expected an array at ${path.join(".")}.`);
    }

    return value;
}

function setValue(root: unknown, path: JsonPath, value: unknown): void {
    if (path.length === 0) {
        throw new Error("A value path must not be empty.");
    }

    const parent = getAt(root, path.slice(0, -1));
    const key = path[path.length - 1];

    if (key === undefined) {
        throw new Error("A value path must have a final segment.");
    }

    if (typeof key === "number") {
        if (!Array.isArray(parent)) {
            throw new Error(`Expected an array at segment ${key}.`);
        }

        parent[key] = value;
        return;
    }

    if (!isJsonObject(parent)) {
        throw new Error(`Expected an object at segment ${key}.`);
    }

    Object.defineProperty(parent, key, {
        value,
        enumerable: true,
        configurable: true,
        writable: true,
    });
}

function deleteValue(root: unknown, path: JsonPath): void {
    if (path.length === 0) {
        throw new Error("A deletion path must not be empty.");
    }

    const parent = getAt(root, path.slice(0, -1));
    const key = path[path.length - 1];

    if (key === undefined) {
        throw new Error("A deletion path must have a final segment.");
    }

    if (typeof parent !== "object" || parent === null) {
        throw new Error(`Expected an object or array at segment ${key}.`);
    }

    if (!Reflect.deleteProperty(parent, key)) {
        throw new Error(`Could not delete segment ${String(key)}.`);
    }
}

function cranePath(
    index: number,
    ...segments: readonly (string | number)[]
): JsonPath {
    return ["cranes", index, ...segments];
}

function formatPath(path: JsonPath): string {
    let formatted = "";

    for (const segment of path) {
        if (typeof segment === "number") {
            formatted += `[${segment}]`;
        } else if (formatted.length === 0) {
            formatted = segment;
        } else {
            formatted += `.${segment}`;
        }
    }

    return formatted;
}

function appendValidCrane(catalogue: JsonObject, suffix: string): void {
    const source = objectAt(catalogue, ["cranes", 0]);
    const clone: unknown = structuredClone(source);

    if (!isJsonObject(clone)) {
        throw new Error("The cloned crane must be an object.");
    }

    clone.id = `potain-mct-88-${suffix}`;
    clone.modelId = `potain-mct-88-${suffix}`;
    clone.modelName = `Potain MCT 88 ${suffix}`;
    clone.configuration = `${suffix} configuration`;
    arrayAt(catalogue, ["cranes"]).push(clone);
}

function expectValid(result: CatalogueValidationResult): TowerCraneCatalogue {
    expect(result).toMatchObject({ ok: true });

    if (!result.ok) {
        throw new Error(
            `Expected a valid catalogue: ${JSON.stringify(result.errors)}`,
        );
    }

    return result.catalogue;
}

function expectInvalid(
    result: CatalogueValidationResult,
): readonly CatalogueValidationError[] {
    expect(result).toMatchObject({ ok: false });

    if (result.ok) {
        throw new Error("Expected catalogue validation to fail.");
    }

    return result.errors;
}

function expectInvalidWith(
    result: CatalogueValidationResult,
    expectations: readonly ErrorExpectation[],
): void {
    const errors = expectInvalid(result);

    for (const expectation of expectations) {
        expect(errors).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    path: expectation.path,
                    message: expect.stringContaining(expectation.message),
                }),
            ]),
        );
    }
}

function runMutation(
    mutate: (catalogue: JsonObject) => void,
): CatalogueValidationResult {
    const catalogue = cloneCatalogue();
    mutate(catalogue);
    return validateCatalogue(catalogue);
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

function requireDefined<T>(
    value: T | undefined,
    context: string,
): T {
    if (value === undefined) {
        throw new Error(`Expected ${context} to exist`);
    }

    return value;
}

describe("loadTowerCatalogue", () => {
    test("returns a successful validated catalogue", () => {
        const catalogue = expectValid(loadTowerCatalogue());

        expect(catalogue.schemaVersion).toBe(1);
        expect(catalogue.defaultCraneId).toBe("potain-mct-88");
        expect(catalogue.cranes).toHaveLength(4);
    });

    test("returns a freshly constructed catalogue for every call", () => {
        const first = expectValid(loadTowerCatalogue());
        const second = expectValid(loadTowerCatalogue());
        const firstCrane = requireDefined(first.cranes[0], "first crane");
        const secondCrane = requireDefined(second.cranes[0], "second crane");
        const firstRow = requireDefined(
            firstCrane.loadChart[0],
            "first crane load chart row 0",
        );
        const secondRow = requireDefined(
            secondCrane.loadChart[0],
            "second crane load chart row 0",
        );
        const firstPoint = requireDefined(
            firstRow.points[0],
            "first crane load chart row 0 point 0",
        );
        const secondPoint = requireDefined(
            secondRow.points[0],
            "second crane load chart row 0 point 0",
        );

        expect(first).not.toBe(second);
        expect(first.cranes).not.toBe(second.cranes);
        expect(firstCrane).not.toBe(secondCrane);
        expect(firstCrane.sources).not.toBe(secondCrane.sources);
        expect(firstCrane.maxCapacityT.provenance).not.toBe(
            secondCrane.maxCapacityT.provenance,
        );
        expect(firstRow).not.toBe(secondRow);
        expect(firstPoint).not.toBe(secondPoint);
    });

    test("matches direct validation of the imported JSON without aliasing it", () => {
        const loaded = expectValid(loadTowerCatalogue());
        const directlyValidated = expectValid(
            validateCatalogue(realCatalogueData),
        );

        expect(loaded).toEqual(directlyValidated);
        expect(loaded).not.toBe(directlyValidated);
        expect(loaded).not.toBe(realCatalogueData);
        expect(loaded.cranes).not.toBe(directlyValidated.cranes);
    });

    test("does not modify the imported catalogue or share state between calls", () => {
        const before = JSON.stringify(realCatalogueData);
        const first = expectValid(loadTowerCatalogue());
        const second = expectValid(loadTowerCatalogue());
        const firstCrane = requireDefined(first.cranes[0], "first crane");
        const secondCrane = requireDefined(second.cranes[0], "second crane");
        const firstRow = requireDefined(
            firstCrane.loadChart[0],
            "first crane load chart row 0",
        );
        const secondRow = requireDefined(
            secondCrane.loadChart[0],
            "second crane load chart row 0",
        );
        const firstPoint = requireDefined(
            firstRow.points[0],
            "first crane load chart row 0 point 0",
        );
        const secondPoint = requireDefined(
            secondRow.points[0],
            "second crane load chart row 0 point 0",
        );

        expect(Reflect.set(firstPoint.radiusM, "value", 999)).toBe(true);
        expect(secondPoint.radiusM.value).toBe(16.3);
        expect(JSON.stringify(realCatalogueData)).toBe(before);
    });
});

describe("real catalogue acceptance", () => {
    test("validates the real catalogue and retains the documented root", () => {
        const catalogue = expectValid(validateCatalogue(realCatalogueData));

        expect(catalogue.schemaVersion).toBe(1);
        expect(catalogue.defaultCraneId).toBe("potain-mct-88");
        expect(catalogue.cranes).toHaveLength(4);
        expect(catalogue.cranes.map((crane) => crane.id)).toEqual([
            "potain-mct-88",
            "potain-mct-85-f5",
            "jaso-j438pa-2r-td-213",
            "jaso-j438pa-2r-2r-213",
        ]);

        const firstCrane = requireDefined(catalogue.cranes[0], "cranes[0]");
        const secondCrane = requireDefined(catalogue.cranes[1], "cranes[1]");

        expect(firstCrane.id).toBe("potain-mct-88");
        expect(firstCrane.name).toBe("Potain MCT 88");
        expect(secondCrane.name).toBe("Potain MCT 85 F5");
    });

    test("retains both documented JASO configurations of one luffing model", () => {
        const catalogue = expectValid(validateCatalogue(realCatalogueData));
        const td = findCrane(catalogue, "jaso-j438pa-2r-td-213");
        const twoR = findCrane(catalogue, "jaso-j438pa-2r-2r-213");

        expect(td.id).not.toBe(twoR.id);
        expect(td.modelId).toBe("jaso-j438pa-2r");
        expect(twoR.modelId).toBe("jaso-j438pa-2r");
        expect(td.modelName).toBe("JASO J438PA.2R");
        expect(twoR.modelName).toBe("JASO J438PA.2R");
        expect(td.configuration).toBe("213 ft TD");
        expect(twoR.configuration).toBe("213 ft 2R");
        expect(td.configuration).not.toBe(twoR.configuration);
        expect(td.craneType).toBe("luffing-jib");
        expect(twoR.craneType).toBe("luffing-jib");
    });

    // Source counts: data/tower/validation-calculation.txt sections D and K,
    // and data/tower/SOURCES.md sections 3.2 and 4.2.
    test.each([
        { id: "potain-mct-88", name: "Potain MCT 88" },
        { id: "potain-mct-85-f5", name: "Potain MCT 85 F5" },
    ])(
        "$name retains eight jib configurations, eight chart rows and 86 points",
        ({ id }) => {
            const catalogue = expectValid(
                validateCatalogue(realCatalogueData),
            );
            const crane = findCrane(catalogue, id);
            const expectedJibs = [20, 25, 30, 35, 40, 45, 50, 52];
            const chartPointCount = crane.loadChart.reduce(
                (total, row) => total + row.points.length,
                0,
            );

            expect(crane.tipLoadByJib).toHaveLength(8);
            expect(
                crane.tipLoadByJib.map((entry) => entry.jibM.value),
            ).toEqual(expectedJibs);
            expect(crane.loadChart).toHaveLength(8);
            expect(crane.loadChart.map((row) => row.jibM.value)).toEqual(
                expectedJibs,
            );
            expect(chartPointCount).toBe(86);
        },
    );

    // Source counts: data/tower/validation-calculation.txt sections D and K.
    // Chart values: JASO J438PA.2R data sheet p. 2, TD 35,300 lb and
    // 2R 39,700 lb 213 ft rows; conversions documented in SOURCES.md 6.1.
    test("retains both JASO chart rows with nine points each", () => {
        const catalogue = expectValid(validateCatalogue(realCatalogueData));
        const td = findCrane(catalogue, "jaso-j438pa-2r-td-213");
        const twoR = findCrane(catalogue, "jaso-j438pa-2r-2r-213");

        for (const crane of [td, twoR]) {
            expect(crane.tipLoadByJib).toHaveLength(1);
            expect(crane.loadChart).toHaveLength(1);

            const row = requireDefined(
                crane.loadChart[0],
                `${crane.id} load chart row 0`,
            );

            expect(row.points).toHaveLength(9);
            expect(row.jibM.value).toBe(64.92240000000001);
            expect(row.minRadiusM.value).toBe(24.9936);
        }

        const tdTip = requireDefined(
            td.tipLoadByJib[0],
            "TD tip-load entry 0",
        );
        const twoRTip = requireDefined(
            twoR.tipLoadByJib[0],
            "2R tip-load entry 0",
        );

        expect(td.maxCapacityT.value).toBe(16.011810661);
        expect(twoR.maxCapacityT.value).toBe(18.007617089);
        expect(tdTip.tipT.value).toBe(3.4019427749999998);
        expect(twoRTip.tipT.value).toBe(2.993709642);
    });

    // Source: JASO J438PA.2R data sheet pp. 6-7 packing list, 45,310 lb;
    // NotStated evidence documented in SOURCES.md 6.3.
    test("retains the documented JASO transport package and NotStated values", () => {
        const catalogue = expectValid(validateCatalogue(realCatalogueData));
        const td = findCrane(catalogue, "jaso-j438pa-2r-td-213");
        const twoR = findCrane(catalogue, "jaso-j438pa-2r-2r-213");

        for (const crane of [td, twoR]) {
            expect(crane.heightUnderHookM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.freestandingHeightM).not.toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.mastWidthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.baseWidthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.counterJibLengthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.counterJibRadiusM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.heaviestErectionComponent).toMatchObject({
                kind: "notStated",
            });
            expect(crane.combinedTransportPackage).toBeDefined();
            expect(crane.combinedTransportPackage?.name).toBe(
                "Counter-jib + mechanisms + reeving block + auxiliary jib",
            );
            expect(crane.combinedTransportPackage?.massT.value).toBe(
                20.5522702847,
            );
            expect(
                crane.combinedTransportPackage?.massT.provenance.kind,
            ).toBe("source");
        }
    });

    test("retains the documented JASO freestanding height", () => {
        const catalogue = expectValid(validateCatalogue(realCatalogueData));

        for (const id of [
            "jaso-j438pa-2r-td-213",
            "jaso-j438pa-2r-2r-213",
        ]) {
            const crane = findCrane(catalogue, id);

            expect(crane.freestandingHeightM).toMatchObject({
                value: 72.2376,
                provenance: {
                    kind: "source",
                    sourceId: "datasheetOverview",
                },
            });
        }
    });

    // Source values: Potain MCT 88 datasheet (2006 edition), PDF p. 4,
    // upper 5 t hook table. Documented in data/tower/SOURCES.md section 3
    // and data/tower/validation-calculation.txt section E.
    test.each([
        {
            name: "30 m jib tip",
            jibM: 30,
            radiusM: undefined,
            expectedT: 2.5,
        },
        {
            name: "52 m jib tip",
            jibM: 52,
            radiusM: undefined,
            expectedT: 1.1,
        },
        {
            name: "30 m jib at the 20 m published point",
            jibM: 30,
            radiusM: 20,
            expectedT: 3.9,
        },
        {
            name: "30 m jib at the 29 m published point",
            jibM: 30,
            radiusM: 29,
            expectedT: 2.5,
        },
        {
            name: "52 m jib at the 40 m published point",
            jibM: 52,
            radiusM: 40,
            expectedT: 1.55,
        },
    ])(
        "retains the documented MCT 88 $name",
        ({ jibM, radiusM, expectedT }) => {
            const catalogue = expectValid(
                validateCatalogue(realCatalogueData),
            );
            const crane = findCrane(catalogue, "potain-mct-88");

            if (radiusM === undefined) {
                const tipEntry = crane.tipLoadByJib.find(
                    (entry) => entry.jibM.value === jibM,
                );

                expect(tipEntry).toBeDefined();
                expect(tipEntry?.tipT.value).toBe(expectedT);
                return;
            }

            const row = crane.loadChart.find(
                (chartRow) => chartRow.jibM.value === jibM,
            );
            const point = row?.points.find(
                (chartPoint) => chartPoint.radiusM.value === radiusM,
            );

            expect(point).toBeDefined();
            expect(point?.capacityT.value).toBe(expectedT);
        },
    );

    test("retains the documented MCT 85 F5 25 m summary/chart discrepancy", () => {
        // Source: MCT 85 F5 p. 1 tip summary says 3.00 t; p. 3 chart endpoint
        // says 3.02 t. Documented in SOURCES.md section 4.2.
        const catalogue = expectValid(validateCatalogue(realCatalogueData));
        const crane = findCrane(catalogue, "potain-mct-85-f5");
        const tipEntry = crane.tipLoadByJib.find(
            (entry) => entry.jibM.value === 25,
        );
        const row = crane.loadChart.find(
            (chartRow) => chartRow.jibM.value === 25,
        );
        const endpoint = row?.points.at(-1);

        expect(tipEntry).toBeDefined();
        expect(tipEntry?.tipT.value).toBe(3);
        expect(row).toBeDefined();
        expect(endpoint).toBeDefined();
        expect(endpoint?.radiusM.value).toBe(25);
        expect(endpoint?.capacityT.value).toBe(3.02);
    });
});

describe("root catalogue structure", () => {
    test.each([
        { label: "null", input: null },
        { label: "undefined", input: undefined },
        { label: "number", input: 42 },
        { label: "string", input: "catalogue" },
        { label: "boolean", input: true },
        { label: "array", input: [] },
    ])("rejects $label input with a root diagnostic", ({ input }) => {
        expectInvalidWith(validateCatalogue(input), [
            {
                path: "$",
                message: "must be a non-null object and not an array.",
            },
        ]);
    });

    test("rejects an empty object", () => {
        expectInvalidWith(validateCatalogue({}), [
            { path: "schemaVersion", message: "is required." },
            { path: "defaultCraneId", message: "is required." },
            { path: "cranes", message: "is required." },
        ]);
    });

    test("rejects a missing schemaVersion", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, ["schemaVersion"]);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "schemaVersion", message: "is required." },
        ]);
    });

    test.each([2, 0, "1", null])(
        "rejects unsupported schemaVersion %s",
        (schemaVersion) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, ["schemaVersion"], schemaVersion);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "schemaVersion",
                    message:
                        "must be exactly 1; no other schema version is supported.",
                },
            ]);
        },
    );

    test("rejects missing cranes", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, ["cranes"]);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes", message: "is required." },
        ]);
    });

    test.each([null, {}, "cranes", 4])(
        "rejects a malformed cranes container: %s",
        (cranes) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, ["cranes"], cranes);

            expectInvalidWith(validateCatalogue(catalogue), [
                { path: "cranes", message: "must be an array." },
            ]);
        },
    );

    test("rejects a null crane entry", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, ["cranes", 1], null);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[1]", message: "must be a non-null object." },
        ]);
    });

    test("rejects fewer than four entries", () => {
        const catalogue = cloneCatalogue();
        arrayAt(catalogue, ["cranes"]).pop();

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes",
                message: "must contain between 4 and 6 entries; found 3.",
            },
        ]);
    });

    test("rejects seven entries", () => {
        const catalogue = cloneCatalogue();
        appendValidCrane(catalogue, "extra-one");
        appendValidCrane(catalogue, "extra-two");
        appendValidCrane(catalogue, "extra-three");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes",
                message: "must contain between 4 and 6 entries; found 7.",
            },
        ]);
    });

    test("accepts the documented four-entry catalogue", () => {
        expectValid(validateCatalogue(cloneCatalogue()));
    });

    test("accepts a valid five-entry catalogue", () => {
        const catalogue = cloneCatalogue();
        appendValidCrane(catalogue, "five");

        expectValid(validateCatalogue(catalogue));
    });

    test("accepts a valid six-entry catalogue", () => {
        const catalogue = cloneCatalogue();
        appendValidCrane(catalogue, "five");
        appendValidCrane(catalogue, "six");

        expectValid(validateCatalogue(catalogue));
    });

    test("rejects duplicate crane IDs", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, ["cranes", 1, "id"], "potain-mct-88");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[1].id",
                message: 'duplicates crane id "potain-mct-88"',
            },
        ]);
    });

    test("rejects an empty crane ID", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, ["cranes", 0, "id"], "");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].id",
                message: "must be a non-empty string.",
            },
        ]);
    });

    test("rejects a missing default crane ID", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, ["defaultCraneId"]);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "defaultCraneId", message: "is required." },
        ]);
    });

    test("rejects an unknown default crane ID", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, ["defaultCraneId"], "potain-unknown");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "defaultCraneId",
                message: "does not identify a catalogue crane.",
            },
        ]);
    });

    test("rejects a known but incorrect default crane", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, ["defaultCraneId"], "potain-mct-85-f5");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "defaultCraneId",
                message: 'must be "potain-mct-88".',
            },
        ]);
    });

    test("rejects a catalogue whose first entry is not MCT 88", () => {
        const catalogue = cloneCatalogue();
        const cranes = arrayAt(catalogue, ["cranes"]);
        const first = cranes[0];
        cranes[0] = cranes[1];
        cranes[1] = first;

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].id",
                message:
                    'must be "potain-mct-88" as the first catalogue entry.',
            },
        ]);
    });

    test("rejects inherited root properties that are not own properties", () => {
        const inheritedRoot: unknown = Object.create(cloneCatalogue());

        expectInvalidWith(validateCatalogue(inheritedRoot), [
            { path: "schemaVersion", message: "is required." },
            { path: "defaultCraneId", message: "is required." },
            { path: "cranes", message: "is required." },
        ]);
    });

    test("rejects inherited crane properties that are not own properties", () => {
        const catalogue = cloneCatalogue();
        const baseEntry = objectAt(catalogue, ["cranes", 0]);
        const inheritedEntry: unknown = Object.create(baseEntry);
        setValue(catalogue, ["cranes", 0], inheritedEntry);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].id", message: "is required." },
            { path: "cranes[0].name", message: "is required." },
            { path: "cranes[0].maxCapacityT", message: "is required." },
        ]);
    });
});

describe("source registries", () => {
    test("rejects a missing source registry", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "sources"));

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].sources", message: "is required." },
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message:
                    "cannot be resolved because this crane's source registry is invalid.",
            },
        ]);
    });

    test.each([null, [], "sources", 5])(
        "rejects a malformed source registry: %s",
        (sources) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, cranePath(0, "sources"), sources);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].sources",
                    message: "must be a non-null object.",
                },
            ]);
        },
    );

    test("rejects an empty source registry when fields reference sources", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "sources"), {});

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test.each([
        { name: "empty", sourceId: "" },
        { name: "whitespace", sourceId: "   " },
    ])("rejects a $name source ID", ({ sourceId }) => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "sources", sourceId), {
            document: "Unused source",
            page: 1,
        });

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: `cranes[0].sources[${JSON.stringify(sourceId)}]`,
                message: "Source IDs must be non-empty strings.",
            },
        ]);
    });

    test("accepts an additional valid source ID outside the original names", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "sources", "projectCapacity"), {
            document: "Project capacity confirmation",
            page: 7,
            note: "Open source-ID vocabulary",
        });
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "projectCapacity",
        );

        const validated = expectValid(validateCatalogue(catalogue));
        const crane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const projectSource = requireDefined(
            crane.sources.projectCapacity,
            "validated.cranes[0].sources.projectCapacity",
        );

        expect(crane.maxCapacityT.provenance.sourceId).toBe("projectCapacity");
        expect(projectSource.document).toBe("Project capacity confirmation");
        expect(projectSource.page).toBe(7);
    });

    test("rejects a missing source document", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "document"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: 'cranes[0].sources["datasheetOverview"].document',
                message: "is required.",
            },
        ]);
    });

    test.each([
        { name: "empty", document: "" },
        { name: "whitespace", document: "   " },
    ])("rejects a $name source document", ({ document }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "document"),
            document,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: 'cranes[0].sources["datasheetOverview"].document',
                message: "must be a non-empty string.",
            },
        ]);
    });

    test("rejects a missing source page", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "page"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: 'cranes[0].sources["datasheetOverview"].page',
                message: "is required.",
            },
        ]);
    });

    test.each([
        { name: "zero", page: 0 },
        { name: "negative", page: -1 },
        { name: "fractional", page: 1.5 },
        { name: "NaN", page: Number.NaN },
        { name: "infinite", page: Number.POSITIVE_INFINITY },
        { name: "numeric string", page: "1" },
        { name: "null", page: null },
    ])("rejects a $name source page", ({ page }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "page"),
            page,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: 'cranes[0].sources["datasheetOverview"].page',
                message: "must be a positive integer.",
            },
        ]);
    });

    test.each(["section", "url", "note"])(
        "rejects malformed optional %s metadata",
        (key) => {
            const catalogue = cloneCatalogue();
            setValue(
                catalogue,
                cranePath(0, "sources", "datasheetOverview", key),
                42,
            );

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: `cranes[0].sources["datasheetOverview"].${key}`,
                    message: "must be a string when present.",
                },
            ]);
        },
    );

    test("rejects a missing referenced source", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "missingSource",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test("rejects a source ID registered only on another crane", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "packingList",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test.each(["toString", "constructor", "__proto__"])(
        "does not resolve the inherited %s source reference",
        (sourceId) => {
            const catalogue = cloneCatalogue();
            setValue(
                catalogue,
                cranePath(0, "maxCapacityT", "provenance", "sourceId"),
                sourceId,
            );

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].maxCapacityT.provenance.sourceId",
                    message:
                        "must name an own source in this crane's source registry.",
                },
            ]);
        },
    );

    test.each(["toString", "constructor", "__proto__"])(
        "accepts an own source ID that shadows %s",
        (sourceId) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, cranePath(0, "sources", sourceId), {
                document: "Prototype-shadowing own source",
                page: 1,
            });
            setValue(
                catalogue,
                cranePath(0, "maxCapacityT", "provenance", "sourceId"),
                sourceId,
            );

            const validated = expectValid(validateCatalogue(catalogue));
            const sources = requireDefined(
                validated.cranes[0],
                "validated.cranes[0]",
            ).sources;

            expect(Object.hasOwn(sources, sourceId)).toBe(true);
            expect(sources[sourceId]?.document).toBe(
                "Prototype-shadowing own source",
            );
            expect(Object.getPrototypeOf(sources)).toBe(Object.prototype);
        },
    );

    test("does not pollute prototypes while validating a __proto__ source", () => {
        const catalogue = cloneCatalogue();
        const objectPrototypeKeys = Object.getOwnPropertyNames(
            Object.prototype,
        ).sort();
        const arrayPrototypeKeys = Object.getOwnPropertyNames(
            Array.prototype,
        ).sort();

        setValue(catalogue, cranePath(0, "sources", "__proto__"), {
            document: "Prototype-safe source",
            page: 1,
        });
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "__proto__",
        );

        const validated = expectValid(validateCatalogue(catalogue));
        const sources = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        ).sources;

        expect(Object.getPrototypeOf(sources)).toBe(Object.prototype);
        expect(Object.hasOwn(sources, "__proto__")).toBe(true);
        expect("polluted" in {}).toBe(false);
        expect(Object.prototype.hasOwnProperty.call({}, "polluted")).toBe(
            false,
        );
        expect(Object.getOwnPropertyNames(Object.prototype).sort()).toEqual(
            objectPrototypeKeys,
        );
        expect(Object.getOwnPropertyNames(Array.prototype).sort()).toEqual(
            arrayPrototypeKeys,
        );
    });
});

describe("provenance and NotStated representations", () => {
    test("rejects a bare numeric value", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxCapacityT"), 5);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT",
                message: "must be a non-null object with value and provenance.",
            },
        ]);
    });

    test("rejects a missing numeric value", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "maxCapacityT", "value"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.value",
                message: "is required.",
            },
        ]);
    });

    test("rejects missing provenance", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "maxCapacityT", "provenance"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance",
                message: "is required.",
            },
        ]);
    });

    test("rejects null provenance", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxCapacityT", "provenance"), null);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance",
                message: "must be a non-null object.",
            },
        ]);
    });

    test("rejects an unknown provenance kind", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "kind"),
            "estimated",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.kind",
                message: 'must be "source" or "indicative".',
            },
        ]);
    });

    test("rejects a missing sourceId", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message: "is required.",
            },
        ]);
    });

    test.each([
        { name: "empty", sourceId: "" },
        { name: "whitespace", sourceId: "   " },
    ])("rejects a $name sourceId", ({ sourceId }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            sourceId,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message: "must be a non-empty string.",
            },
        ]);
    });

    test("rejects an unknown sourceId", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "notRegistered",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxCapacityT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test("accepts a valid sourced numeric value", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");

        expect(crane.maxCapacityT).toMatchObject({
            value: 5,
            provenance: {
                kind: "source",
                sourceId: "datasheetOverview",
            },
        });
    });

    test("accepts the documented indicative default jib", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");

        expect(crane.defaultJibM.value).toBe(30);
        expect(crane.defaultJibM.provenance.kind).toBe("indicative");

        if (crane.defaultJibM.provenance.kind === "indicative") {
            expect(
                crane.defaultJibM.provenance.basis.trim().length,
            ).toBeGreaterThan(0);
        }
    });

    test("rejects a missing indicative basis", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "defaultJibM", "provenance", "basis"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].defaultJibM.provenance.basis",
                message: "is required.",
            },
        ]);
    });

    test.each([
        { name: "empty", basis: "" },
        { name: "whitespace", basis: "   " },
    ])("rejects a $name indicative basis", ({ basis }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "defaultJibM", "provenance", "basis"),
            basis,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].defaultJibM.provenance.basis",
                message: "must be a non-empty string.",
            },
        ]);
    });

    test.each([
        {
            name: "chart capacity",
            path: cranePath(
                0,
                "loadChart",
                0,
                "points",
                0,
                "capacityT",
                "provenance",
            ),
        },
        {
            name: "chart radius",
            path: cranePath(
                0,
                "loadChart",
                0,
                "points",
                0,
                "radiusM",
                "provenance",
            ),
        },
        {
            name: "published jib",
            path: cranePath(0, "tipLoadByJib", 0, "jibM", "provenance"),
        },
        {
            name: "published minimum radius",
            path: cranePath(0, "loadChart", 0, "minRadiusM", "provenance"),
        },
        {
            name: "maximum capacity",
            path: cranePath(0, "maxCapacityT", "provenance"),
        },
        {
            name: "maximum jib",
            path: cranePath(0, "maxJibLengthM", "provenance"),
        },
    ])("rejects indicative $name", ({ path }) => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, [...path, "kind"], "indicative");
        setValue(catalogue, [...path, "basis"], "Test assumption");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: `${formatPath(path)}.kind`,
                message: 'must be "source" for this field.',
            },
        ]);
    });

    test("accepts an indicative component mass", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(
                0,
                "heaviestErectionComponent",
                "massT",
                "provenance",
            ),
            { kind: "indicative", basis: "Test erection assumption" },
        );

        const validated = expectValid(validateCatalogue(catalogue));
        const crane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );

        expect(crane.heaviestErectionComponent).toMatchObject({
            massT: {
                value: 4.38,
                provenance: {
                    kind: "indicative",
                    basis: "Test erection assumption",
                },
            },
        });
    });

    test("accepts an indicative transport package mass", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(2, "combinedTransportPackage", "massT", "provenance"),
            { kind: "indicative", basis: "Test transport assumption" },
        );

        const validated = expectValid(validateCatalogue(catalogue));
        const crane = requireDefined(
            validated.cranes[2],
            "validated.cranes[2]",
        );

        expect(crane.combinedTransportPackage?.massT).toMatchObject({
            value: 20.5522702847,
            provenance: {
                kind: "indicative",
                basis: "Test transport assumption",
            },
        });
    });

    test("rejects a NotStated value without a reason", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "freestandingHeightM", "reason"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].freestandingHeightM.reason",
                message: "is required.",
            },
        ]);
    });

    test.each([
        { name: "empty", reason: "" },
        { name: "whitespace", reason: "   " },
    ])("rejects a $name NotStated reason", ({ reason }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "freestandingHeightM", "reason"),
            reason,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].freestandingHeightM.reason",
                message: "must be a non-empty string.",
            },
        ]);
    });

    test("rejects a numeric value attached to NotStated", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "freestandingHeightM", "value"), 1);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].freestandingHeightM.value",
                message:
                    "must not be present on a notStated representation.",
            },
        ]);
    });

    test("rejects provenance attached to NotStated", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "freestandingHeightM", "provenance"),
            { kind: "source", sourceId: "datasheetOverview" },
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].freestandingHeightM.provenance",
                message:
                    "must not be present on a notStated representation.",
            },
        ]);
    });
});

describe("numeric and required fields", () => {
    test.each<InvalidNumericCase>([
        {
            name: "NaN",
            value: Number.NaN,
            message: "must be a finite number.",
        },
        {
            name: "positive infinity",
            value: Number.POSITIVE_INFINITY,
            message: "must be a finite number.",
        },
        {
            name: "negative infinity",
            value: Number.NEGATIVE_INFINITY,
            message: "must be a finite number.",
        },
        {
            name: "a numeric string",
            value: "5",
            message: "must be a finite number.",
        },
        {
            name: "null",
            value: null,
            message: "must be a finite number.",
        },
        {
            name: "zero",
            value: 0,
            message: "must be greater than zero.",
        },
        {
            name: "a negative value",
            value: -2,
            message: "must be greater than zero.",
        },
    ])("rejects $name as a catalogue number", ({ value, message }) => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxCapacityT", "value"), value);

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].maxCapacityT.value", message },
        ]);
    });

    const missingRequiredFieldCases: MutationCase[] = [
        {
            name: "name",
            mutate: (catalogue) => deleteValue(catalogue, cranePath(0, "name")),
            path: "cranes[0].name",
            message: "is required.",
        },
        {
            name: "standard",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "standard")),
            path: "cranes[0].standard",
            message: "is required.",
        },
        {
            name: "modelId",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "modelId")),
            path: "cranes[0].modelId",
            message: "is required.",
        },
        {
            name: "modelName",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "modelName")),
            path: "cranes[0].modelName",
            message: "is required.",
        },
        {
            name: "configuration",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "configuration")),
            path: "cranes[0].configuration",
            message: "is required.",
        },
        {
            name: "craneType",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "craneType")),
            path: "cranes[0].craneType",
            message: "is required.",
        },
        {
            name: "maxCapacityT",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "maxCapacityT")),
            path: "cranes[0].maxCapacityT",
            message: "is required.",
        },
        {
            name: "maxJibLengthM",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "maxJibLengthM")),
            path: "cranes[0].maxJibLengthM",
            message: "is required.",
        },
        {
            name: "defaultJibM",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "defaultJibM")),
            path: "cranes[0].defaultJibM",
            message: "is required.",
        },
        {
            name: "tipLoadByJib",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "tipLoadByJib")),
            path: "cranes[0].tipLoadByJib",
            message: "is required.",
        },
        {
            name: "loadChart",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "loadChart")),
            path: "cranes[0].loadChart",
            message: "is required.",
        },
        {
            name: "dimensions",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "dimensions")),
            path: "cranes[0].dimensions",
            message: "is required.",
        },
        {
            name: "heightUnderHookM",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "heightUnderHookM")),
            path: "cranes[0].heightUnderHookM",
            message: "is required.",
        },
        {
            name: "freestandingHeightM",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "freestandingHeightM")),
            path: "cranes[0].freestandingHeightM",
            message: "is required.",
        },
        {
            name: "heaviestErectionComponent",
            mutate: (catalogue) =>
                deleteValue(
                    catalogue,
                    cranePath(0, "heaviestErectionComponent"),
                ),
            path: "cranes[0].heaviestErectionComponent",
            message: "is required.",
        },
        {
            name: "sources",
            mutate: (catalogue) =>
                deleteValue(catalogue, cranePath(0, "sources")),
            path: "cranes[0].sources",
            message: "is required.",
        },
    ];

    test.each(missingRequiredFieldCases)(
        "rejects a missing required $name field",
        ({ mutate, path, message }) => {
            expectInvalidWith(runMutation(mutate), [{ path, message }]);
        },
    );

    test.each([
        "mastWidthM",
        "counterJibLengthM",
        "baseWidthM",
        "counterJibRadiusM",
    ])("rejects a missing required dimension %s", (dimension) => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "dimensions", dimension));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: `cranes[0].dimensions.${dimension}`,
                message: "is required.",
            },
        ]);
    });

    test.each([
        { field: "name", value: 42 },
        { field: "standard", value: [] },
        { field: "configuration", value: null },
        { field: "modelId", value: false },
        { field: "modelName", value: {} },
    ])("rejects a non-string $field", ({ field, value }) => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, field), value);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: `cranes[0].${field}`,
                message: "must be a string.",
            },
        ]);
    });

    test.each(["", "   "])(
        "rejects an empty or whitespace required string: %j",
        (value) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, cranePath(0, "name"), value);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].name",
                    message: "must be a non-empty string.",
                },
            ]);
        },
    );

    test("rejects an unknown crane type", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "craneType"), "hammerhead");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].craneType",
                message: 'must be "trolley-jib" or "luffing-jib".',
            },
        ]);
    });

    test.each([
        { field: "dimensions", value: null },
        { field: "dimensions", value: [] },
        { field: "maxCapacityT", value: null },
        { field: "maxCapacityT", value: [] },
        { field: "heightUnderHookM", value: null },
        { field: "freestandingHeightM", value: [] },
    ])("rejects a malformed $field object", ({ field, value }) => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, field), value);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: `cranes[0].${field}`,
                message: "must be a non-null object",
            },
        ]);
    });
});

describe("tip-load tables", () => {
    test("rejects a missing tip-load table", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "tipLoadByJib"));

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].tipLoadByJib", message: "is required." },
        ]);
    });

    test("rejects an empty tip-load table", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "tipLoadByJib"), []);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib",
                message: "must contain at least one tip-load entry.",
            },
        ]);
    });

    test.each([null, {}, "tipLoadByJib"])(
        "rejects a malformed tip-load table: %s",
        (table) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, cranePath(0, "tipLoadByJib"), table);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].tipLoadByJib",
                    message: "must be an array.",
                },
            ]);
        },
    );

    test("rejects a null tip-load entry", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "tipLoadByJib", 0), null);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[0]",
                message: "must be a non-null object.",
            },
        ]);
    });

    test.each(["jibM", "tipT"])(
        "rejects a tip-load entry missing %s",
        (field) => {
            const catalogue = cloneCatalogue();
            deleteValue(catalogue, cranePath(0, "tipLoadByJib", 0, field));

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: `cranes[0].tipLoadByJib[0].${field}`,
                    message: "is required.",
                },
            ]);
        },
    );

    test("rejects duplicate jib lengths", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 1, "jibM", "value"),
            20,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[1].jibM",
                message:
                    "must be strictly greater than the previous jib length.",
            },
        ]);
    });

    test("rejects unsorted jib lengths", () => {
        const catalogue = cloneCatalogue();
        const tipEntries = arrayAt(catalogue, cranePath(0, "tipLoadByJib"));
        const first = tipEntries[0];
        tipEntries[0] = tipEntries[1];
        tipEntries[1] = first;

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[1].jibM",
                message:
                    "must be strictly greater than the previous jib length.",
            },
        ]);
    });

    test("rejects a jib beyond the maximum jib length", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 7, "jibM", "value"),
            53,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[7].jibM",
                message:
                    "must not exceed the crane's maximum jib length.",
            },
        ]);
    });

    test("rejects a tip capacity above the maximum capacity", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 0, "tipT", "value"),
            5.01,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[0].tipT",
                message:
                    "must not exceed the crane's maximum capacity.",
            },
        ]);
    });

    test("rejects a tip capacity that increases with jib length", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 1, "tipT", "value"),
            4.1,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[1].tipT",
                message: "must not increase as the jib length increases.",
            },
        ]);
    });

    test("accepts equal adjacent tip capacities", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 0, "tipT", "value"),
            3,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 2, "capacityT", "value"),
            3,
        );

        expectValid(validateCatalogue(catalogue));
    });

    test("accepts a tip increase within the documented 1e-9 tolerance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 0, "tipT", "value"),
            3,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 2, "capacityT", "value"),
            3,
        );
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 1, "tipT", "value"),
            3 + 1e-9,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 1, "points", 4, "capacityT", "value"),
            3 + 1e-9,
        );

        expectValid(validateCatalogue(catalogue));
    });

    test("rejects a tip increase beyond the documented 1e-9 tolerance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 1, "tipT", "value"),
            3.95 + 1e-9 + 1e-12,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[1].tipT",
                message: "must not increase as the jib length increases.",
            },
        ]);
    });
});

describe("load charts", () => {
    test("rejects a missing load chart", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "loadChart"));

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].loadChart", message: "is required." },
        ]);
    });

    test("rejects an empty load chart", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "loadChart"), []);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart",
                message: "must contain at least one load-chart row.",
            },
        ]);
    });

    test.each([null, {}, "loadChart"])(
        "rejects a malformed load chart: %s",
        (chart) => {
            const catalogue = cloneCatalogue();
            setValue(catalogue, cranePath(0, "loadChart"), chart);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].loadChart",
                    message: "must be an array.",
                },
            ]);
        },
    );

    test("rejects a chart row without points", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "loadChart", 0, "points"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points",
                message: "is required.",
            },
        ]);
    });

    test("rejects a chart row with empty points", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "loadChart", 0, "points"), []);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points",
                message: "must contain at least one chart point.",
            },
        ]);
    });

    test("rejects a malformed chart point", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "loadChart", 0, "points", 0), 42);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[0]",
                message: "must be a non-null object.",
            },
        ]);
    });

    test("rejects duplicate chart jib rows", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 1, "jibM", "value"),
            20,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[1].jibM",
                message:
                    "must be strictly greater than the previous chart row's jib length.",
            },
        ]);
    });

    test("rejects unsorted chart jib rows", () => {
        const catalogue = cloneCatalogue();
        const rows = arrayAt(catalogue, cranePath(0, "loadChart"));
        const first = rows[0];
        rows[0] = rows[1];
        rows[1] = first;

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[1].jibM",
                message:
                    "must be strictly greater than the previous chart row's jib length.",
            },
        ]);
    });

    test("rejects duplicate chart radii", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 1, "radiusM", "value"),
            16.3,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[1].radiusM",
                message: "must be strictly greater than the previous radius.",
            },
        ]);
    });

    test("rejects unsorted chart radii", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 1, "radiusM", "value"),
            16,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[1].radiusM",
                message: "must be strictly greater than the previous radius.",
            },
        ]);
    });

    test.each<InvalidNumericCase>([
        {
            name: "zero",
            value: 0,
            message: "must be greater than zero.",
        },
        {
            name: "negative",
            value: -1,
            message: "must be greater than zero.",
        },
        {
            name: "NaN",
            value: Number.NaN,
            message: "must be a finite number.",
        },
        {
            name: "infinite",
            value: Number.POSITIVE_INFINITY,
            message: "must be a finite number.",
        },
    ])("rejects a $name chart radius", ({ value, message }) => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "radiusM", "value"),
            value,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[0].radiusM.value",
                message,
            },
        ]);
    });

    test("rejects a radius beyond the row's installed jib", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 2, "radiusM", "value"),
            21,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[2].radiusM",
                message: "must not exceed the row's jib length.",
            },
        ]);
    });

    test("rejects a chart capacity above the crane maximum", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "capacityT", "value"),
            5.01,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].points[0].capacityT",
                message:
                    "must not exceed the crane's maximum capacity.",
            },
        ]);
    });

    test("rejects a capacity that increases with radius", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 2, "capacityT", "value"),
            4.9,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[2].points[2].capacityT",
                message: "must not increase as the radius increases.",
            },
        ]);
    });

    test("accepts equal adjacent chart capacities", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 2, "capacityT", "value"),
            4.8,
        );

        expectValid(validateCatalogue(catalogue));
    });

    test("accepts a chart-capacity increase within the 1e-9 tolerance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 2, "capacityT", "value"),
            4.8 + 1e-9,
        );

        expectValid(validateCatalogue(catalogue));
    });

    test("rejects a chart-capacity increase beyond the 1e-9 tolerance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 2, "capacityT", "value"),
            4.8 + 1e-9 + 1e-12,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[2].points[2].capacityT",
                message: "must not increase as the radius increases.",
            },
        ]);
    });

    test("rejects a non-positive minimum radius", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "minRadiusM", "value"),
            0,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].minRadiusM.value",
                message: "must be greater than zero.",
            },
        ]);
    });

    test("rejects a minimum radius beyond the row's jib", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "minRadiusM", "value"),
            21,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].minRadiusM",
                message: "must not exceed the row's jib length.",
            },
        ]);
    });

    test("rejects a minimum radius beyond the first chart point", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "minRadiusM", "value"),
            18,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].minRadiusM",
                message:
                    "must not exceed the first chart point's radius.",
            },
        ]);
    });

    test("rejects a chart jib beyond the maximum jib length", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 7, "jibM", "value"),
            53,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[7].jibM",
                message:
                    "must not exceed the crane's maximum jib length.",
            },
        ]);
    });

    test("rejects a chart row without a corresponding tip-load row", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "jibM", "value"),
            21,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[0].jibM",
                message:
                    "does not match a published tip-load configuration.",
            },
        ]);
    });

    test("rejects a tip-load row without a corresponding chart row", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 0, "jibM", "value"),
            21,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[0].jibM",
                message: "has no corresponding load-chart row.",
            },
        ]);
    });

    test("rejects a default jib beyond the maximum jib length", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "defaultJibM", "value"), 53);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].defaultJibM",
                message:
                    "must not exceed the crane's maximum jib length.",
            },
        ]);
    });

    test("rejects a default jib that is not a published chart configuration", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "defaultJibM", "value"), 31);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].defaultJibM",
                message:
                    "must match a published load-chart configuration.",
            },
        ]);
    });
});

describe("tip-load and chart endpoint consistency", () => {
    test("accepts the unmodified real catalogue's published tip endpoints", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");
        const tipEntry = requireDefined(
            crane.tipLoadByJib.find((entry) => entry.jibM.value === 30),
            "MCT 88 30 m tip-load entry",
        );
        const row = requireDefined(
            crane.loadChart.find((chartRow) => chartRow.jibM.value === 30),
            "MCT 88 30 m chart row",
        );
        const endpoint = requireDefined(
            row.points.find((point) => point.radiusM.value === 30),
            "MCT 88 30 m chart endpoint",
        );

        expect(tipEntry.tipT.value).toBe(2.5);
        expect(endpoint.capacityT.value).toBe(2.5);
    });

    test("rejects an MCT 88 30 m tip load that disagrees with the chart endpoint", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 2, "tipT", "value"),
            2.6,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[2].tipT",
                message:
                    "must equal the published chart endpoint capacity of 2.5 t at the 30 m jib tip (loadChart[2].points[7]); found 2.6 t.",
            },
        ]);
    });

    test("accepts a matching tip load and chart endpoint", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 2, "tipT", "value"),
            2.4,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 7, "capacityT", "value"),
            2.4,
        );

        expectValid(validateCatalogue(catalogue));
    });

    test("accepts the documented MCT 85 F5 25 m tip/chart discrepancy", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-85-f5");
        const tipEntry = requireDefined(
            crane.tipLoadByJib.find((entry) => entry.jibM.value === 25),
            "MCT 85 F5 25 m tip-load entry",
        );
        const row = requireDefined(
            crane.loadChart.find((chartRow) => chartRow.jibM.value === 25),
            "MCT 85 F5 25 m chart row",
        );
        const endpoint = requireDefined(
            row.points.find((point) => point.radiusM.value === 25),
            "MCT 85 F5 25 m chart endpoint",
        );

        expect(tipEntry.tipT.value).toBe(3);
        expect(endpoint.capacityT.value).toBe(3.02);
    });

    test("rejects an unexplained MCT 85 F5 25 m tip value", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(1, "tipLoadByJib", 1, "tipT", "value"),
            3.01,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[1].tipLoadByJib[1].tipT",
                message:
                    "must equal the published chart endpoint capacity of 3.02 t at the 25 m jib tip (loadChart[1].points[4]); found 3.01 t.",
            },
        ]);
    });

    test("rejects an unexplained MCT 85 F5 25 m chart endpoint", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(1, "loadChart", 1, "points", 4, "capacityT", "value"),
            3.03,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[1].tipLoadByJib[1].tipT",
                message:
                    "must equal the published chart endpoint capacity of 3.03 t at the 25 m jib tip (loadChart[1].points[4]); found 3 t.",
            },
        ]);
    });

    test("does not apply the MCT 85 F5 exception to another crane", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 1, "points", 4, "capacityT", "value"),
            3.02,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].tipLoadByJib[1].tipT",
                message:
                    "must equal the published chart endpoint capacity of 3.02 t at the 25 m jib tip (loadChart[1].points[4]); found 3 t.",
            },
        ]);
    });

    test("does not apply the MCT 85 F5 exception to another jib", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(1, "tipLoadByJib", 0, "tipT", "value"),
            3,
        );
        setValue(
            catalogue,
            cranePath(1, "loadChart", 0, "points", 2, "capacityT", "value"),
            3.02,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[1].tipLoadByJib[0].tipT",
                message:
                    "must equal the published chart endpoint capacity of 3.02 t at the 20 m jib tip (loadChart[0].points[2]); found 3 t.",
            },
        ]);
    });

    test.each([
        {
            name: "source id",
            mutate: (catalogue: JsonObject) => {
                setValue(
                    catalogue,
                    cranePath(
                        1,
                        "loadChart",
                        1,
                        "points",
                        4,
                        "capacityT",
                        "provenance",
                        "sourceId",
                    ),
                    "datasheetOverview",
                );
            },
        },
        {
            name: "document",
            mutate: (catalogue: JsonObject) => {
                setValue(
                    catalogue,
                    cranePath(
                        1,
                        "sources",
                        "datasheetLoadCharts",
                        "document",
                    ),
                    "Incorrect MCT 85 F5 document",
                );
            },
        },
        {
            name: "page",
            mutate: (catalogue: JsonObject) => {
                setValue(
                    catalogue,
                    cranePath(1, "sources", "datasheetLoadCharts", "page"),
                    2,
                );
            },
        },
    ])(
        "rejects the documented exception with incorrect $name attribution",
        ({ mutate }) => {
            const catalogue = cloneCatalogue();
            mutate(catalogue);

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[1].tipLoadByJib[1].tipT",
                    message:
                        "must equal the published chart endpoint capacity of 3.02 t at the 25 m jib tip (loadChart[1].points[4]); found 3 t.",
                },
            ]);
        },
    );

    test.each([
        {
            name: "missing tip value",
            mutate: (catalogue: JsonObject) => {
                deleteValue(
                    catalogue,
                    cranePath(0, "tipLoadByJib", 2, "tipT", "value"),
                );
            },
            path: "cranes[0].tipLoadByJib[2].tipT.value",
            message: "is required.",
        },
        {
            name: "malformed chart endpoint capacity",
            mutate: (catalogue: JsonObject) => {
                setValue(
                    catalogue,
                    cranePath(
                        0,
                        "loadChart",
                        2,
                        "points",
                        7,
                        "capacityT",
                        "value",
                    ),
                    "2.5",
                );
            },
            path: "cranes[0].loadChart[2].points[7].capacityT.value",
            message: "must be a finite number.",
        },
    ])(
        "returns a structured error for a $name without a consistency cascade",
        ({ mutate, path, message }) => {
            const catalogue = cloneCatalogue();
            mutate(catalogue);

            const result = validateCatalogue(catalogue);
            expectInvalidWith(result, [{ path, message }]);
            const errors = expectInvalid(result);

            expect(
                errors.some((error) =>
                    error.message.includes(
                        "must equal the published chart endpoint capacity",
                    ),
                ),
            ).toBe(false);
        },
    );

    test("accepts a chart row that stops before its published jib tip", () => {
        const catalogue = cloneCatalogue();
        const points = arrayAt(
            catalogue,
            cranePath(0, "loadChart", 2, "points"),
        );
        points.pop();
        setValue(
            catalogue,
            cranePath(0, "loadChart", 2, "points", 6, "capacityT", "value"),
            2.4,
        );

        const validated = expectValid(validateCatalogue(catalogue));
        const crane = findCrane(validated, "potain-mct-88");
        const row = requireDefined(
            crane.loadChart.find((chartRow) => chartRow.jibM.value === 30),
            "MCT 88 30 m chart row",
        );

        expect(row.points.at(-1)?.radiusM.value).toBe(29);
        expect(row.points.at(-1)?.capacityT.value).toBe(2.4);
    });
});

describe("maximum jib consistency", () => {
    test("accepts the maximum jib length of every real catalogue entry", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const expectedMaxJibM: readonly (readonly [string, number])[] = [
            ["potain-mct-88", 52],
            ["potain-mct-85-f5", 52],
            ["jaso-j438pa-2r-td-213", 64.92240000000001],
            ["jaso-j438pa-2r-2r-213", 64.92240000000001],
        ];

        for (const [id, expected] of expectedMaxJibM) {
            const crane = findCrane(catalogue, id);
            const longest = crane.loadChart.reduce(
                (maximum, row) => Math.max(maximum, row.jibM.value),
                0,
            );

            expect(crane.maxJibLengthM.value).toBe(expected);
            expect(crane.maxJibLengthM.value).toBe(longest);
        }
    });

    test("rejects an inflated MCT 88 maximum jib length", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxJibLengthM", "value"), 53);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxJibLengthM",
                message:
                    "must equal the longest published load-chart jib length of 52 m; found 53 m.",
            },
        ]);
    });

    test("rejects the overall tip length as an MCT 88 maximum jib", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxJibLengthM", "value"), 53.1);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].maxJibLengthM",
                message:
                    "must equal the longest published load-chart jib length of 52 m; found 53.1 m.",
            },
        ]);
    });

    test("rejects a maximum jib below an existing chart row", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "maxJibLengthM", "value"), 51);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].loadChart[7].jibM",
                message:
                    "must not exceed the crane's maximum jib length.",
            },
            {
                path: "cranes[0].maxJibLengthM",
                message:
                    "must equal the longest published load-chart jib length of 52 m; found 51 m.",
            },
        ]);
    });

    test("retains the exact stored JASO converted maximum jib lengths", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));

        for (const id of [
            "jaso-j438pa-2r-td-213",
            "jaso-j438pa-2r-2r-213",
        ]) {
            const crane = findCrane(catalogue, id);
            const row = requireDefined(
                crane.loadChart[0],
                `${id} chart row 0`,
            );

            expect(crane.maxJibLengthM.value).toBe(64.92240000000001);
            expect(crane.maxJibLengthM.value).not.toBe(64.9224);
            expect(crane.maxJibLengthM.value).toBe(row.jibM.value);
        }
    });

    test.each([
        {
            name: "a missing maximum jib",
            mutate: (catalogue: JsonObject) => {
                deleteValue(catalogue, cranePath(0, "maxJibLengthM"));
            },
            path: "cranes[0].maxJibLengthM",
            message: "is required.",
        },
        {
            name: "a non-numeric maximum jib value",
            mutate: (catalogue: JsonObject) => {
                setValue(
                    catalogue,
                    cranePath(0, "maxJibLengthM", "value"),
                    "52",
                );
            },
            path: "cranes[0].maxJibLengthM.value",
            message: "must be a finite number.",
        },
    ])(
        "returns a structured error for $name without crashing",
        ({ mutate, path, message }) => {
            const catalogue = cloneCatalogue();
            mutate(catalogue);

            const result = validateCatalogue(catalogue);
            expectInvalidWith(result, [{ path, message }]);
            const errors = expectInvalid(result);

            expect(
                errors.some(
                    (error) =>
                        error.path === "cranes[0].maxJibLengthM" &&
                        error.message.includes(
                            "must equal the longest published load-chart jib length",
                        ),
                ),
            ).toBe(false);
        },
    );

    test("compares chart row jib lengths rather than last published radii", () => {
        const catalogue = cloneCatalogue();
        const points = arrayAt(
            catalogue,
            cranePath(0, "loadChart", 7, "points"),
        );
        points.pop();

        const validated = expectValid(validateCatalogue(catalogue));
        const crane = findCrane(validated, "potain-mct-88");
        const row = requireDefined(
            crane.loadChart.find((chartRow) => chartRow.jibM.value === 52),
            "MCT 88 52 m chart row",
        );

        expect(row.jibM.value).toBe(52);
        expect(row.points.at(-1)?.radiusM.value).toBe(50);
    });
});

describe("model-specific rules", () => {
    test("accepts the documented Potain erection component", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");

        expect(crane.craneType).toBe("trolley-jib");
        expect(crane.heaviestErectionComponent).toMatchObject({
            name: "Counter-jib",
            massT: {
                value: 4.38,
                provenance: {
                    kind: "source",
                    sourceId: "datasheetDimensions",
                },
            },
        });
    });

    test("rejects a missing Potain erection component", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "heaviestErectionComponent"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent",
                message: "is required.",
            },
        ]);
    });

    test("rejects a NotStated Potain erection component", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "heaviestErectionComponent"), {
            kind: "notStated",
            reason: "No single component published.",
        });

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent",
                message: "must not be notStated for a trolley-jib crane.",
            },
        ]);
    });

    test("accepts the documented JASO NotStated erection component", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "jaso-j438pa-2r-td-213");

        expect(crane.heaviestErectionComponent).toMatchObject({
            kind: "notStated",
        });

        const heaviest = crane.heaviestErectionComponent;

        if ("kind" in heaviest) {
            expect(heaviest.reason.trim().length).toBeGreaterThan(0);
        }
    });

    test("rejects the JASO exception on a non-JASO luffing crane", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "craneType"), "luffing-jib");
        setValue(catalogue, cranePath(0, "heaviestErectionComponent"), {
            kind: "notStated",
            reason: "No individual erection mass.",
        });

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent",
                message:
                    "notStated is permitted only for the JASO model jaso-j438pa-2r.",
            },
        ]);
    });

    test("rejects a missing JASO configuration while keeping four entries", () => {
        const catalogue = cloneCatalogue();
        appendValidCrane(catalogue, "spare");
        arrayAt(catalogue, ["cranes"]).splice(3, 1);

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes",
                message:
                    "The documented JASO model jaso-j438pa-2r must have exactly two configurations; found 1.",
            },
            {
                path: "cranes",
                message:
                    'The documented JASO model jaso-j438pa-2r must retain configuration "213 ft 2R".',
            },
        ]);
    });

    test("rejects a duplicate JASO configuration", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(3, "configuration"),
            "213 ft TD",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[3].configuration",
                message: 'duplicates configuration "213 ft TD" in this model group.',
            },
        ]);
    });

    test("rejects incorrect JASO model grouping", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(3, "modelId"), "jaso-j438pa-2r-alt");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes",
                message:
                    "The documented JASO model jaso-j438pa-2r must have exactly two configurations; found 1.",
            },
        ]);
    });

    test("rejects an incorrect JASO crane type", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(3, "craneType"), "trolley-jib");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[3].craneType",
                message:
                    'must be "luffing-jib" for the documented JASO model.',
            },
        ]);
    });

    test("rejects an incorrect required JASO configuration", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(3, "configuration"), "213 ft LR");

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes",
                message:
                    'The documented JASO model jaso-j438pa-2r must retain configuration "213 ft 2R".',
            },
        ]);
    });

    test("rejects inconsistent shared model identity", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(3, "modelName"),
            "JASO J438PA.2R (alternate)",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[3].modelName",
                message:
                    'must match the model name "JASO J438PA.2R" used by this model group.',
            },
        ]);
    });

    test("retains the documented Potain freestanding-height NotStated values", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));

        for (const id of ["potain-mct-88", "potain-mct-85-f5"]) {
            const crane = findCrane(catalogue, id);

            expect(crane.freestandingHeightM).toMatchObject({
                kind: "notStated",
            });
        }
    });

    test("retains the documented JASO height, dimension and component NotStated values", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));

        for (const id of [
            "jaso-j438pa-2r-td-213",
            "jaso-j438pa-2r-2r-213",
        ]) {
            const crane = findCrane(catalogue, id);

            expect(crane.heightUnderHookM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.mastWidthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.baseWidthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.counterJibLengthM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.dimensions.counterJibRadiusM).toMatchObject({
                kind: "notStated",
            });
            expect(crane.heaviestErectionComponent).toMatchObject({
                kind: "notStated",
            });
        }
    });

    test("retains stated Potain dimension and height values", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");

        expect(crane.dimensions.mastWidthM).toMatchObject({ value: 1.2 });
        expect(crane.dimensions.counterJibLengthM).toMatchObject({
            value: 11.9,
        });
        expect(crane.dimensions.baseWidthM).toMatchObject({ value: 3.8 });
        expect(crane.dimensions.counterJibRadiusM).toMatchObject({
            value: 13.7,
        });
        expect(crane.heightUnderHookM).toMatchObject({ value: 43.1 });
    });
});

describe("components and transport packages", () => {
    test("rejects a missing component name", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "heaviestErectionComponent", "name"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent.name",
                message: "is required.",
            },
        ]);
    });

    test("rejects an empty component name", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "heaviestErectionComponent", "name"),
            "",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent.name",
                message: "must be a non-empty string.",
            },
        ]);
    });

    test("rejects a missing component mass", () => {
        const catalogue = cloneCatalogue();
        deleteValue(
            catalogue,
            cranePath(0, "heaviestErectionComponent", "massT"),
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent.massT",
                message: "is required.",
            },
        ]);
    });

    test.each([0, -1])(
        "rejects a non-positive component mass: %s",
        (mass) => {
            const catalogue = cloneCatalogue();
            setValue(
                catalogue,
                cranePath(
                    0,
                    "heaviestErectionComponent",
                    "massT",
                    "value",
                ),
                mass,
            );

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[0].heaviestErectionComponent.massT.value",
                    message: "must be greater than zero.",
                },
            ]);
        },
    );

    test("rejects invalid component provenance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(
                0,
                "heaviestErectionComponent",
                "massT",
                "provenance",
                "sourceId",
            ),
            "notRegistered",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent.massT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test("rejects malformed optional component note", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "heaviestErectionComponent", "note"),
            42,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[0].heaviestErectionComponent.note",
                message: "must be a string when present.",
            },
        ]);
    });

    test("accepts a valid sourced component mass", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-85-f5");

        expect(crane.heaviestErectionComponent).toMatchObject({
            massT: {
                value: 4.38,
                provenance: {
                    kind: "source",
                    sourceId: "datasheetDimensions",
                },
            },
        });
    });

    test("accepts an optional transport package being absent", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "potain-mct-88");

        expect(Object.hasOwn(crane, "combinedTransportPackage")).toBe(false);
        expect(crane.combinedTransportPackage).toBeUndefined();
    });

    test("accepts a valid transport package", () => {
        const catalogue = expectValid(validateCatalogue(cloneCatalogue()));
        const crane = findCrane(catalogue, "jaso-j438pa-2r-2r-213");

        expect(crane.combinedTransportPackage).toMatchObject({
            name: "Counter-jib + mechanisms + reeving block + auxiliary jib",
            massT: {
                value: 20.5522702847,
                provenance: {
                    kind: "source",
                    sourceId: "packingList",
                },
            },
        });
    });

    test("rejects a malformed transport package", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(2, "combinedTransportPackage"),
            12,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[2].combinedTransportPackage",
                message: "must be a non-null object.",
            },
        ]);
    });

    test.each(["name", "massT"])(
        "rejects a transport package missing %s",
        (field) => {
            const catalogue = cloneCatalogue();
            deleteValue(
                catalogue,
                cranePath(2, "combinedTransportPackage", field),
            );

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: `cranes[2].combinedTransportPackage.${field}`,
                    message: "is required.",
                },
            ]);
        },
    );

    test.each([0, -2])(
        "rejects a non-positive transport package mass: %s",
        (mass) => {
            const catalogue = cloneCatalogue();
            setValue(
                catalogue,
                cranePath(
                    2,
                    "combinedTransportPackage",
                    "massT",
                    "value",
                ),
                mass,
            );

            expectInvalidWith(validateCatalogue(catalogue), [
                {
                    path: "cranes[2].combinedTransportPackage.massT.value",
                    message: "must be greater than zero.",
                },
            ]);
        },
    );

    test("rejects invalid transport package provenance", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(
                2,
                "combinedTransportPackage",
                "massT",
                "provenance",
                "sourceId",
            ),
            "missingPackingList",
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[2].combinedTransportPackage.massT.provenance.sourceId",
                message:
                    "must name an own source in this crane's source registry.",
            },
        ]);
    });

    test("does not let a transport package substitute for an erection component", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(2, "heaviestErectionComponent"));

        expectInvalidWith(validateCatalogue(catalogue), [
            {
                path: "cranes[2].heaviestErectionComponent",
                message: "is required.",
            },
        ]);
        expect(
            objectAt(catalogue, cranePath(2, "combinedTransportPackage")),
        ).toBeDefined();
    });
});

describe("robustness and immutability", () => {
    test("returns structured errors without throwing for malformed inputs", () => {
        const inputs: readonly unknown[] = [
            undefined,
            null,
            0,
            "catalogue",
            [],
            {},
            { schemaVersion: 1, cranes: null, defaultCraneId: "x" },
            { schemaVersion: 1, cranes: [null], defaultCraneId: "x" },
        ];

        for (const input of inputs) {
            const result = validateCatalogue(input);

            expect(result.ok).toBe(false);
            expect(Array.isArray(result.ok === false ? result.errors : [])).toBe(
                true,
            );
        }
    });

    test("reports multiple independent errors with nested paths", () => {
        const catalogue = cloneCatalogue();
        deleteValue(catalogue, cranePath(0, "name"));
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 1, "jibM", "value"),
            20,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "radiusM", "value"),
            0,
        );

        expectInvalidWith(validateCatalogue(catalogue), [
            { path: "cranes[0].name", message: "is required." },
            {
                path: "cranes[0].tipLoadByJib[1].jibM",
                message:
                    "must be strictly greater than the previous jib length.",
            },
            {
                path: "cranes[0].loadChart[0].points[0].radiusM.value",
                message: "must be greater than zero.",
            },
        ]);
    });

    test("leaves invalid input unchanged", () => {
        const catalogue = cloneCatalogue();
        setValue(catalogue, cranePath(0, "name"), "");
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "radiusM", "value"),
            -1,
        );
        const before = JSON.stringify(catalogue);

        expectInvalid(validateCatalogue(catalogue));

        expect(JSON.stringify(catalogue)).toBe(before);
    });

    test("leaves valid input unchanged and preserves array order", () => {
        const catalogue = cloneCatalogue();
        const craneIdsBefore = arrayAt(catalogue, ["cranes"]).map(
            (entry) => getAt(entry, ["id"]),
        );
        const tipJibsBefore = arrayAt(catalogue, cranePath(0, "tipLoadByJib")).map(
            (entry) => getAt(entry, ["jibM", "value"]),
        );
        const chartJibsBefore = arrayAt(catalogue, cranePath(0, "loadChart")).map(
            (entry) => getAt(entry, ["jibM", "value"]),
        );
        const before = JSON.stringify(catalogue);

        expectValid(validateCatalogue(catalogue));

        expect(JSON.stringify(catalogue)).toBe(before);
        expect(
            arrayAt(catalogue, ["cranes"]).map((entry) =>
                getAt(entry, ["id"]),
            ),
        ).toEqual(craneIdsBefore);
        expect(
            arrayAt(catalogue, cranePath(0, "tipLoadByJib")).map((entry) =>
                getAt(entry, ["jibM", "value"]),
            ),
        ).toEqual(tipJibsBefore);
        expect(
            arrayAt(catalogue, cranePath(0, "loadChart")).map((entry) =>
                getAt(entry, ["jibM", "value"]),
            ),
        ).toEqual(chartJibsBefore);
    });

    test("does not silently coerce invalid values", () => {
        const catalogue = cloneCatalogue();
        setValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "page"),
            "4",
        );

        const result = validateCatalogue(catalogue);

        expectInvalidWith(result, [
            {
                path: 'cranes[0].sources["datasheetOverview"].page',
                message: "must be a positive integer.",
            },
        ]);
        expect("catalogue" in result).toBe(false);
    });

    test("does not discard invalid entries or return a partial catalogue", () => {
        const catalogue = cloneCatalogue();
        appendValidCrane(catalogue, "invalid");
        deleteValue(catalogue, cranePath(4, "name"));

        const result = validateCatalogue(catalogue);

        expectInvalidWith(result, [
            { path: "cranes[4].name", message: "is required." },
        ]);
        expect("catalogue" in result).toBe(false);
    });

    test("returns no catalogue property for invalid root input", () => {
        const result = validateCatalogue(null);

        expectInvalidWith(result, [
            {
                path: "$",
                message: "must be a non-null object and not an array.",
            },
        ]);
        expect("catalogue" in result).toBe(false);
    });

    test("returned root and crane array are independent of the input", () => {
        const catalogue = cloneCatalogue();
        const validated = expectValid(validateCatalogue(catalogue));
        const originalDefault = validated.defaultCraneId;
        const originalFirstCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const originalFirstTip = requireDefined(
            originalFirstCrane.tipLoadByJib[0],
            "validated.cranes[0].tipLoadByJib[0]",
        );
        const originalFirstId = originalFirstCrane.id;
        const originalFirstTipValue = originalFirstTip.tipT.value;

        setValue(catalogue, ["defaultCraneId"], "mutated-default");
        setValue(catalogue, cranePath(0, "id"), "mutated-crane");
        setValue(
            catalogue,
            cranePath(0, "tipLoadByJib", 0, "tipT", "value"),
            99,
        );
        arrayAt(catalogue, ["cranes"]).push(null);

        const firstCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const firstTip = requireDefined(
            firstCrane.tipLoadByJib[0],
            "validated.cranes[0].tipLoadByJib[0]",
        );

        expect(validated.cranes).toHaveLength(4);
        expect(validated.defaultCraneId).toBe(originalDefault);
        expect(firstCrane.id).toBe(originalFirstId);
        expect(firstTip.tipT.value).toBe(originalFirstTipValue);
    });

    test("returned chart rows and points are independent of the input", () => {
        const catalogue = cloneCatalogue();
        const validated = expectValid(validateCatalogue(catalogue));
        const originalCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const originalRow = requireDefined(
            originalCrane.loadChart[0],
            "validated.cranes[0].loadChart[0]",
        );
        const originalPoint = requireDefined(
            originalRow.points[0],
            "validated.cranes[0].loadChart[0].points[0]",
        );
        const originalRowJib = originalRow.jibM.value;
        const originalPointRadius = originalPoint.radiusM.value;
        const originalPointCapacity = originalPoint.capacityT.value;

        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "jibM", "value"),
            21,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "radiusM", "value"),
            2.8,
        );
        setValue(
            catalogue,
            cranePath(0, "loadChart", 0, "points", 0, "capacityT", "value"),
            4.9,
        );
        arrayAt(catalogue, cranePath(0, "loadChart", 0, "points")).length = 0;

        const firstCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const firstRow = requireDefined(
            firstCrane.loadChart[0],
            "validated.cranes[0].loadChart[0]",
        );
        const firstPoint = requireDefined(
            firstRow.points[0],
            "validated.cranes[0].loadChart[0].points[0]",
        );

        expect(firstRow.jibM.value).toBe(originalRowJib);
        expect(firstPoint.radiusM.value).toBe(originalPointRadius);
        expect(firstPoint.capacityT.value).toBe(originalPointCapacity);
    });

    test("returned source metadata and provenance are independent of the input", () => {
        const catalogue = cloneCatalogue();
        const validated = expectValid(validateCatalogue(catalogue));
        const originalCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const originalSource = requireDefined(
            originalCrane.sources.datasheetOverview,
            "validated.cranes[0].sources.datasheetOverview",
        );
        const originalDocument = originalSource.document;
        const originalSourceId =
            originalCrane.maxCapacityT.provenance.sourceId;

        setValue(
            catalogue,
            cranePath(0, "sources", "datasheetOverview", "document"),
            "Mutated document",
        );
        setValue(
            catalogue,
            cranePath(0, "maxCapacityT", "provenance", "sourceId"),
            "mutatedSource",
        );

        const firstCrane = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        );
        const firstSource = requireDefined(
            firstCrane.sources.datasheetOverview,
            "validated.cranes[0].sources.datasheetOverview",
        );

        expect(firstSource.document).toBe(originalDocument);
        expect(firstCrane.maxCapacityT.provenance.sourceId).toBe(
            originalSourceId,
        );
    });

    test("mutating a valid fixture after validation does not change the result", () => {
        const catalogue = cloneCatalogue();
        const validated = expectValid(validateCatalogue(catalogue));
        const originalName = requireDefined(
            validated.cranes[0],
            "validated.cranes[0]",
        ).name;

        setValue(catalogue, cranePath(0, "name"), "Changed after validation");
        catalogue.schemaVersion = 99;

        expect(
            requireDefined(validated.cranes[0], "validated.cranes[0]").name,
        ).toBe(originalName);
        expect(validated.schemaVersion).toBe(1);
    });
});
