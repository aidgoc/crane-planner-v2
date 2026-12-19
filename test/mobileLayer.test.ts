import { readFileSync } from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { describe, expect, test } from "vitest";
import { evaluateBoomClearance } from "../src/mobile/minDistance";
import { importSiteFromDxf } from "../src/site/dxfImporter";
import { buildMobileBoomGroup } from "../src/viewport/mobileLayer";

const sampleDxf = readFileSync(
    path.resolve(import.meta.dirname, "../data/sample-site/sample-site.dxf"),
    "utf-8",
);
const sampleScene = importSiteFromDxf(sampleDxf);

describe("M6 viewport mobile boom and clearance highlight layer", () => {
    test("highlights violated obstacles in red and colours boom alert red", () => {
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 30, y: 58.8 },
                boomLengthM: 20,
                boomRadiusM: 0.5,
                elevationDeg: (Math.acos(0.6) * 180) / Math.PI,
                slewDeg: -90,
            },
            buildingClearanceM: 2.5,
        });

        const group = buildMobileBoomGroup(result);
        expect(group.userData.underClearance).toBe(true);

        const boom = group.children.find((child) => child.userData.kind === "mobile-boom") as
            | THREE.Mesh
            | undefined;
        expect(boom).toBeInstanceOf(THREE.Mesh);
        expect((boom?.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xff2d44);

        const highlights = group.children.filter(
            (child) => child.userData.kind === "clearance-highlight",
        );
        expect(highlights.map((item) => item.userData.id)).toEqual(["podium"]);
    });

    test("renders clear boom amber without red obstacle highlights when all limits pass", () => {
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 35, y: 58 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 85,
                slewDeg: 90,
            },
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });

        expect(result.overallStatus).toBe("PASS");
        const group = buildMobileBoomGroup(result);
        expect(group.userData.underClearance).toBe(false);

        const boom = group.children.find((child) => child.userData.kind === "mobile-boom") as
            | THREE.Mesh
            | undefined;
        expect((boom?.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xffbf47);
        expect(group.children.some((child) => child.userData.kind === "clearance-highlight")).toBe(
            false,
        );
    });

    test("renders swing-sweep sector arc when sweepSector is supplied", () => {
        const result = evaluateBoomClearance({
            scene: sampleScene,
            boom: {
                positionM: { x: 10, y: 10 },
                boomLengthM: 12,
                boomRadiusM: 0.5,
                elevationDeg: 0,
                slewDeg: 31.3,
            },
            buildingClearanceM: 2.0,
            powerLineClearanceM: 6.0,
        });

        const group = buildMobileBoomGroup(result, { startSlewDeg: 0, spanDeg: 90 });
        const sector = group.children.find((child) => child.userData.kind === "mobile-sweep-sector");
        expect(sector).toBeInstanceOf(THREE.LineSegments);
    });
});
