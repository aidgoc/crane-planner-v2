import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { distance2DM } from "../../scene/units";
import {
    addMeasurementPoint,
    applyPlanMarkerScale,
    beginMeasurementState,
    buildMeasurementOverlay,
    cloneMeasurementState,
    computePlanMarkerScale,
    formatMeasurementDistance,
    IDLE_MEASUREMENT_STATE,
    MeasurementController,
    MEASUREMENT_COLOR,
    MEASUREMENT_DRAG_THRESHOLD_PX,
    MEASUREMENT_MARKER_GEOMETRY_DIAMETER_M,
    MEASUREMENT_MARKER_RADIUS_M,
    MEASUREMENT_MARKER_TARGET_DIAMETER_CSS_PX,
    MEASUREMENT_VISUAL_OFFSET_M,
    pointerToGroundPlaneApp,
    toMeasurementPoint,
    type CanvasRectLike,
    type MeasurementState,
} from "../measurement";
import { configurePlanCamera } from "../planCamera";

const BOUNDS = {
    min: { x: 0, y: 0, z: 0 },
    max: { x: 20, y: 10, z: 0 },
};
const RECT: CanvasRectLike = { left: 100, top: 50, width: 800, height: 400 };
// Non-origin site centre (120, 210) and non-zero canvas offset (left 120, top 80).
const OFFSET_RECT: CanvasRectLike = { left: 120, top: 80, width: 800, height: 400 };
const OFFSET_BOUNDS = {
    min: { x: 100, y: 200, z: 0 },
    max: { x: 140, y: 220, z: 0 },
};

function createPlanCamera(aspect = 2, zoom = 1): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    configurePlanCamera(camera, BOUNDS, aspect);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    return camera;
}

function createOffsetPlanCamera(): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    configurePlanCamera(camera, OFFSET_BOUNDS, OFFSET_RECT.width / OFFSET_RECT.height);
    camera.updateProjectionMatrix();
    return camera;
}

function createWorldCamera(halfHeightM = 50): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(
        -halfHeightM * 2,
        halfHeightM * 2,
        halfHeightM,
        -halfHeightM,
        0.1,
        1000,
    );
    camera.position.set(10, 100, -5);
    camera.up.set(0, 0, -1);
    camera.lookAt(10, 0, -5);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    return camera;
}

function projectAt(
    camera: THREE.Camera,
    clientX: number,
    clientY: number,
    rect: CanvasRectLike = RECT,
): { x: number; y: number } {
    const point = pointerToGroundPlaneApp(camera, rect, clientX, clientY);
    if (!point) throw new Error("Expected a ground-plane point");
    return point;
}

function pointerEvent(
    type: string,
    clientX: number,
    clientY: number,
    pointerId = 1,
    button = 0,
    pointerType = "mouse",
    buttons = 0,
): MouseEvent {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        button,
        buttons,
    });
    Object.defineProperty(event, "pointerId", { value: pointerId });
    Object.defineProperty(event, "pointerType", { value: pointerType });
    return event;
}

function keydown(
    key: string,
    options: KeyboardEventInit & { target?: EventTarget } = {},
): KeyboardEvent {
    const { target, ...init } = options;
    const event = new KeyboardEvent("keydown", {
        key,
        bubbles: true,
        cancelable: true,
        ...init,
    });
    (target ?? document).dispatchEvent(event);
    return event;
}

function click(
    canvas: HTMLCanvasElement,
    clientX: number,
    clientY: number,
    pointerId = 1,
    button = 0,
): void {
    canvas.dispatchEvent(pointerEvent("pointerdown", clientX, clientY, pointerId, button));
    canvas.dispatchEvent(pointerEvent("pointerup", clientX, clientY, pointerId, button));
}

function markerDiameterM(marker: THREE.Mesh): number {
    const geometry = marker.geometry as THREE.SphereGeometry;
    return geometry.parameters.radius * 2 * marker.scale.x;
}

interface ControllerHarness {
    readonly canvas: HTMLCanvasElement;
    readonly controller: MeasurementController;
    readonly objects: THREE.Object3D[];
    readonly removed: THREE.Object3D[];
    readonly changes: MeasurementState[];
    setMode: (mode: "3d" | "plan") => void;
    setCamera: (camera: THREE.Camera) => void;
}

const liveControllers: MeasurementController[] = [];

afterEach(() => {
    while (liveControllers.length > 0) {
        liveControllers.pop()?.destroy();
    }
});

function createHarness(mode: "3d" | "plan" = "plan"): ControllerHarness {
    const canvas = document.createElement("canvas");
    vi.spyOn(canvas, "getBoundingClientRect").mockReturnValue({
        x: RECT.left,
        y: RECT.top,
        left: RECT.left,
        top: RECT.top,
        width: RECT.width,
        height: RECT.height,
        right: RECT.left + RECT.width,
        bottom: RECT.top + RECT.height,
        toJSON: () => ({}),
    } as DOMRect);

    let currentMode: "3d" | "plan" = mode;
    let camera: THREE.Camera = createPlanCamera();
    const objects: THREE.Object3D[] = [];
    const removed: THREE.Object3D[] = [];
    const changes: MeasurementState[] = [];
    const controller = new MeasurementController({
        canvas,
        getCamera: () => camera,
        getViewMode: () => currentMode,
        addObject: (object) => { objects.push(object); },
        removeObject: (object) => {
            const index = objects.indexOf(object);
            if (index >= 0) objects.splice(index, 1);
            removed.push(object);
        },
        onChange: (state) => { changes.push(state); },
    });
    liveControllers.push(controller);

    return {
        canvas,
        controller,
        objects,
        removed,
        changes,
        setMode: (next) => { currentMode = next; },
        setCamera: (next) => { camera = next; },
    };
}

