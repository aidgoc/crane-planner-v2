import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { SceneBoundingBoxM } from "../../scene/sceneModel";
import { appToThree, type Vec3 } from "../../utils/coordinates";
import {
    PLAN_FRAME_MARGIN,
    PLAN_MIN_HALF_EXTENT_M,
    computePlanHalfHeightM,
    configurePlanCamera,
    normalizeViewportAspect,
} from "../planCamera";

function bounds(
    minX: number,
    minY: number,
    minZ: number,
    maxX: number,
    maxY: number,
    maxZ: number,
): SceneBoundingBoxM {
    return { min: { x: minX, y: minY, z: minZ }, max: { x: maxX, y: maxY, z: maxZ } };
}

function makeCamera(): THREE.OrthographicCamera {
    return new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10000);
}

function projectAppPoint(camera: THREE.OrthographicCamera, point: Vec3): THREE.Vector3 {
    camera.updateMatrixWorld();
    const three = appToThree(point);
    return new THREE.Vector3(three.x, three.y, three.z).project(camera);
}

describe("planCamera", () => {
    describe("true vertical north-up orientation", () => {
        it("places the camera above the site centre and looks straight down", () => {
            const camera = makeCamera();
            const fit = configurePlanCamera(camera, bounds(90, 190, 0, 110, 210, 30), 4 / 3);
            camera.updateMatrixWorld();

            expect(camera.position.x).toBeCloseTo(100, 10);
            expect(camera.position.z).toBeCloseTo(-200, 10);
            expect(camera.position.y).toBeGreaterThan(30);
            expect(camera.up.x).toBe(0);
            expect(camera.up.y).toBe(0);
            expect(camera.up.z).toBe(-1);

            const direction = camera.getWorldDirection(new THREE.Vector3());
            expect(direction.x).toBeCloseTo(0, 10);
            expect(direction.y).toBeCloseTo(-1, 10);
            expect(direction.z).toBeCloseTo(0, 10);

            expect(fit.target.x).toBeCloseTo(100, 10);
            expect(fit.target.y).toBe(0);
            expect(fit.target.z).toBeCloseTo(-200, 10);
        });

        it("projects East to screen-right and North to screen-up without mirroring", () => {
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(90, 190, 0, 110, 210, 30), 4 / 3);

            const centre = projectAppPoint(camera, { x: 100, y: 200, z: 0 });
            const east = projectAppPoint(camera, { x: 110, y: 200, z: 0 });
            const west = projectAppPoint(camera, { x: 90, y: 200, z: 0 });
            const north = projectAppPoint(camera, { x: 100, y: 210, z: 0 });
            const south = projectAppPoint(camera, { x: 100, y: 190, z: 0 });

            expect(centre.x).toBeCloseTo(0, 8);
            expect(centre.y).toBeCloseTo(0, 8);

            expect(east.x).toBeGreaterThan(centre.x);
            expect(west.x).toBeLessThan(centre.x);
            expect(east.y).toBeCloseTo(centre.y, 8);
            expect(west.y).toBeCloseTo(centre.y, 8);

            expect(north.y).toBeGreaterThan(centre.y);
            expect(south.y).toBeLessThan(centre.y);
            expect(north.x).toBeCloseTo(centre.x, 8);
            expect(south.x).toBeCloseTo(centre.x, 8);
        });

        it("ignores elevation so the plan view is a true vertical projection", () => {
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(90, 190, 0, 110, 210, 60), 16 / 9);

            const ground = projectAppPoint(camera, { x: 110, y: 210, z: 0 });
            const elevated = projectAppPoint(camera, { x: 110, y: 210, z: 55 });

            expect(elevated.x).toBeCloseTo(ground.x, 10);
            expect(elevated.y).toBeCloseTo(ground.y, 10);
        });

        it("keeps equal horizontal world distances equal in pixels", () => {
            const widthPx = 800;
            const heightPx = 600;
            const aspect = widthPx / heightPx;
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(90, 190, 0, 110, 210, 30), aspect);

            const centre = projectAppPoint(camera, { x: 100, y: 200, z: 0 });
            const east = projectAppPoint(camera, { x: 110, y: 200, z: 0 });
            const north = projectAppPoint(camera, { x: 100, y: 210, z: 0 });

            const eastPixels = Math.hypot(
                ((east.x - centre.x) * widthPx) / 2,
                ((east.y - centre.y) * heightPx) / 2,
            );
            const northPixels = Math.hypot(
                ((north.x - centre.x) * widthPx) / 2,
                ((north.y - centre.y) * heightPx) / 2,
            );

            expect(eastPixels).toBeGreaterThan(0);
            expect(eastPixels).toBeCloseTo(northPixels, 8);
        });
    });

    describe("orthographic fitting", () => {
        it("fits wide bounds using the horizontal extent", () => {
            const height = computePlanHalfHeightM(bounds(0, 0, 0, 100, 10, 0), 2);
            expect(height).toBeCloseTo(((100 / 2) / 2) * PLAN_FRAME_MARGIN, 10);
        });

        it("fits tall bounds using the vertical extent", () => {
            const height = computePlanHalfHeightM(bounds(0, 0, 0, 10, 100, 0), 2);
            expect(height).toBeCloseTo((100 / 2) * PLAN_FRAME_MARGIN, 10);
        });

        it("frames non-origin-centred bounds and keeps all corners inside the frustum", () => {
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(1000, -500, 0, 1100, -400, 12), 4 / 3);

            expect(camera.position.x).toBeCloseTo(1050, 10);
            expect(camera.position.z).toBeCloseTo(450, 10);

            for (const point of [
                { x: 1000, y: -500, z: 0 },
                { x: 1100, y: -500, z: 0 },
                { x: 1000, y: -400, z: 0 },
                { x: 1100, y: -400, z: 0 },
            ]) {
                const ndc = projectAppPoint(camera, point);
                expect(ndc.x).toBeGreaterThan(-1);
                expect(ndc.x).toBeLessThan(1);
                expect(ndc.y).toBeGreaterThan(-1);
                expect(ndc.y).toBeLessThan(1);
            }
        });

        it("produces a finite, positive frustum for degenerate bounds", () => {
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(0, 0, 0, 0, 0, 0), 1);

            expect(Number.isFinite(camera.left)).toBe(true);
            expect(Number.isFinite(camera.right)).toBe(true);
            expect(Number.isFinite(camera.top)).toBe(true);
            expect(Number.isFinite(camera.bottom)).toBe(true);
            expect(Number.isFinite(camera.near)).toBe(true);
            expect(Number.isFinite(camera.far)).toBe(true);
            expect(camera.right - camera.left).toBeGreaterThan(0);
            expect(camera.top - camera.bottom).toBeGreaterThan(0);
            expect(camera.far).toBeGreaterThan(camera.near);
        });

        it("falls back to a safe aspect for empty or invalid viewport sizes", () => {
            const expected = computePlanHalfHeightM(bounds(0, 0, 0, 40, 20, 0), 1);

            expect(normalizeViewportAspect(0)).toBe(1);
            expect(normalizeViewportAspect(Number.NaN)).toBe(1);
            expect(normalizeViewportAspect(Number.POSITIVE_INFINITY)).toBe(1);
            expect(computePlanHalfHeightM(bounds(0, 0, 0, 40, 20, 0), 0)).toBeCloseTo(expected, 10);
        });

        it("keeps elevated geometry in front of the camera and inside the depth range", () => {
            const camera = makeCamera();
            configurePlanCamera(camera, bounds(0, 0, 0, 40, 40, 120), 1);

            expect(camera.position.y).toBeGreaterThan(120);
            expect(camera.near).toBeGreaterThan(0);
            expect(camera.far).toBeGreaterThan(camera.position.y);
        });

        it("uses the minimum half-extent for empty bounds", () => {
            expect(computePlanHalfHeightM(bounds(0, 0, 0, 0, 0, 0), 1)).toBeCloseTo(
                PLAN_MIN_HALF_EXTENT_M * PLAN_FRAME_MARGIN,
                10,
            );
        });
    });
});
