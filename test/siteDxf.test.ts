import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";
import { type Box, distanceCylinderBox } from "../src/geometry/distance";
import {
    PLANNING_DISCLAIMER,
    createSceneStore,
    distance2DM,
    formatMetres,
    rendererToSitePoint,
    siteToRendererPoint,
} from "../src/scene";
import {
    computeExtrudedVolumeM3,
    computeFilletedRectAreaM2,
    importSiteFromDxf,
} from "../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);

function shiftDxfCoordinates(dxfText: string, offsetM: number): string {
    const lines = dxfText.split(/\r?\n/);
    const coordGroupCodes = new Set(["10", "20", "11", "21"]);
    for (let i = 0; i < lines.length - 1; i++) {
        const code = lines[i]?.trim();
        const rawVal = lines[i + 1]?.trim();
        if (!code || !rawVal || !coordGroupCodes.has(code)) continue;
        const parsed = Number.parseFloat(rawVal);
        if (!Number.isNaN(parsed)) {
            lines[i + 1] = (parsed + offsetM).toFixed(4);
        }
    }
    return lines.join("\n");
}

describe("S1–S3 — DXF import, 40.000 m edge, and Tower A volume", () => {
    test("S1: loads sample-site.dxf, closes 90 x 72 m loop with NE R10 arc and area within 0.5%", () => {
        // HAND CHECK:
        // Plot width W = 90.0 m, depth D = 72.0 m -> full rectangle = 6480.0 m^2.
        // NE corner fillet radius R = 10.0 m:
        //   Square corner = 100.0 m^2, quarter circle = 0.25 * pi * 100 = 78.539816 m^2
        //   Cutout = 21.460184 m^2 -> exact net area = 6458.539816 m^2.
        // 0.5% tolerance allows up to ~32.29 m^2 difference.
        const scene = importSiteFromDxf(sampleDxf, { name: "DGOC sample site" });

        expect(scene.disclaimer).toBe(PLANNING_DISCLAIMER);
        expect(scene.units).toBe("m");
        expect(scene.insunitsCode).toBe(6);
        expect(scene.boundary.widthM).toBeCloseTo(90.0, 4);
        expect(scene.boundary.depthM).toBeCloseTo(72.0, 4);
        expect(scene.boundary.neCornerArcRadiusM).toBeCloseTo(10.0, 4);

        const arcs = scene.boundary.elements.filter((el) => el.type === "arc");
        expect(arcs).toHaveLength(1);
        expect(arcs[0]?.radiusM).toBeCloseTo(10.0, 4);
        expect(arcs[0]?.center).toEqual({ x: 80, y: 62 });

        const exactArea = computeFilletedRectAreaM2(90, 72, 10);
        expect(exactArea).toBeCloseTo(6458.54, 2);

        const relativeDiff = Math.abs(scene.boundary.areaM2 - exactArea) / exactArea;
        expect(relativeDiff).toBeLessThan(0.005);
    });

    test("S1: rejects an open SITE_BOUNDARY loop with an explicit closure error", () => {
        const brokenDxf = sampleDxf.replace(
            /8\r?\nSITE_BOUNDARY\r?\n100\r?\nAcDbLine/,
            "8\r\nOPEN_BOUNDARY\r?\n100\r?\nAcDbLine",
        );
        expect(brokenDxf).not.toBe(sampleDxf);
        expect(() => importSiteFromDxf(brokenDxf)).toThrow(/Boundary loop does not close/i);
    });

    test("S1: +100 m DXF coordinate shift proves geometry is read from file, not hard-coded", () => {
        // HAND CHECK:
        // Shifting every group 10/20/11/21 coord by +100 m preserves 90 x 72 m and 6458.54 m^2 area,
        // while moving Tower A minX from 25 -> 125 m and minY from 20 -> 120 m.
        const shifted = shiftDxfCoordinates(sampleDxf, 100);
        const scene = importSiteFromDxf(shifted);

        expect(scene.boundary.widthM).toBeCloseTo(90, 4);
        expect(scene.boundary.depthM).toBeCloseTo(72, 4);
        expect(scene.boundary.areaM2).toBeCloseTo(6458.54, 0);

        const towerA = scene.buildings.tower_a;
        expect(towerA).toBeDefined();
        if (!towerA) return;
        expect(Math.min(...towerA.polygonM.map((p) => p.x))).toBeCloseTo(125, 3);
        expect(Math.min(...towerA.polygonM.map((p) => p.y))).toBeCloseTo(120, 3);
    });

    test("S2: Tower A 40 m south edge reads back as 40.000 m", () => {
        // HAND CHECK:
        // Tower A vertices in sample-site.dxf: (25, 20) -> (65, 20) -> (65, 42) -> (25, 42).
        // South edge length = 65 - 25 = 40.000 m.
        const scene = importSiteFromDxf(sampleDxf);
        const towerA = scene.buildings.tower_a;
        expect(towerA).toBeDefined();
        const p0 = towerA?.polygonM[0];
        const p1 = towerA?.polygonM[1];
        expect(p0).toBeDefined();
        expect(p1).toBeDefined();
        if (!p0 || !p1) return;

        const lengthM = distance2DM(p0, p1);
        expect(lengthM).toBeCloseTo(40.0, 4);
        expect(formatMetres(lengthM, 3)).toBe("40.000 m");
    });

    test("S3: Tower A produces volume 66,000 m^3 before the podium", () => {
        // HAND CHECK:
        // Tower A: 40 m x 22 m = 880 m^2, height 75.0 m -> volume = 880 * 75 = 66,000 m^3.
        // Podium:  60 m x 38 m = 2,280 m^2, height 9.0 m -> volume = 2,280 * 9 = 20,520 m^3.
        const scene = importSiteFromDxf(sampleDxf);
        const keys = Object.keys(scene.buildings);
        expect(keys.indexOf("tower_a")).toBeLessThan(keys.indexOf("podium"));

        const towerA = scene.buildings.tower_a;
        const podium = scene.buildings.podium;
        expect(towerA).toBeDefined();
        expect(podium).toBeDefined();
        if (!towerA || !podium) return;

        expect(computeExtrudedVolumeM3(towerA.polygonM, towerA.heightM)).toEqual({
            ok: true,
            value: 66000,
        });
        expect(computeExtrudedVolumeM3(podium.polygonM, podium.heightM)).toEqual({
            ok: true,
            value: 20520,
        });
    });

    test("unknown building height stays null (never invented 10 m) and rejects invalid overrides", () => {
        const dxfWithoutHeight = sampleDxf.replace("TOWER A  G+24  75.0 m", "TOWER A  G+24");
        const scene = importSiteFromDxf(dxfWithoutHeight);
        const towerA = scene.buildings.tower_a;
        expect(towerA).toBeDefined();
        if (!towerA) return;

        expect(towerA.heightM).toBeNull();
        expect(towerA.heightSource).toBe("unknown");
        expect(computeExtrudedVolumeM3(towerA.polygonM, towerA.heightM).ok).toBe(false);

        expect(() =>
            importSiteFromDxf(sampleDxf, { buildingHeightsM: { tower_a: Number.NaN } }),
        ).toThrow(RangeError);
        expect(() => importSiteFromDxf(sampleDxf, { buildingHeightsM: { tower_a: -2 } })).toThrow(RangeError);
    });

    test("E2E integration: DXF -> SceneStore -> B1 coordinates round-trip -> M5 distance box check", () => {
        // HAND CHECK:
        // Load sample-site.dxf into SceneStore and select Tower A ([25..65, 20..42, 0..75]).
        // A vertical boom cylinder of radius 0.5 m along x = 15 m, y = 31 m (z from 2.5 to 20 m):
        // West wall of Tower A is at x = 25 m -> center gap = 25 - 15 = 10 m -> surface gap = 10 - 0.5 = 9.5 m.
        const scene = importSiteFromDxf(sampleDxf, { name: "DGOC sample site" });
        const store = createSceneStore();

        const loadedTypes: string[] = [];
        store.subscribe((ev) => loadedTypes.push(ev.type));

        store.setScene(scene);
        store.selectObject("tower_a");

        expect(loadedTypes).toEqual(["scene-loaded", "selection-changed"]);
        expect(store.getScene()?.disclaimer).toBe(PLANNING_DISCLAIMER);

        const towerA = store.getScene()?.buildings.tower_a;
        expect(towerA).toBeDefined();
        if (!towerA || towerA.heightM === null) return;

        // Round-trip Tower A footprint corner through B1 Three.js transform
        const cornerSite = { x: towerA.polygonM[0]?.x ?? 0, y: towerA.polygonM[0]?.y ?? 0, z: towerA.heightM };
        const roundTripped = rendererToSitePoint(siteToRendererPoint(cornerSite, 1), 1);
        expect(roundTripped).toEqual(cornerSite);

        // Interop with M5 (src/geometry/distance.ts) using Tower A axis-aligned bounding box
        const xs = towerA.polygonM.map((p) => p.x);
        const ys = towerA.polygonM.map((p) => p.y);
        const towerABox: Box = {
            min: { x: Math.min(...xs), y: Math.min(...ys), z: 0 },
            max: { x: Math.max(...xs), y: Math.max(...ys), z: towerA.heightM },
        };

        const clearance = distanceCylinderBox(
            { a: { x: 15, y: 31, z: 2.5 }, b: { x: 15, y: 31, z: 20 }, radius: 0.5 },
            towerABox,
        );
        expect(clearance.collides).toBe(false);
        expect(clearance.distance).toBeCloseTo(9.5, 4);
    });
});