describe("measurement state", () => {
    it("ignores points until a measurement is started", () => {
        expect(addMeasurementPoint(IDLE_MEASUREMENT_STATE, { x: 1, y: 2 })).toBe(
            IDLE_MEASUREMENT_STATE,
        );
    });

    it("records the first point, then completes the 2D distance with the second", () => {
        const first = addMeasurementPoint(beginMeasurementState(), { x: 1, y: 2 });
        expect(first).toEqual({ status: "awaiting-second", first: { x: 1, y: 2 } });

        const second = addMeasurementPoint(first, { x: 4, y: 6 });
        expect(second.status).toBe("completed");
        if (second.status !== "completed") throw new Error("Expected completion");
        expect(second.first).toEqual({ x: 1, y: 2 });
        expect(second.second).toEqual({ x: 4, y: 6 });
        expect(second.distanceM).toBeCloseTo(distance2DM({ x: 1, y: 2 }, { x: 4, y: 6 }));
        expect(second.distanceM).toBeCloseTo(5);
        expect(formatMeasurementDistance(second.distanceM)).toBe("5.000 m");
    });

    it("matches the six hand-worked horizontal distance cases", () => {
        const cases = [
            { a: { x: 25, y: 20 }, b: { x: 65, y: 20 }, expected: 40, display: "40.000 m" },
            { a: { x: 0, y: 0 }, b: { x: 30, y: 40 }, expected: 50, display: "50.000 m" },
            { a: { x: 10, y: 10 }, b: { x: 10, y: 10 }, expected: 0, display: "0.000 m" },
            { a: { x: 30, y: 40 }, b: { x: 0, y: 0 }, expected: 50, display: "50.000 m" },
            { a: { x: -10, y: -20 }, b: { x: -7, y: -16 }, expected: 5, display: "5.000 m" },
            {
                a: { x: 1_000_000_000, y: -1_000_000_000 },
                b: { x: 1_000_000_003, y: -999_999_996 },
                expected: 5,
                display: "5.000 m",
            },
        ];

        for (const entry of cases) {
            const state = addMeasurementPoint(
                addMeasurementPoint(beginMeasurementState(), entry.a),
                entry.b,
            );
            expect(state.status).toBe("completed");
            if (state.status !== "completed") throw new Error("Expected completion");
            expect(state.distanceM).toBeCloseTo(entry.expected);
            expect(formatMeasurementDistance(state.distanceM)).toBe(entry.display);
        }
    });

    it("ignores elevation and calculates only the horizontal distance", () => {
        const first = toMeasurementPoint({ x: 0, y: 0, z: 0 });
        const second = toMeasurementPoint({ x: 30, y: 40, z: 75 });
        if (!first || !second) throw new Error("Expected valid horizontal points");

        const state = addMeasurementPoint(
            addMeasurementPoint(beginMeasurementState(), first),
            second,
        );

        expect(state.status).toBe("completed");
        if (state.status !== "completed") throw new Error("Expected completion");
        expect(state.distanceM).toBeCloseTo(50);
        expect(formatMeasurementDistance(state.distanceM)).toBe("50.000 m");
    });

    it("does not complete with a non-finite derived distance", () => {
        const awaiting = addMeasurementPoint(beginMeasurementState(), {
            x: -Number.MAX_VALUE,
            y: 0,
        });
        expect(awaiting.status).toBe("awaiting-second");

        const result = addMeasurementPoint(awaiting, { x: Number.MAX_VALUE, y: 0 });

        expect(result).toBe(awaiting);
    });

    it("rejects missing and non-finite points without changing the state", () => {
        const awaiting = addMeasurementPoint(beginMeasurementState(), { x: 1, y: 2 });

        expect(addMeasurementPoint(awaiting, null)).toBe(awaiting);
        expect(addMeasurementPoint(awaiting, undefined)).toBe(awaiting);
        expect(addMeasurementPoint(awaiting, { x: Number.NaN, y: 2 })).toBe(awaiting);
        expect(addMeasurementPoint(awaiting, { x: 1, y: Number.POSITIVE_INFINITY })).toBe(
            awaiting,
        );
        expect(
            addMeasurementPoint(beginMeasurementState(), { x: Number.NaN, y: 0 }),
        ).toEqual({ status: "awaiting-first" });
    });

    it("ignores clicks after completion", () => {
        const completed = addMeasurementPoint(
            addMeasurementPoint(beginMeasurementState(), { x: 0, y: 0 }),
            { x: 0, y: 3 },
        );
        expect(addMeasurementPoint(completed, { x: 99, y: 99 })).toBe(completed);
    });

    it("clones state without sharing mutable points", () => {
        const state = { status: "awaiting-second" as const, first: { x: 1, y: 2 } };
        const copy = cloneMeasurementState(state);

        expect(copy).toEqual(state);
        expect(copy).not.toBe(state);
        if (copy.status !== "awaiting-second") throw new Error("Expected awaiting-second");
        expect(copy.first).not.toBe(state.first);
    });

    it("formats finite distances and rejects non-finite values", () => {
        expect(formatMeasurementDistance(0)).toBe("0.000 m");
        expect(formatMeasurementDistance(40)).toBe("40.000 m");
        expect(formatMeasurementDistance(Number.NaN)).toBeNull();
        expect(formatMeasurementDistance(Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("drops elevation and rejects invalid horizontal coordinates", () => {
        expect(toMeasurementPoint({ x: 1, y: 2, z: 99 })).toEqual({ x: 1, y: 2 });
        expect(toMeasurementPoint({ x: Number.NaN, y: 2, z: 0 })).toBeNull();
        expect(toMeasurementPoint({ x: 1, y: Number.NEGATIVE_INFINITY, z: 0 })).toBeNull();
    });
});

describe("plan pointer projection", () => {
    it("maps the canvas centre to the site centre using CSS pixels", () => {
        const point = projectAt(createPlanCamera(), 500, 250);

        expect(point.x).toBeCloseTo(10);
        expect(point.y).toBeCloseTo(5);
    });

    // HAND-WORKED (pointer above vertical centre, app Y = North):
    // Bounds x 100..140 (width 40 m), y 200..220 (depth 20 m), centre (120, 210).
    // Canvas 800x400 has aspect 2, so fit extent = max(20, 40/2) = 20 m,
    // half-height = (20/2) * 1.15 = 11.5 m, half-width = 11.5 * 2 = 23 m.
    // RECT top is 80 and height 400, so vertical centre is clientY = 280.
    // A pointer 100 px above centre is clientY = 180 -> localY = 100,
    // ndcY = 1 - (100/400)*2 = +0.5. Screen-up is North, so app Y increases:
    // app Y = 210 + 0.5 * 11.5 = 215.75. X stays on the centre line at 120.
    it("maps a pointer above the vertical canvas centre to a point north of the target", () => {
        const point = projectAt(createOffsetPlanCamera(), 520, 180, OFFSET_RECT);

        expect(point.x).toBeCloseTo(120, 10);
        expect(point.y).toBeCloseTo(215.75, 10);
        expect(point.y).toBeGreaterThan(210);
    });

    // HAND-WORKED (pointer below vertical centre, app Y = North):
    // Same camera: centre (120, 210), half-height 11.5 m.
    // A pointer 100 px below centre is clientY = 380 -> localY = 300,
    // ndcY = 1 - (300/400)*2 = -0.5. Screen-down is South, so app Y decreases:
    // app Y = 210 - 0.5 * 11.5 = 204.25. X stays on the centre line at 120.
    it("maps a pointer below the vertical canvas centre to a point south of the target", () => {
        const point = projectAt(createOffsetPlanCamera(), 520, 380, OFFSET_RECT);

        expect(point.x).toBeCloseTo(120, 10);
        expect(point.y).toBeCloseTo(204.25, 10);
        expect(point.y).toBeLessThan(210);
    });

    it("uses the canvas CSS rect rather than absolute page position", () => {
        const camera = createPlanCamera();
        const pageOffsetRect = { left: 300, top: 150, width: 800, height: 400 };

        const base = projectAt(camera, 500, 250);
        const offset = projectAt(camera, 700, 350, pageOffsetRect);

        expect(offset.x).toBeCloseTo(base.x);
        expect(offset.y).toBeCloseTo(base.y);
    });

    it("does not apply the device pixel ratio to CSS pointer coordinates", () => {
        const camera = createPlanCamera();
        const descriptor = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
        try {
            Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 1 });
            const normal = projectAt(camera, 700, 250);

            Object.defineProperty(window, "devicePixelRatio", { configurable: true, value: 4 });
            const highDensity = projectAt(camera, 700, 250);

            expect(highDensity.x).toBeCloseTo(normal.x);
            expect(highDensity.y).toBeCloseTo(normal.y);
        } finally {
            if (descriptor) Object.defineProperty(window, "devicePixelRatio", descriptor);
        }
    });

    it("honours plan zoom", () => {
        expect(projectAt(createPlanCamera(2, 1), 700, 250).x).toBeCloseTo(15.75);
        expect(projectAt(createPlanCamera(2, 2), 700, 250).x).toBeCloseTo(12.875);
    });

    it("honours plan pan", () => {
        const camera = createPlanCamera();
        camera.position.set(15, camera.position.y, -5);
        camera.lookAt(15, 0, -5);
        camera.updateMatrixWorld();

        const point = projectAt(camera, 500, 250);

        expect(point.x).toBeCloseTo(15);
        expect(point.y).toBeCloseTo(5);
    });

    it("honours the viewport aspect ratio after a resize", () => {
        expect(projectAt(createPlanCamera(2), 700, 250).x).toBeCloseTo(15.75);
        expect(projectAt(createPlanCamera(4), 700, 250).x).toBeCloseTo(21.5);
    });

    it("rejects pointers outside the canvas and invalid geometry", () => {
        const camera = createPlanCamera();

        expect(pointerToGroundPlaneApp(camera, RECT, 99, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, RECT, 901, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, RECT, 500, 49)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, RECT, 500, 451)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, { ...RECT, width: 0 }, 500, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, { ...RECT, height: -1 }, 500, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, { ...RECT, left: Number.NaN }, 500, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, RECT, Number.NaN, 250)).toBeNull();
        expect(pointerToGroundPlaneApp(camera, RECT, 500, Number.POSITIVE_INFINITY)).toBeNull();
    });

    it("returns null when the ray never reaches the ground plane", () => {
        const camera = new THREE.PerspectiveCamera(60, 2, 0.1, 1000);
        camera.position.set(0, 10, 0);
        camera.lookAt(0, 10, -10);
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();

        expect(pointerToGroundPlaneApp(camera, RECT, 500, 250)).toBeNull();
    });

    it("returns null instead of throwing when projection fails", () => {
        const broken = {
            updateMatrixWorld: () => { throw new Error("camera unavailable"); },
        } as unknown as THREE.Camera;

        expect(pointerToGroundPlaneApp(broken, RECT, 500, 250)).toBeNull();
    });

    it("returns null for a non-finite ray intersection", () => {
        const camera = createPlanCamera();
        camera.position.set(Number.NaN, camera.position.y, camera.position.z);
        camera.updateMatrixWorld();

        expect(pointerToGroundPlaneApp(camera, RECT, 500, 250)).toBeNull();
    });

    it("feeds real projected points through the complete distance path", () => {
        const camera = createPlanCamera();
        const first = projectAt(camera, 300, 250);
        const second = projectAt(camera, 700, 250);

        expect(first.x).toBeCloseTo(4.25);
        expect(first.y).toBeCloseTo(5);
        expect(second.x).toBeCloseTo(15.75);
        expect(second.y).toBeCloseTo(5);

        let state = addMeasurementPoint(beginMeasurementState(), first);
        state = addMeasurementPoint(state, second);

        expect(state.status).toBe("completed");
        if (state.status !== "completed") throw new Error("Expected completion");
        expect(state.distanceM).toBeCloseTo(11.5);
        expect(formatMeasurementDistance(state.distanceM)).toBe("11.500 m");
    });
});

