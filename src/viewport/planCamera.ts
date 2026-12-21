import type { OrthographicCamera } from "three";
import type { SceneBoundingBoxM } from "../scene/sceneModel";
import { appToThree } from "../utils/coordinates";

/** Drawing-only framing margin around the site bounds in plan view. */
export const PLAN_FRAME_MARGIN = 1.15;

/** Smallest plan half-extent used for empty or degenerate site bounds, in metres. */
export const PLAN_MIN_HALF_EXTENT_M = 1;

/** Near plane for the plan camera, in metres. */
export const PLAN_NEAR_M = 0.1;

export interface PlanCameraFit {
    /** Vertical half-extent of the orthographic frustum, in metres. */
    readonly halfHeightM: number;
    /** Orbit target in Three.js coordinates, on the ground plane. */
    readonly target: { readonly x: number; readonly y: number; readonly z: number };
}

function finiteOr(value: number, fallback: number): number {
    return Number.isFinite(value) ? value : fallback;
}

/** Returns a usable viewport aspect ratio, falling back to 1 for empty or invalid sizes. */
export function normalizeViewportAspect(aspect: number): number {
    return Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
}

/**
 * Computes the orthographic half-height needed to fit both horizontal site extents.
 * The frustum is then widened by the viewport aspect ratio.
 */
export function computePlanHalfHeightM(bounds: SceneBoundingBoxM, aspect: number): number {
    const widthM = Math.max(0, finiteOr(bounds.max.x - bounds.min.x, 0));
    const depthM = Math.max(0, finiteOr(bounds.max.y - bounds.min.y, 0));
    const safeAspect = normalizeViewportAspect(aspect);
    // Two minimum half-extents keeps degenerate bounds at a positive, finite size.
    const extentM = Math.max(depthM, widthM / safeAspect, PLAN_MIN_HALF_EXTENT_M * 2);
    const halfHeightM = (extentM / 2) * PLAN_FRAME_MARGIN;
    return Number.isFinite(halfHeightM) && halfHeightM > 0 ? halfHeightM : PLAN_MIN_HALF_EXTENT_M;
}

/**
 * Configures an orthographic camera for a true vertical, north-up plan view.
 *
 * Three.js maps application coordinates as (x, z, -y), so Three +X is East,
 * Three -Z is North and Three +Y is up. The camera sits directly above the site
 * centre, looks along Three -Y, and uses (0, 0, -1) as its up vector. That makes
 * East project to screen-right and North to screen-up without mirroring.
 */
export function configurePlanCamera(
    camera: OrthographicCamera,
    bounds: SceneBoundingBoxM,
    aspect: number,
): PlanCameraFit {
    const safeAspect = normalizeViewportAspect(aspect);
    const halfHeightM = computePlanHalfHeightM(bounds, safeAspect);
    const widthM = Math.max(0, finiteOr(bounds.max.x - bounds.min.x, 0));
    const depthM = Math.max(0, finiteOr(bounds.max.y - bounds.min.y, 0));
    const maxElevationM = Math.max(0, finiteOr(bounds.max.z, 0));
    const centerApp = {
        x: finiteOr((bounds.min.x + bounds.max.x) / 2, 0),
        y: finiteOr((bounds.min.y + bounds.max.y) / 2, 0),
        z: 0,
    };
    const target = appToThree(centerApp);
    const spanM = Math.max(widthM, depthM, PLAN_MIN_HALF_EXTENT_M * 2);
    const cameraHeightM = maxElevationM + spanM * 2 + 10;
    const farM = cameraHeightM + maxElevationM + spanM * 2 + 10;

    camera.left = -halfHeightM * safeAspect;
    camera.right = halfHeightM * safeAspect;
    camera.top = halfHeightM;
    camera.bottom = -halfHeightM;
    camera.near = PLAN_NEAR_M;
    camera.far = farM;
    camera.position.set(target.x, cameraHeightM, target.z);
    camera.up.set(0, 0, -1);
    camera.zoom = 1;
    camera.lookAt(target.x, 0, target.z);
    camera.updateProjectionMatrix();

    return {
        halfHeightM,
        target: { x: target.x, y: 0, z: target.z },
    };
}
