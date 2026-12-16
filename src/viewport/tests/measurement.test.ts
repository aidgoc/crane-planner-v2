import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { distance2DM } from "../../scene/units";
import {
    addMeasurementPoint,
    beginMeasurementState,
    buildMeasurementOverlay,
    cloneMeasurementState,
    formatMeasurementDistance,
    IDLE_MEASUREMENT_STATE,
    MeasurementController,
    MEASUREMENT_DRAG_THRESHOLD_PX,
    MEASUREMENT_MARKER_RADIUS_M,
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

function createPlanCamera(aspect = 2, zoom = 1): THREE.OrthographicCamera {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    configurePlanCamera(camera, BOUNDS, aspect);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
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
): MouseEvent {
    const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX,
        clientY,
        button,
    });
    Object.defineProperty(event, "pointerId", { value: pointerId });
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

interface ControllerHarness {
    readonly canvas: HTMLCanvasElement;
    readonly controller: MeasurementController;
    readonly objects: THREE.Object3D[];
    readonly removed: THREE.Object3D[];
    readonly changes: MeasurementState[];
    setMode: (mode: "3d" | "plan") => void;
    setCamera: (camera: THREE.Camera) => void;
}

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

        harness.controller.destroy();

        for (const type of [
            "pointerdown",
            "pointermove",
            "pointerup",
            "pointercancel",
            "pointerleave",
        ]) {
            expect(removeListener).toHaveBeenCalledWith(type, expect.any(Function));
        }
        expect(harness.controller.getState()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(harness.objects).toHaveLength(0);
        expect(harness.removed).toContain(overlay);

        const changesBefore = harness.changes.length;
        click(harness.canvas, 700, 250);
        expect(harness.changes).toHaveLength(changesBefore);
        expect(harness.objects).toHaveLength(0);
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
});