describe("measurement controller", () => {
    it("only starts a measurement in plan mode", () => {
        const harness = createHarness("3d");

        expect(harness.controller.begin()).toBe(false);
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.changes).toHaveLength(0);
    });

    it("records two deliberate clicks and replaces the overlay on completion", () => {
        const harness = createHarness();
        expect(harness.controller.begin()).toBe(true);
        expect(harness.changes.map((state) => state.status)).toEqual(["awaiting-first"]);

        click(harness.canvas, 300, 250);

        expect(harness.controller.getState().status).toBe("awaiting-second");
        expect(harness.objects).toHaveLength(1);
        const firstOverlay = harness.objects[0];
        expect(firstOverlay?.name).toBe("Plan measurement");

        click(harness.canvas, 700, 250);

        const state = harness.controller.getState();
        expect(state.status).toBe("completed");
        if (state.status !== "completed") throw new Error("Expected completion");
        expect(state.first.x).toBeCloseTo(4.25);
        expect(state.first.y).toBeCloseTo(5);
        expect(state.second.x).toBeCloseTo(15.75);
        expect(state.second.y).toBeCloseTo(5);
        expect(state.distanceM).toBeCloseTo(11.5);
        expect(harness.objects).toHaveLength(1);
        expect(harness.objects[0]).not.toBe(firstOverlay);
        expect(harness.removed).toContain(firstOverlay);
        expect(harness.changes.map((entry) => entry.status)).toEqual([
            "awaiting-first",
            "awaiting-second",
            "completed",
        ]);
    });

    it("distinguishes pan drags from clicks at the drag threshold", () => {
        const harness = createHarness();
        harness.controller.begin();
        const dragDistance = MEASUREMENT_DRAG_THRESHOLD_PX + 1;

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointermove", 300 + dragDistance, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300 + dragDistance, 250));

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.objects).toHaveLength(0);

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250));
        harness.canvas.dispatchEvent(
            pointerEvent("pointermove", 300 + MEASUREMENT_DRAG_THRESHOLD_PX, 250),
        );
        harness.canvas.dispatchEvent(
            pointerEvent("pointerup", 300 + MEASUREMENT_DRAG_THRESHOLD_PX, 250),
        );

        expect(harness.controller.getState().status).toBe("awaiting-second");
    });

    it("selects exactly one point for a stationary primary click", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250));

        const state = harness.controller.getState();
        expect(state.status).toBe("awaiting-second");
        if (state.status !== "awaiting-second") throw new Error("Expected awaiting-second");
        expect(state.first.x).toBeCloseTo(4.25);
        expect(state.first.y).toBeCloseTo(5);
        expect(harness.changes.map((entry) => entry.status)).toEqual([
            "awaiting-first",
            "awaiting-second",
        ]);
        expect(harness.objects).toHaveLength(1);
    });

    it("selects exactly one point for a stationary single-finger tap", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250, 7, 0, "touch"));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250, 7, 0, "touch"));

        expect(harness.controller.getState().status).toBe("awaiting-second");
        expect(harness.changes.map((entry) => entry.status)).toEqual([
            "awaiting-first",
            "awaiting-second",
        ]);
        expect(harness.objects).toHaveLength(1);
    });

    it("ignores one-finger touch swipes beyond the drag threshold", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250, 7, 0, "touch"));
        harness.canvas.dispatchEvent(
            pointerEvent("pointermove", 300 + MEASUREMENT_DRAG_THRESHOLD_PX + 20, 250, 7, 0, "touch"),
        );
        harness.canvas.dispatchEvent(
            pointerEvent("pointerup", 300 + MEASUREMENT_DRAG_THRESHOLD_PX + 20, 250, 7, 0, "touch"),
        );

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.changes.map((entry) => entry.status)).toEqual(["awaiting-first"]);
        expect(harness.objects).toHaveLength(0);
    });

    it("ignores non-primary buttons", () => {
        const harness = createHarness();
        harness.controller.begin();

        click(harness.canvas, 300, 250, 1, 2);

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.objects).toHaveLength(0);
    });

    it("ignores multi-pointer gestures", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250, 1));
        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 700, 250, 2));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 700, 250, 2));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250, 1));

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.objects).toHaveLength(0);
    });

    it("ignores multi-touch gestures and selects nothing", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250, 11, 0, "touch"));
        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 500, 300, 12, 0, "touch"));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 500, 300, 12, 0, "touch"));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250, 11, 0, "touch"));

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.changes.map((entry) => entry.status)).toEqual(["awaiting-first"]);
        expect(harness.objects).toHaveLength(0);
    });

    it("preserves the first world point when the camera pans before the second click", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const firstState = harness.controller.getState();
        if (firstState.status !== "awaiting-second") throw new Error("Expected awaiting-second");
        const firstPoint = { ...firstState.first };

        const pannedCamera = createPlanCamera();
        pannedCamera.position.set(15, pannedCamera.position.y, -5);
        pannedCamera.lookAt(15, 0, -5);
        pannedCamera.updateMatrixWorld();
        harness.setCamera(pannedCamera);

        click(harness.canvas, 500, 250);

        const completed = harness.controller.getState();
        expect(completed.status).toBe("completed");
        if (completed.status !== "completed") throw new Error("Expected completion");
        expect(completed.first).toEqual(firstPoint);
        expect(completed.first.x).toBeCloseTo(4.25);
        expect(completed.first.y).toBeCloseTo(5);
        expect(completed.second.x).toBeCloseTo(15);
        expect(completed.second.y).toBeCloseTo(5);
        expect(completed.distanceM).toBeCloseTo(10.75);
        expect(harness.objects).toHaveLength(1);
    });

    it("cancels a pending click candidate on wheel input without clearing the measurement", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const awaitingSecond = harness.controller.getState();
        const changesBefore = harness.changes.length;
        const overlay = harness.objects[0];

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 700, 250));
        const wheelEvent = new Event("wheel", { bubbles: true, cancelable: true });
        harness.canvas.dispatchEvent(wheelEvent);
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 700, 250));

        expect(wheelEvent.defaultPrevented).toBe(false);
        expect(harness.controller.getState()).toEqual(awaitingSecond);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(1);
        expect(harness.objects[0]).toBe(overlay);

        click(harness.canvas, 700, 250);
        const completed = harness.controller.getState();
        expect(completed.status).toBe("completed");
        if (completed.status !== "completed") throw new Error("Expected completion");
        expect(completed.distanceM).toBeCloseTo(11.5);
    });

    it("cancels a pending click candidate on secondary-button input without clearing measurement", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const awaitingSecond = harness.controller.getState();
        const changesBefore = harness.changes.length;
        const overlay = harness.objects[0];

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 700, 250));
        const secondaryDown = pointerEvent("pointerdown", 700, 250, 1, 2);
        harness.canvas.dispatchEvent(secondaryDown);
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 700, 250));

        expect(secondaryDown.defaultPrevented).toBe(false);
        expect(harness.controller.getState()).toEqual(awaitingSecond);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(1);
        expect(harness.objects[0]).toBe(overlay);

        click(harness.canvas, 700, 250);
        expect(harness.controller.getState().status).toBe("completed");
    });

    it("cancels a pending click candidate when a held pointer reports secondary-button bits on pointermove", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const awaitingSecond = harness.controller.getState();
        const changesBefore = harness.changes.length;
        const overlay = harness.objects[0];

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 700, 250, 1, 0, "mouse", 1));
        const secondaryMove = pointerEvent("pointermove", 700, 250, 1, 2, "mouse", 3);
        harness.canvas.dispatchEvent(secondaryMove);
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 700, 250, 1, 0, "mouse", 1));

        expect(secondaryMove.defaultPrevented).toBe(false);
        expect(harness.controller.getState()).toEqual(awaitingSecond);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(1);
        expect(harness.objects[0]).toBe(overlay);

        click(harness.canvas, 700, 250);
        expect(harness.controller.getState().status).toBe("completed");
    });

    it("cancels tracked pointers on pointercancel or leave", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointercancel", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250));
        expect(harness.controller.getState().status).toBe("awaiting-first");

        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointerleave", 300, 250));
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 300, 250));
        expect(harness.controller.getState().status).toBe("awaiting-first");
    });

    it("ignores wheel zoom gestures", () => {
        const harness = createHarness();
        harness.controller.begin();

        harness.canvas.dispatchEvent(new Event("wheel", { bubbles: true }));

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.objects).toHaveLength(0);
    });

    it("does not create points outside the canvas or without a ground hit", () => {
        const harness = createHarness();
        harness.controller.begin();

        click(harness.canvas, 99, 250);
        expect(harness.controller.getState().status).toBe("awaiting-first");

        const horizontal = new THREE.PerspectiveCamera(60, 2, 0.1, 1000);
        horizontal.position.set(0, 10, 0);
        horizontal.lookAt(0, 10, -10);
        horizontal.updateProjectionMatrix();
        harness.setCamera(horizontal);
        click(harness.canvas, 500, 250);

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.objects).toHaveLength(0);
    });

    it("ignores clicks while idle and after completion", () => {
        const harness = createHarness();

        click(harness.canvas, 300, 250);
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);

        harness.controller.begin();
        click(harness.canvas, 300, 250);
        click(harness.canvas, 700, 250);
        const completed = harness.controller.getState();
        const changesBefore = harness.changes.length;

        click(harness.canvas, 100, 250);

        expect(harness.controller.getState()).toEqual(completed);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(1);
    });

    it("clears partial and completed measurements", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        expect(harness.objects).toHaveLength(1);

        harness.controller.clear();

        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);
        expect(harness.changes.at(-1)?.status).toBe("idle");

        harness.controller.begin();
        click(harness.canvas, 300, 250);
        click(harness.canvas, 700, 250);
        expect(harness.controller.getState().status).toBe("completed");

        harness.controller.clear();

        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);
    });

    it("starts a fresh measurement after completion", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        click(harness.canvas, 700, 250);
        expect(harness.controller.getState().status).toBe("completed");

        expect(harness.controller.begin()).toBe(true);

        expect(harness.controller.getState()).toEqual({ status: "awaiting-first" });
        expect(harness.objects).toHaveLength(0);
    });

    it("clears when the viewport leaves plan mode", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        expect(harness.objects).toHaveLength(1);

        harness.setMode("3d");
        harness.controller.handleViewModeChange("3d");

        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);

        harness.controller.handleViewModeChange("plan");
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
    });

    it("removes listeners, overlay and state on destroy", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const overlay = harness.objects[0];
        const removeListener = vi.spyOn(harness.canvas, "removeEventListener");
        const removeDocumentListener = vi.spyOn(document, "removeEventListener");

        harness.controller.destroy();

        for (const type of [
            "pointerdown",
            "pointermove",
            "pointerup",
            "pointercancel",
            "pointerleave",
            "wheel",
        ]) {
            expect(removeListener).toHaveBeenCalledWith(type, expect.any(Function));
        }
        expect(removeDocumentListener).toHaveBeenCalledWith("keydown", expect.any(Function));
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);
        expect(harness.removed).toContain(overlay);

        const changesBefore = harness.changes.length;
        click(harness.canvas, 700, 250);
        keydown("Escape");
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(0);
    });
});

