import { describe, expect, test } from "vitest";
import * as THREE from "three";
import { statedValue } from "../src/planning/towerPlan";
import { loadTowerCatalogue } from "../src/tower/catalogue";
import { BASE_EXCLUSION, buildCraneGroup, type CraneLayerOptions } from "../src/viewport/craneLayer";

const BASE: CraneLayerOptions = {
    positionM: { x: 12, y: 8 },
    jibM: 30,
    slewDeg: 0,
    hookRadiusM: 20,
    minHookRadiusM: 2.7,
    counterJibRadiusM: 13.7,
    mastWidthM: 1.2,
    heightM: 43.1,
    slewStatus: "PASS",
};

function find(group: THREE.Object3D, kind: string): THREE.Mesh {
    let found: THREE.Object3D | undefined;
    group.traverse((child) => { if (child.userData.kind === kind) found = child; });
    if (!found) throw new Error(`Missing crane part ${kind}.`);
    return found as THREE.Mesh;
}

function bounds(group: THREE.Object3D, kind: string): THREE.Box3 {
    group.updateMatrixWorld(true);
    return new THREE.Box3().setFromObject(find(group, kind), true);
}

describe("schematic tower crane", () => {
    test("a 40 m jib is exactly 10 m longer than a 30 m jib", () => {
        const length = (jibM: number): number => {
            const box = bounds(buildCraneGroup({ ...BASE, jibM }), "jib");
            return box.max.x - box.min.x;
        };
        expect(length(30)).toBeCloseTo(30, 4);
        expect(length(40) - length(30)).toBeCloseTo(10, 4);
    });

    test("takes counter-jib, mast width and height from the options", () => {
        const crane = buildCraneGroup(BASE);
        const mast = bounds(crane, "mast");
        expect(mast.max.y - mast.min.y).toBeCloseTo(43.1, 4);
        expect(mast.max.x - mast.min.x).toBeCloseTo(1.2, 4);
        expect((mast.max.x + mast.min.x) / 2).toBeCloseTo(12, 4);
        expect((mast.max.z + mast.min.z) / 2).toBeCloseTo(-8, 4);
        expect(12 - bounds(crane, "counter-jib").min.x).toBeCloseTo(13.7, 4);
    });

    test("points the jib north at 90 degrees, with the trolley at the hook radius", () => {
        const crane = buildCraneGroup({ ...BASE, slewDeg: 90 });
        expect(bounds(crane, "jib").min.z).toBeCloseTo(-8 - 30, 4);
        const trolley = find(crane, "trolley").getWorldPosition(new THREE.Vector3());
        expect(trolley.x).toBeCloseTo(12, 6);
        expect(trolley.z).toBeCloseTo(-8 - 20, 6);
    });

    test.each(["potain-mct-88", "potain-mct-85-f5"])("draws %s rings at the catalogue radii", (id) => {
        const loaded = loadTowerCatalogue();
        if (!loaded.ok) throw new Error("Tower catalogue is invalid.");
        const entry = loaded.catalogue.cranes.find((crane) => crane.id === id);
        if (!entry) throw new Error(`Missing crane ${id}.`);
        const counterJibRadiusM = statedValue(entry.dimensions.counterJibRadiusM);
        for (const row of entry.loadChart) {
            const crane = buildCraneGroup({ ...BASE, jibM: row.jibM.value, minHookRadiusM: row.minRadiusM.value, counterJibRadiusM });
            const expected: [string, number | null][] = [
                ["ring-max-hook", row.jibM.value],
                ["ring-min-hook", row.minRadiusM.value],
                ["ring-counter-jib", counterJibRadiusM],
                ["ring-exclusion", BASE_EXCLUSION.radiusM],
            ];
            for (const [kind, radiusM] of expected) {
                const { innerRadius, outerRadius } = (find(crane, kind).geometry as THREE.RingGeometry).parameters;
                expect((innerRadius + outerRadius) / 2).toBeCloseTo(radiusM ?? Number.NaN, 6);
            }
        }
    });

    test("colours the maximum ring by the worst slew check", () => {
        const color = (slewStatus: CraneLayerOptions["slewStatus"]): number =>
            (find(buildCraneGroup({ ...BASE, slewStatus }), "ring-max-hook").material as THREE.MeshBasicMaterial).color.getHex();
        expect(new Set([color("PASS"), color("REVIEW"), color("FAIL")]).size).toBe(3);
    });

    test("draws only a footprint and rings when no height is stated", () => {
        const crane = buildCraneGroup({ ...BASE, heightM: null, counterJibRadiusM: null });
        expect(crane.userData.schematic).toBe(true);
        expect(crane.children.map((child) => child.userData.kind)).toEqual(["ring-max-hook", "ring-min-hook", "ring-exclusion", "mast-footprint"]);
    });
});
