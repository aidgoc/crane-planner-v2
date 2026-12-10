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
    extractHeightFromLabelM,
    importSiteFromDxf,
} from "../src/site";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);

function buildDxf(entitiesLines: string[], insunits?: number): string {
    const header =
        insunits === undefined
            ? ["0", "SECTION", "2", "HEADER", "0", "ENDSEC"]
            : ["0", "SECTION", "2", "HEADER", "9", "$INSUNITS", "70", String(insunits), "0", "ENDSEC"];
    return [
        ...header,
        "0",
        "SECTION",
        "2",
        "ENTITIES",
        ...entitiesLines,
        "0",
        "ENDSEC",
        "0",
        "EOF",
    ].join("\n");
}

function lineEntity(layer: string, x1: number, y1: number, x2: number, y2: number): string[] {
    return [
        "0",
        "LINE",
        "8",
        layer,
        "10",
        String(x1),
        "20",
        String(y1),
        "11",
        String(x2),
        "21",
        String(y2),
    ];
}

function arcEntity(
    layer: string,
    cx: number,
    cy: number,
    r: number,
    startDeg: number,
    endDeg: number,
): string[] {
    return [
        "0",
        "ARC",
        "8",
        layer,
        "10",
        String(cx),
        "20",
        String(cy),
        "40",
        String(r),
        "50",
        String(startDeg),
        "51",
        String(endDeg),
    ];
}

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
            /(\r?\n\s*8\r?\n)SITE_BOUNDARY(\r?\n\s*100\r?\nAcDbLine)/,
            "$1OPEN_BOUNDARY$2",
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

    test("Review #1: rejects missing $INSUNITS unless unitOverride is explicitly provided; warns on unitless (0)", () => {
        const rectBoundary = [
            ...lineEntity("SITE_BOUNDARY", 0, 0, 90000, 0),
            ...lineEntity("SITE_BOUNDARY", 90000, 0, 90000, 72000),
            ...lineEntity("SITE_BOUNDARY", 90000, 72000, 0, 72000),
            ...lineEntity("SITE_BOUNDARY", 0, 72000, 0, 0),
        ];

        const dxfMissingUnits = buildDxf(rectBoundary, undefined);
        expect(() => importSiteFromDxf(dxfMissingUnits)).toThrow(/Missing DXF \$INSUNITS/i);

        // Same mm drawing with explicit unitOverride: "mm" converts cleanly to 90 x 72 m
        const sceneFromMm = importSiteFromDxf(dxfMissingUnits, { unitOverride: "mm" });
        expect(sceneFromMm.insunitsCode).toBeNull();
        expect(sceneFromMm.boundary.widthM).toBeCloseTo(90, 4);
        expect(sceneFromMm.boundary.depthM).toBeCloseTo(72, 4);
        expect(sceneFromMm.warnings.some((w) => w.includes("unitOverride"))).toBe(true);

        // Explicitly unitless ($INSUNITS = 0) works in metres with an explicit assumption warning
        const unitlessDxf = buildDxf(
            [
                ...lineEntity("SITE_BOUNDARY", 0, 0, 90, 0),
                ...lineEntity("SITE_BOUNDARY", 90, 0, 90, 72),
                ...lineEntity("SITE_BOUNDARY", 90, 72, 0, 72),
                ...lineEntity("SITE_BOUNDARY", 0, 72, 0, 0),
            ],
            0,
        );
        const unitlessScene = importSiteFromDxf(unitlessDxf);
        expect(unitlessScene.boundary.widthM).toBeCloseTo(90, 4);
        expect(unitlessScene.warnings.some((w) => w.includes("unitless"))).toBe(true);
    });

    test("Review #3: selects NE corner arc geometrically even when SW corner arc appears first", () => {
        // HAND CHECK:
        // Boundary 0..90 x 0..72 with SW arc (center (5,5), R=5) listed first,
        // and NE arc (center (80,62), R=10) listed second.
        // neCornerArcRadiusM must be 10 (NE), not 5 (SW).
        const multiArcDxf = buildDxf(
            [
                ...arcEntity("SITE_BOUNDARY", 5, 5, 5, 180, 270),
                ...lineEntity("SITE_BOUNDARY", 5, 0, 90, 0),
                ...lineEntity("SITE_BOUNDARY", 90, 0, 90, 62),
                ...arcEntity("SITE_BOUNDARY", 80, 62, 10, 0, 90),
                ...lineEntity("SITE_BOUNDARY", 80, 72, 0, 72),
                ...lineEntity("SITE_BOUNDARY", 0, 72, 0, 5),
            ],
            6,
        );
        const scene = importSiteFromDxf(multiArcDxf);
        expect(scene.boundary.neCornerArcRadiusM).toBeCloseTo(10, 4);

        // When only an SW arc exists (no NE arc), neCornerArcRadiusM must be null
        const swOnlyDxf = buildDxf(
            [
                ...arcEntity("SITE_BOUNDARY", 5, 5, 5, 180, 270),
                ...lineEntity("SITE_BOUNDARY", 5, 0, 90, 0),
                ...lineEntity("SITE_BOUNDARY", 90, 0, 90, 72),
                ...lineEntity("SITE_BOUNDARY", 90, 72, 0, 72),
                ...lineEntity("SITE_BOUNDARY", 0, 72, 0, 5),
            ],
            6,
        );
        const swOnlyScene = importSiteFromDxf(swOnlyDxf);
        expect(swOnlyScene.boundary.neCornerArcRadiusM).toBeNull();
    });

    test("Review #4: supports LWPOLYLINE SITE_BOUNDARY (including bulge arc) and rejects unsupported boundary entities clearly", () => {
        // HAND CHECK:
        // Closed LWPOLYLINE 90 x 72 m with NE corner R=10 fillet encoded via bulge = tan(22.5 deg) = sqrt(2)-1
        // from (90, 62) -> (80, 72). Exact net area = 6458.5398 m^2.
        const bulge90Ccw = Math.SQRT2 - 1;
        const lwpolyDxf = buildDxf(
            [
                "0", "LWPOLYLINE", "8", "SITE_BOUNDARY", "90", "5", "70", "1",
                "10", "0",  "20", "0",
                "10", "90", "20", "0",
                "10", "90", "20", "62", "42", String(bulge90Ccw),
                "10", "80", "20", "72",
                "10", "0",  "20", "72",
            ],
            6,
        );
        const scene = importSiteFromDxf(lwpolyDxf);
        expect(scene.boundary.widthM).toBeCloseTo(90, 4);
        expect(scene.boundary.depthM).toBeCloseTo(72, 4);
        expect(scene.boundary.neCornerArcRadiusM).toBeCloseTo(10, 4);
        expect(scene.boundary.areaM2).toBeCloseTo(6458.54, 0);

        const unsupportedBoundaryDxf = buildDxf(
            [
                "0", "CIRCLE", "8", "SITE_BOUNDARY", "10", "45", "20", "36", "40", "20",
            ],
            6,
        );
        expect(() => importSiteFromDxf(unsupportedBoundaryDxf)).toThrow(
            /Unsupported entity type "CIRCLE" on layer SITE_BOUNDARY/i,
        );
    });

    test("Review #5: retains multiple POWER_LINE hazards instead of silently discarding extra lines", () => {
        const multiPowerDxf = buildDxf(
            [
                ...lineEntity("SITE_BOUNDARY", 0, 0, 90, 0),
                ...lineEntity("SITE_BOUNDARY", 90, 0, 90, 72),
                ...lineEntity("SITE_BOUNDARY", 90, 72, 0, 72),
                ...lineEntity("SITE_BOUNDARY", 0, 72, 0, 0),
                ...lineEntity("POWER_LINE", -9, -20, -9, 100),
                ...lineEntity("POWER_LINE", 105, -20, 105, 100),
                "0", "TEXT", "8", "ANNOTATION", "10", "-10", "20", "95", "1", "22 kV OVERHEAD LINE",
                "0", "TEXT", "8", "ANNOTATION", "10", "106", "20", "95", "1", "66 kV OVERHEAD LINE",
            ],
            6,
        );
        const scene = importSiteFromDxf(multiPowerDxf);
        expect(scene.powerLines).toHaveLength(2);
        expect(scene.powerLines[0]?.xM).toBe(-9);
        expect(scene.powerLines[0]?.voltageKv).toBe(22);
        expect(scene.powerLines[1]?.xM).toBe(105);
        expect(scene.powerLines[1]?.voltageKv).toBe(66);
    });

    test("Review (Abhishek): preserves buildings with duplicate normalized IDs with an explicit warning", () => {
        const dupBuildingDxf = buildDxf(
            [
                ...lineEntity("SITE_BOUNDARY", 0, 0, 90, 0),
                ...lineEntity("SITE_BOUNDARY", 90, 0, 90, 72),
                ...lineEntity("SITE_BOUNDARY", 90, 72, 0, 72),
                ...lineEntity("SITE_BOUNDARY", 0, 72, 0, 0),
                "0", "LWPOLYLINE", "8", "BUILDING_PROPOSED", "90", "4", "70", "1",
                "10", "10", "20", "10", "10", "20", "20", "10", "10", "20", "20", "20", "10", "10", "20", "20",
                "0", "TEXT", "8", "ANNOTATION", "10", "15", "20", "15", "1", "STORAGE BLOCK",
                "0", "LWPOLYLINE", "8", "BUILDING_PROPOSED", "90", "4", "70", "1",
                "10", "30", "20", "10", "10", "40", "20", "10", "10", "40", "20", "20", "10", "30", "20", "20",
                "0", "TEXT", "8", "ANNOTATION", "10", "35", "20", "15", "1", "STORAGE BLOCK",
            ],
            6,
        );
        const scene = importSiteFromDxf(dupBuildingDxf);
        expect(Object.keys(scene.buildings)).toEqual(["storage_block", "storage_block_2"]);
        expect(scene.warnings.some((w) => w.includes('Duplicate building id "storage_block"'))).toBe(true);
    });

    test("Review (Abhishek): rejects plan dimensions in labels as building height and parses real heights", () => {
        expect(extractHeightFromLabelM("TOWER A  G+24  75.0 m")).toBe(75);
        expect(extractHeightFromLabelM("NEIGHBOUR - SCHOOL  12.0 m  (NO OVERSAIL)")).toBe(12);
        expect(extractHeightFromLabelM("BLOCK C (H = 24 m)")).toBe(24);
        expect(extractHeightFromLabelM("BLOCK D  height: 18.5 m")).toBe(18.5);

        expect(extractHeightFromLabelM("SHED 22 m x 10 m")).toBeNull();
        expect(extractHeightFromLabelM("WAREHOUSE 22m x 15m")).toBeNull();
        expect(extractHeightFromLabelM("BAY 15 m WIDE")).toBeNull();
        expect(extractHeightFromLabelM("TANK 12 m SPAN")).toBeNull();
    });
});