describe("plan measurement Escape cancellation", () => {
    it("cancels while awaiting the first point and returns to idle", () => {
        const harness = createHarness();
        harness.controller.begin();

        const event = keydown("Escape");

        expect(event.defaultPrevented).toBe(false);
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.changes.map((state) => state.status)).toEqual(["awaiting-first", "idle"]);
        expect(harness.objects).toHaveLength(0);
    });

    it("cancels while awaiting the second point, removes the marker and clears pending pointers", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const overlay = harness.objects[0];
        expect(overlay).toBeDefined();
        harness.canvas.dispatchEvent(pointerEvent("pointerdown", 700, 250));

        const event = keydown("Escape");

        expect(event.defaultPrevented).toBe(false);
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);
        expect(harness.removed).toContain(overlay);
        expect(harness.changes.at(-1)?.status).toBe("idle");

        const changesAfterEscape = harness.changes.length;
        harness.canvas.dispatchEvent(pointerEvent("pointerup", 700, 250));
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.changes).toHaveLength(changesAfterEscape);
        expect(harness.objects).toHaveLength(0);

        expect(harness.controller.begin()).toBe(true);
        click(harness.canvas, 700, 250);
        expect(harness.controller.getState().status).toBe("awaiting-second");
    });

    it("treats Escape as a no-op while idle or after completion", () => {
        const idleHarness = createHarness();
        keydown("Escape");
        expect(idleHarness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(idleHarness.changes).toHaveLength(0);

        idleHarness.controller.begin();
        click(idleHarness.canvas, 300, 250);
        click(idleHarness.canvas, 700, 250);
        const completed = idleHarness.controller.getState();
        const overlay = idleHarness.objects[0];
        const changesBefore = idleHarness.changes.length;

        const event = keydown("Escape");

        expect(event.defaultPrevented).toBe(false);
        expect(idleHarness.controller.getState()).toEqual(completed);
        expect(idleHarness.changes).toHaveLength(changesBefore);
        expect(idleHarness.objects).toHaveLength(1);
        expect(idleHarness.objects[0]).toBe(overlay);
        expect(idleHarness.removed).not.toContain(overlay);
    });

    it("ignores Escape outside Plan mode without affecting armed state", () => {
        const harness = createHarness();
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const awaitingSecond = harness.controller.getState();
        const changesBefore = harness.changes.length;

        harness.setMode("3d");
        keydown("Escape");

        expect(harness.controller.getState()).toEqual(awaitingSecond);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(1);
    });

    it("ignores unrelated keys, modified Escape and already-handled Escape events", () => {
        const harness = createHarness();
        harness.controller.begin();

        keydown("Enter");
        keydown(" ");
        keydown("e");
        keydown("Escape", { ctrlKey: true });
        keydown("Escape", { altKey: true });
        const handled = new KeyboardEvent("keydown", {
            key: "Escape",
            bubbles: true,
            cancelable: true,
        });
        handled.preventDefault();
        document.dispatchEvent(handled);

        expect(harness.controller.getState().status).toBe("awaiting-first");
        expect(harness.changes.map((state) => state.status)).toEqual(["awaiting-first"]);

        keydown("Escape");
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
    });

    it("ignores Escape from editable controls and unrelated dialogs", () => {
        const harness = createHarness();
        harness.controller.begin();
        const appended: Element[] = [];
        const targets: Element[] = [];
        const input = document.createElement("input");
        const textarea = document.createElement("textarea");
        const select = document.createElement("select");
        const editable = document.createElement("div");
        editable.setAttribute("contenteditable", "true");
        editable.tabIndex = 0;
        const dialog = document.createElement("div");
        dialog.setAttribute("role", "dialog");
        const dialogButton = document.createElement("button");
        dialog.append(dialogButton);
        const nativeDialog = document.createElement("dialog");
        nativeDialog.setAttribute("open", "");
        const nativeDialogButton = document.createElement("button");
        nativeDialog.append(nativeDialogButton);
        targets.push(input, textarea, select, editable, dialogButton, nativeDialogButton);
        appended.push(input, textarea, select, editable, dialog, nativeDialog);
        document.body.append(...appended);

        for (const target of targets) {
            keydown("Escape", { target, bubbles: true, cancelable: true });
            expect(harness.controller.getState().status).toBe("awaiting-first");
        }

        keydown("Escape");
        expect(harness.controller.getState().status).toBe("awaiting-first");

        for (const element of appended) element.remove();
        const toolbarButton = document.createElement("button");
        document.body.append(toolbarButton);
        keydown("Escape", { target: toolbarButton, bubbles: true, cancelable: true });
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        toolbarButton.remove();
    });

    it("supports repeated cancellation sessions with one document listener", () => {
        const addListener = vi.spyOn(document, "addEventListener");
        const harness = createHarness();
        const keydownRegistrations = addListener.mock.calls.filter(
            ([type]) => type === "keydown",
        );
        expect(keydownRegistrations).toHaveLength(1);

        for (let session = 0; session < 3; session += 1) {
            expect(harness.controller.begin()).toBe(true);
            keydown("Escape");
            expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
            expect(harness.objects).toHaveLength(0);

            expect(harness.controller.begin()).toBe(true);
            click(harness.canvas, 300, 250);
            expect(harness.controller.getState().status).toBe("awaiting-second");
            keydown("Escape");
            expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
            expect(harness.objects).toHaveLength(0);
        }
        expect(
            addListener.mock.calls.filter(([type]) => type === "keydown"),
        ).toHaveLength(1);
        addListener.mockRestore();
    });
});

