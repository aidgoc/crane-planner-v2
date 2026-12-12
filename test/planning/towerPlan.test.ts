import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { importSiteFromDxf } from "../../src/site/dxfImporter";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { evaluateTowerPlan } from "../../src/planning/towerPlan";
import type { CraneCatalogueEntry } from "../../src/tower/types";

const scene = importSiteFromDxf(readFileSync(path.resolve(import.meta.dirname, "../../data/sample-site/sample-site.dxf"), "utf-8"));
const catalogueResult = loadTowerCatalogue();
if (!catalogueResult.ok) throw new Error("Tower catalogue is invalid.");
const cranes = catalogueResult.catalogue.cranes;
const foundCrane = cranes.find((entry) => entry.id === "potain-mct-88");
const jaso = cranes.find((entry) => entry.craneType === "luffing-jib");
if (!foundCrane || !jaso) throw new Error("Required sample cranes are missing.");
const crane: CraneCatalogueEntry = foundCrane;

function plan(overrides: Partial<Parameters<typeof evaluateTowerPlan>[0]> = {}) {
    return evaluateTowerPlan({
        scene,
        crane,
        jibM: 30,
        positionM: { x: 45, y: 51 },
        loadT: 2.5,
        radiusM: 30,
        windKmh: null,
        powerLineClearanceM: 6,
        ...overrides,
    });
}

function check(result: ReturnType<typeof plan>, id: string) {
    const found = result.checks.find((item) => item.id === id);
    if (!found) throw new Error(`Missing plan check ${id}.`);
    return found;
}

describe("tower planning composition", () => {
    test("evaluates the pick and sample oversail, power line and height hand cases", () => {
        // HAND CHECK: (45,51) to school nb_north edge y=78 is 27 m; radius 30 m overlaps 3 m.
        // Residential nb_east's nearest polygon point is ~51.788 m away, leaving ~21.788 m.
        // Power line x=-9 is 54 m away, leaving 24 m after the 30 m slew radius.
        const result = plan();
        expect(result.pick.status).toBe("PASS");
        expect(check(result, "oversail:nb_north").status).toBe("FAIL");
        expect(check(result, "oversail:nb_north").actualM).toBeCloseTo(3);
        expect(check(result, "oversail:nb_east").status).toBe("PASS");
        expect(check(result, "oversail:nb_east").actualM).toBeCloseTo(21.788, 2);
        expect(check(result, "power-line:0").actualM).toBeCloseTo(24);
        expect(check(result, "power-line:0").status).toBe("PASS");
        expect(check(result, "power-line:0").message).toContain("INDICATIVE");
        expect(check(result, "height-clearance").message).toContain("TOWER A");
        expect(check(result, "height-clearance").message).toContain("75");
        expect(check(result, "height-clearance").message).toContain("43.1");
    });

    test("reports 4 t at 30 m as a pick failure", () => {
        // HAND CHECK: MCT 88, 30 m jib, 30 m radius: 2.50 t (datasheet p. 4). 4 / 2.50 = 160%.
        const { pick } = plan({ loadT: 4 });
        expect(pick.status).toBe("FAIL");
        expect(pick.adjustedCapacityT).toBeCloseTo(2.5);
        expect(pick.utilisationPct).toBeCloseTo(160);
    });

    test("uses null user clearance as not checked and applies the supplied value", () => {
        expect(check(plan({ powerLineClearanceM: null }), "power-line:0").status).toBe("NOT_CHECKED");
        expect(check(plan({ powerLineClearanceM: 25 }), "power-line:0").status).toBe("FAIL");
    });

    test("treats exact touch as reaching and a just-outside circle as clear", () => {
        // HAND CHECK: the north school edge lies y=78; mast y=48 makes the 30 m circle touch it.
        // Moving the mast 0.01 m south puts the edge 30.01 m away, outside the circle.
        expect(check(plan({ positionM: { x: 45, y: 48 } }), "oversail:nb_north").status).toBe("FAIL");
        expect(check(plan({ positionM: { x: 45, y: 47.99 } }), "oversail:nb_north").status).toBe("PASS");
    });

    test("marks luffing crane slew checks not checked and pick unsupported", () => {
        const result = plan({ crane: jaso as CraneCatalogueEntry });
        expect(result.pick.status).toBe("UNSUPPORTED");
        expect(check(result, "oversail:nb_north").status).toBe("NOT_CHECKED");
        expect(check(result, "power-line:0").status).toBe("NOT_CHECKED");
    });

    test("reviews a mast outside the plot and never passes an unpublished jib", () => {
        expect(check(plan({ positionM: { x: -20, y: -20 } }), "mast-in-plot").status).toBe("REVIEW");
        const invalidJib = plan({ jibM: 31 });
        expect(check(invalidJib, "oversail:nb_north").status).toBe("NOT_CHECKED");
        expect(check(invalidJib, "power-line:0").status).toBe("NOT_CHECKED");
    });

    test("rejects non-finite mast coordinates and invalid user clearance", () => {
        expect(() => plan({ positionM: { x: Number.NaN, y: 1 } })).toThrow(RangeError);
        expect(() => plan({ powerLineClearanceM: 0 })).toThrow(RangeError);
    });

    test("treats a rounded touch of the road or a no-go zone as reaching it", () => {
        // HAND CHECK: road edge y=-2, so a mast at y=28 touches it with a 30 m jib.
        expect(check(plan({ positionM: { x: 45, y: 28 + 1e-12 } }), "road").status).toBe("REVIEW");
        expect(check(plan({ positionM: { x: 45, y: 28.01 } }), "road").status).toBe("PASS");
        // Well centre (7,64), radius 4: touch at 34 m, so the mast is at x=41.
        expect(check(plan({ positionM: { x: 41 + 1e-12, y: 64 } }), "no-go:well").status).toBe("REVIEW");
        expect(check(plan({ positionM: { x: 41.01, y: 64 } }), "no-go:well").status).toBe("PASS");
    });
});