describe("plan marker sizing", () => {
    it("sizes marker diameter for 100, 300 and 600 metre world spans at 10 CSS px", () => {
        expect(MEASUREMENT_MARKER_TARGET_DIAMETER_CSS_PX).toBe(10);
        expect(MEASUREMENT_MARKER_GEOMETRY_DIAMETER_M).toBeCloseTo(2 * MEASUREMENT_MARKER_RADIUS_M);
        const cases = [
            { top: 50, bottom: -50, expectedWorldDiameterM: 2 },
            { top: 150, bottom: -150, expectedWorldDiameterM: 6 },
            { top: 300, bottom: -300, expectedWorldDiameterM: 12 },
        ];

        for (const entry of cases) {
            const scale = computePlanMarkerScale(
                { top: entry.top, bottom: entry.bottom, zoom: 1 },
                500,
            );
            expect(scale).not.toBeNull();
            if (scale === null) throw new Error("Expected a marker scale");
            const actualWorldDiameterM = 2 * MEASUREMENT_MARKER_RADIUS_M * scale;
            expect(actualWorldDiameterM).toBeCloseTo(entry.expectedWorldDiameterM);
            const worldUnitsPerCssPixel = (entry.top - entry.bottom) / 500;
            expect(actualWorldDiameterM / worldUnitsPerCssPixel).toBeCloseTo(10);
        }
    });

    it("compensates for zoom factors 0.5, 1 and 2", () => {
        // HAND-WORKED: world height 100 m, viewport height 500 CSS px, target 10 CSS px.
        // zoom 0.5 -> visible world height 200 m -> 4 m marker world diameter;
        // zoom 1   -> visible world height 100 m -> 2 m marker world diameter;
        // zoom 2   -> visible world height  50 m -> 1 m marker world diameter.
        const cases = [
            { zoom: 0.5, expectedWorldDiameterM: 4 },
            { zoom: 1, expectedWorldDiameterM: 2 },
            { zoom: 2, expectedWorldDiameterM: 1 },
        ];

        for (const entry of cases) {
            const scale = computePlanMarkerScale(
                { top: 50, bottom: -50, zoom: entry.zoom },
                500,
            );
            expect(scale).not.toBeNull();
            if (scale === null) throw new Error("Expected a marker scale");
            const actualWorldDiameterM = 2 * MEASUREMENT_MARKER_RADIUS_M * scale;
            expect(actualWorldDiameterM).toBeCloseTo(entry.expectedWorldDiameterM);
            const visibleWorldHeight = 100 / entry.zoom;
            expect(actualWorldDiameterM / (visibleWorldHeight / 500)).toBeCloseTo(10);
        }
    });

    it("uses viewport CSS height on resize", () => {
        const cases = [
            { viewportHeightCss: 500, expectedWorldDiameterM: 2 },
            { viewportHeightCss: 250, expectedWorldDiameterM: 4 },
            { viewportHeightCss: 1000, expectedWorldDiameterM: 1 },
        ];

        for (const entry of cases) {
            const scale = computePlanMarkerScale(
                { top: 50, bottom: -50, zoom: 1 },
                entry.viewportHeightCss,
            );
            expect(scale).not.toBeNull();
            if (scale === null) throw new Error("Expected a marker scale");
            expect(2 * MEASUREMENT_MARKER_RADIUS_M * scale).toBeCloseTo(
                entry.expectedWorldDiameterM,
            );
        }
    });

    it("keeps marker scale independent of device pixel ratio", () => {
        const descriptor = Object.getOwnPropertyDescriptor(window, "devicePixelRatio");
        try {
            const baseline = computePlanMarkerScale({ top: 50, bottom: -50, zoom: 1 }, 500);
            for (const ratio of [1, 2, 4]) {
                Object.defineProperty(window, "devicePixelRatio", {
                    configurable: true,
                    value: ratio,
                });
                expect(computePlanMarkerScale({ top: 50, bottom: -50, zoom: 1 }, 500)).toBe(
                    baseline,
                );
            }
            expect(baseline).not.toBeNull();
        } finally {
            if (descriptor) Object.defineProperty(window, "devicePixelRatio", descriptor);
        }
    });

    it("guards invalid viewport, camera, zoom and target inputs", () => {
        const validCamera = { top: 50, bottom: -50, zoom: 1 };
        expect(computePlanMarkerScale(null, 500)).toBeNull();
        expect(computePlanMarkerScale(undefined, 500)).toBeNull();
        expect(computePlanMarkerScale(validCamera, 0)).toBeNull();
        expect(computePlanMarkerScale(validCamera, -1)).toBeNull();
        expect(computePlanMarkerScale(validCamera, Number.NaN)).toBeNull();
        expect(computePlanMarkerScale(validCamera, Number.POSITIVE_INFINITY)).toBeNull();
        expect(computePlanMarkerScale(validCamera, 500, 0)).toBeNull();
        expect(computePlanMarkerScale(validCamera, 500, -5)).toBeNull();
        expect(computePlanMarkerScale(validCamera, 500, Number.NaN)).toBeNull();
        expect(computePlanMarkerScale(validCamera, 500, Number.POSITIVE_INFINITY)).toBeNull();
        expect(computePlanMarkerScale({ top: 50, bottom: 50, zoom: 1 }, 500)).toBeNull();
        expect(computePlanMarkerScale({ top: -50, bottom: 50, zoom: 1 }, 500)).toBeNull();
        expect(
            computePlanMarkerScale({ top: Number.NaN, bottom: -50, zoom: 1 }, 500),
        ).toBeNull();
        expect(
            computePlanMarkerScale({ top: 50, bottom: Number.NEGATIVE_INFINITY, zoom: 1 }, 500),
        ).toBeNull();
        expect(computePlanMarkerScale({ top: 50, bottom: -50, zoom: 0 }, 500)).toBeNull();
        expect(computePlanMarkerScale({ top: 50, bottom: -50, zoom: -1 }, 500)).toBeNull();
        expect(computePlanMarkerScale({ top: 50, bottom: -50, zoom: Number.NaN }, 500)).toBeNull();
        expect(
            computePlanMarkerScale({ top: 50, bottom: -50, zoom: Number.POSITIVE_INFINITY }, 500),
        ).toBeNull();
    });

    it("scales both completed markers without changing endpoints, distance or resources", () => {
        const harness = createHarness();
        const camera = createWorldCamera(50);
        harness.setCamera(camera);
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        click(harness.canvas, 700, 250);

        const completed = harness.controller.getState();
        expect(completed.status).toBe("completed");
        if (completed.status !== "completed") throw new Error("Expected completion");
        expect(completed.first.x).toBeCloseTo(-40);
        expect(completed.first.y).toBeCloseTo(5);
        expect(completed.second.x).toBeCloseTo(60);
        expect(completed.second.y).toBeCloseTo(5);
        expect(completed.distanceM).toBeCloseTo(100);

        expect(harness.objects).toHaveLength(1);
        const overlay = harness.objects[0] as THREE.Group;
        expect(overlay.children).toHaveLength(3);
        const firstMarker = overlay.children[0] as THREE.Mesh;
        const secondMarker = overlay.children[1] as THREE.Mesh;
        const line = overlay.children[2] as THREE.LineSegments;
        const firstGeometry = firstMarker.geometry;
        const firstMaterial = firstMarker.material;
        const secondGeometry = secondMarker.geometry;
        const secondMaterial = secondMarker.material;
        const lineGeometry = line.geometry;
        const lineMaterial = line.material;
        const positions = overlay.children.map((child) => ({
            x: child.position.x,
            y: child.position.y,
            z: child.position.z,
        }));
        const linePosition = line.geometry.getAttribute("position");
        const lineStart = {
            x: linePosition.getX(0),
            y: linePosition.getY(0),
            z: linePosition.getZ(0),
        };
        const lineEnd = {
            x: linePosition.getX(1),
            y: linePosition.getY(1),
            z: linePosition.getZ(1),
        };

        // HAND-WORKED: world height 100 m, viewport CSS height 400 px, zoom 1.
        // units per CSS px = 100 / 400 = 0.25 m; desired diameter = 10 * 0.25 = 2.5 m.
        expect(markerDiameterM(firstMarker)).toBeCloseTo(2.5);
        expect(markerDiameterM(secondMarker)).toBeCloseTo(2.5);
        expect(line.scale.x).toBe(1);

        for (let update = 0; update < 5; update += 1) {
            harness.controller.updatePlanMarkerScale(camera, RECT.height);
        }

        expect(harness.objects).toHaveLength(1);
        expect(harness.objects[0]).toBe(overlay);
        expect(overlay.children[0]).toBe(firstMarker);
        expect(overlay.children[1]).toBe(secondMarker);
        expect(firstMarker.geometry).toBe(firstGeometry);
        expect(firstMarker.material).toBe(firstMaterial);
        expect(secondMarker.geometry).toBe(secondGeometry);
        expect(secondMarker.material).toBe(secondMaterial);
        expect(line.geometry).toBe(lineGeometry);
        expect(line.material).toBe(lineMaterial);
        expect(markerDiameterM(firstMarker)).toBeCloseTo(2.5);
        expect(markerDiameterM(secondMarker)).toBeCloseTo(2.5);

        // zoom 2 -> visible world height 50 m -> diameter 10 * (50 / 400) = 1.25 m.
        camera.zoom = 2;
        camera.updateProjectionMatrix();
        harness.controller.updatePlanMarkerScale(camera, RECT.height);
        expect(markerDiameterM(firstMarker)).toBeCloseTo(1.25);
        expect(markerDiameterM(secondMarker)).toBeCloseTo(1.25);

        harness.controller.updatePlanMarkerScale({ top: Number.NaN, bottom: 0, zoom: 1 }, 400);
        harness.controller.updatePlanMarkerScale(camera, 0);
        expect(markerDiameterM(firstMarker)).toBeCloseTo(1.25);
        expect(markerDiameterM(secondMarker)).toBeCloseTo(1.25);
        expect(Number.isFinite(firstMarker.scale.x)).toBe(true);
        expect(Number.isFinite(secondMarker.scale.x)).toBe(true);

        overlay.children.forEach((child, index) => {
            expect(child.position.x).toBe(positions[index]?.x);
            expect(child.position.y).toBe(positions[index]?.y);
            expect(child.position.z).toBe(positions[index]?.z);
        });
        expect(linePosition.getX(0)).toBe(lineStart.x);
        expect(linePosition.getY(0)).toBe(lineStart.y);
        expect(linePosition.getZ(0)).toBe(lineStart.z);
        expect(linePosition.getX(1)).toBe(lineEnd.x);
        expect(linePosition.getY(1)).toBe(lineEnd.y);
        expect(linePosition.getZ(1)).toBe(lineEnd.z);
        expect(harness.controller.getState()).toEqual(completed);
    });

    it("cleans up scaling state after clear, mode switch and destroy", () => {
        const harness = createHarness();
        const camera = createWorldCamera(50);
        harness.setCamera(camera);
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const firstOverlay = harness.objects[0];
        expect(markerDiameterM((firstOverlay as THREE.Group).children[0] as THREE.Mesh)).toBeCloseTo(
            2.5,
        );

        harness.controller.clear();
        expect(harness.objects).toHaveLength(0);
        harness.controller.updatePlanMarkerScale(camera, RECT.height);
        expect(harness.objects).toHaveLength(0);

        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const secondOverlay = harness.objects[0];
        harness.setMode("3d");
        harness.controller.handleViewModeChange("3d");
        expect(harness.objects).toHaveLength(0);
        expect(harness.removed).toContain(secondOverlay);
        harness.controller.updatePlanMarkerScale(camera, RECT.height);
        expect(harness.objects).toHaveLength(0);

        harness.setMode("plan");
        harness.controller.handleViewModeChange("plan");
        harness.controller.begin();
        click(harness.canvas, 300, 250);
        const finalOverlay = harness.objects[0];
        harness.controller.updatePlanMarkerScale(camera, RECT.height);
        harness.controller.destroy();
        expect(harness.objects).toHaveLength(0);
        expect(harness.removed).toContain(finalOverlay);
        harness.controller.updatePlanMarkerScale(camera, RECT.height);
        expect(harness.objects).toHaveLength(0);
    });

    it("applies invalid scales as a no-op", () => {
        const overlay = buildMeasurementOverlay({
            status: "awaiting-second",
            first: { x: 0, y: 0 },
        });
        if (!overlay) throw new Error("Expected overlay");
        const marker = overlay.children[0] as THREE.Mesh;
        for (const invalid of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
            applyPlanMarkerScale(overlay, invalid);
            expect(marker.scale.x).toBe(1);
        }
        applyPlanMarkerScale(overlay, 2);
        expect(markerDiameterM(marker)).toBeCloseTo(2 * MEASUREMENT_MARKER_RADIUS_M * 2);
    });
});

describe("measurement overlay", () => {
    it("has no overlay before the first point", () => {
        expect(buildMeasurementOverlay(IDLE_MEASUREMENT_STATE)).toBeNull();
        expect(buildMeasurementOverlay(beginMeasurementState())).toBeNull();
    });

    it("shows one marker while awaiting the second point", () => {
        const overlay = buildMeasurementOverlay({
            status: "awaiting-second",
            first: { x: 1, y: 2 },
        });

        expect(overlay).not.toBeNull();
        expect(overlay?.name).toBe("Plan measurement");
        expect(overlay?.children).toHaveLength(1);
    });

    it("shows two offset markers and a line for a completed measurement", () => {
        const overlay = buildMeasurementOverlay({
            status: "completed",
            first: { x: 1, y: 2 },
            second: { x: 4, y: 6 },
            distanceM: 5,
        });
        if (!overlay) throw new Error("Expected an overlay");
        expect(overlay.userData.isMeasurement).toBe(true);
        expect(overlay.children).toHaveLength(3);

        const first = overlay.children[0] as THREE.Mesh;
        const second = overlay.children[1] as THREE.Mesh;
        const line = overlay.children[2] as THREE.LineSegments;

        expect(first.geometry).toBeInstanceOf(THREE.SphereGeometry);
        expect((first.geometry as THREE.SphereGeometry).parameters.radius).toBe(
            MEASUREMENT_MARKER_RADIUS_M,
        );
        expect(first.position.x).toBeCloseTo(1);
        expect(first.position.y).toBeCloseTo(MEASUREMENT_VISUAL_OFFSET_M);
        expect(first.position.z).toBeCloseTo(-2);
        expect(second.position.x).toBeCloseTo(4);
        expect(second.position.y).toBeCloseTo(MEASUREMENT_VISUAL_OFFSET_M);
        expect(second.position.z).toBeCloseTo(-6);

        const firstMaterial = first.material as THREE.MeshBasicMaterial;
        expect(firstMaterial.depthTest).toBe(false);
        expect(firstMaterial.depthWrite).toBe(false);
        expect(first.userData.isMeasurement).toBe(true);
        expect(second.userData.isMeasurement).toBe(true);

        expect(line.geometry).toBeInstanceOf(THREE.BufferGeometry);
        const positions = line.geometry.getAttribute("position");
        expect(positions.getX(0)).toBeCloseTo(1);
        expect(positions.getY(0)).toBeCloseTo(MEASUREMENT_VISUAL_OFFSET_M);
        expect(positions.getZ(0)).toBeCloseTo(-2);
        expect(positions.getX(1)).toBeCloseTo(4);
        expect(positions.getY(1)).toBeCloseTo(MEASUREMENT_VISUAL_OFFSET_M);
        expect(positions.getZ(1)).toBeCloseTo(-6);

        const lineMaterial = line.material as THREE.LineBasicMaterial;
        expect(lineMaterial.depthTest).toBe(false);
        expect(lineMaterial.depthWrite).toBe(false);
        expect(line.userData.isMeasurement).toBe(true);
    });

    it("renders transparent amber markers and line after transparent building overlays", () => {
        const overlay = buildMeasurementOverlay({
            status: "completed",
            first: { x: 1, y: 2 },
            second: { x: 4, y: 6 },
            distanceM: 5,
        });
        if (!overlay) throw new Error("Expected an overlay");
        const first = overlay.children[0] as THREE.Mesh;
        const second = overlay.children[1] as THREE.Mesh;
        const line = overlay.children[2] as THREE.LineSegments;

        for (const marker of [first, second]) {
            const material = marker.material as THREE.MeshBasicMaterial;
            expect(material).toBeInstanceOf(THREE.MeshBasicMaterial);
            expect(material.color.getHex()).toBe(MEASUREMENT_COLOR);
            expect(material.transparent).toBe(true);
            expect(material.opacity).toBe(1);
            expect(material.depthTest).toBe(false);
            expect(material.depthWrite).toBe(false);
            expect(marker.renderOrder).toBe(1000);
            expect(marker.renderOrder).toBeGreaterThan(0);
            expect(marker.userData.isMeasurement).toBe(true);
            expect(marker.userData.isMeasurementMarker).toBe(true);
        }

        const lineMaterial = line.material as THREE.LineBasicMaterial;
        expect(lineMaterial).toBeInstanceOf(THREE.LineBasicMaterial);
        expect(lineMaterial.color.getHex()).toBe(MEASUREMENT_COLOR);
        expect(lineMaterial.transparent).toBe(true);
        expect(lineMaterial.opacity).toBe(1);
        expect(lineMaterial.depthTest).toBe(false);
        expect(lineMaterial.depthWrite).toBe(false);
        expect(line.renderOrder).toBe(999);
        expect(line.renderOrder).toBeGreaterThan(0);
        expect(line.userData.isMeasurement).toBe(true);
    });
});
