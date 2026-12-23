import * as THREE from "three";
import { distance2DM, formatMetres, type Point2DM } from "../scene/units";
import { appToThree, threeToApp, type Vec3 } from "../utils/coordinates";

export type MeasurementMode = "3d" | "plan";

export interface IdleMeasurementState {
    readonly status: "idle";
}

export interface AwaitingFirstMeasurementState {
    readonly status: "awaiting-first";
}

export interface AwaitingSecondMeasurementState {
    readonly status: "awaiting-second";
    readonly first: Point2DM;
}

export interface CompletedMeasurementState {
    readonly status: "completed";
    readonly first: Point2DM;
    readonly second: Point2DM;
    readonly distanceM: number;
}

export type MeasurementState =
    | IdleMeasurementState
    | AwaitingFirstMeasurementState
    | AwaitingSecondMeasurementState
    | CompletedMeasurementState;

/** Maximum pointer travel, in CSS pixels, that still counts as a deliberate click. */
export const MEASUREMENT_DRAG_THRESHOLD_PX = 5;

/** Drawing-only marker radius in metres. It never changes measured coordinates. */
export const MEASUREMENT_MARKER_RADIUS_M = 0.45;

/**
 * Drawing-only presentation target for marker diameter in CSS pixels.
 * This is a UI styling constant, not a physical site dimension or crane parameter.
 */
export const MEASUREMENT_MARKER_TARGET_DIAMETER_CSS_PX = 10;

/** Actual diameter of the marker sphere geometry at scale 1, in metres. */
export const MEASUREMENT_MARKER_GEOMETRY_DIAMETER_M = MEASUREMENT_MARKER_RADIUS_M * 2;

/** Drawing-only elevation above the ground plane to keep overlays clear of site geometry. */
export const MEASUREMENT_VISUAL_OFFSET_M = 0.12;

/** Drawing-only overlay colour, distinct from site and crane geometry. */
export const MEASUREMENT_COLOR = 0xffb020;

export const IDLE_MEASUREMENT_STATE: IdleMeasurementState = Object.freeze({ status: "idle" });

const GROUND_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

function isFinitePoint2D(point: Point2DM): boolean {
    return Number.isFinite(point.x) && Number.isFinite(point.y);
}

/** Drops elevation from an application point and validates its horizontal coordinates. */
export function toMeasurementPoint(point: Vec3): Point2DM | null {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
    return { x: point.x, y: point.y };
}

export function beginMeasurementState(): AwaitingFirstMeasurementState {
    return { status: "awaiting-first" };
}

/**
 * Advances a measurement by one deliberate ground-plane point.
 * Invalid points, non-finite distances and clicks after completion leave the state unchanged.
 */
export function addMeasurementPoint(
    state: MeasurementState,
    point: Point2DM | null | undefined,
): MeasurementState {
    if (!point || !isFinitePoint2D(point)) return state;

    if (state.status === "awaiting-first") {
        return { status: "awaiting-second", first: { x: point.x, y: point.y } };
    }

    if (state.status === "awaiting-second") {
        const distanceM = distance2DM(state.first, point);
        if (!Number.isFinite(distanceM)) return state;
        return {
            status: "completed",
            first: { x: state.first.x, y: state.first.y },
            second: { x: point.x, y: point.y },
            distanceM,
        };
    }

    // Idle and completed states never consume further clicks.
    return state;
}

export function cloneMeasurementState(state: MeasurementState): MeasurementState {
    switch (state.status) {
        case "idle":
            return IDLE_MEASUREMENT_STATE;
        case "awaiting-first":
            return { status: "awaiting-first" };
        case "awaiting-second":
            return { status: "awaiting-second", first: { x: state.first.x, y: state.first.y } };
        case "completed":
            return {
                status: "completed",
                first: { x: state.first.x, y: state.first.y },
                second: { x: state.second.x, y: state.second.y },
                distanceM: state.distanceM,
            };
    }
}

/** Returns the existing three-decimal metre format, or null for an invalid distance. */
export function formatMeasurementDistance(distanceM: number): string | null {
    return Number.isFinite(distanceM) ? formatMetres(distanceM) : null;
}

export interface CanvasRectLike {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

/**
 * Converts a CSS-pixel pointer position to an application ground-plane point.
 *
 * Pointer coordinates are CSS pixels relative to the renderer canvas, so the
 * device pixel ratio must not be applied here. Raycasting uses the active
 * camera's current orthographic projection, pan and zoom. Missing or invalid
 * intersections return null instead of fabricating a point.
 */
export function pointerToGroundPlaneApp(
    camera: THREE.Camera,
    rect: CanvasRectLike,
    clientX: number,
    clientY: number,
): Point2DM | null {
    if (
        !Number.isFinite(clientX) ||
        !Number.isFinite(clientY) ||
        !Number.isFinite(rect.left) ||
        !Number.isFinite(rect.top) ||
        !Number.isFinite(rect.width) ||
        !Number.isFinite(rect.height) ||
        rect.width <= 0 ||
        rect.height <= 0
    ) {
        return null;
    }

    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    if (localX < 0 || localX > rect.width || localY < 0 || localY > rect.height) return null;

    const ndcX = (localX / rect.width) * 2 - 1;
    const ndcY = 1 - (localY / rect.height) * 2;

    try {
        camera.updateMatrixWorld();
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);
        const hit = raycaster.ray.intersectPlane(GROUND_PLANE, new THREE.Vector3());
        if (!hit) return null;
        if (!Number.isFinite(hit.x) || !Number.isFinite(hit.y) || !Number.isFinite(hit.z)) {
            return null;
        }
        return toMeasurementPoint(threeToApp({ x: hit.x, y: hit.y, z: hit.z }));
    } catch {
        return null;
    }
}

export interface PlanMarkerCamera {
    readonly top: number;
    readonly bottom: number;
    readonly zoom: number;
}

/**
 * Computes the marker mesh scale that keeps its diameter constant in CSS pixels
 * for the orthographic Plan camera. Returns null for invalid camera, zoom,
 * target diameter or viewport dimensions so callers can retain the previous scale.
 */
export function computePlanMarkerScale(
    camera: PlanMarkerCamera | null | undefined,
    viewportCssHeight: number,
    targetMarkerDiameterCssPx: number = MEASUREMENT_MARKER_TARGET_DIAMETER_CSS_PX,
): number | null {
    if (!camera) return null;
    if (!Number.isFinite(camera.top) || !Number.isFinite(camera.bottom) || !Number.isFinite(camera.zoom)) {
        return null;
    }
    if (!(camera.top > camera.bottom) || camera.zoom <= 0) return null;
    if (!Number.isFinite(viewportCssHeight) || viewportCssHeight <= 0) return null;
    if (!Number.isFinite(targetMarkerDiameterCssPx) || targetMarkerDiameterCssPx <= 0) return null;

    const visibleWorldHeight = (camera.top - camera.bottom) / camera.zoom;
    if (!Number.isFinite(visibleWorldHeight) || visibleWorldHeight <= 0) return null;

    const worldUnitsPerCssPixel = visibleWorldHeight / viewportCssHeight;
    const desiredWorldDiameter = targetMarkerDiameterCssPx * worldUnitsPerCssPixel;
    const scale = desiredWorldDiameter / MEASUREMENT_MARKER_GEOMETRY_DIAMETER_M;
    return Number.isFinite(scale) && scale > 0 ? scale : null;
}

/** Applies a presentation scale to measurement marker meshes without touching the line geometry. */
export function applyPlanMarkerScale(overlay: THREE.Group, scale: number): void {
    if (!Number.isFinite(scale) || scale <= 0) return;
    for (const child of overlay.children) {
        if (child.userData.isMeasurementMarker === true) {
            (child as THREE.Mesh).scale.setScalar(scale);
        }
    }
}

function createMarker(point: Point2DM): THREE.Mesh {
    const geometry = new THREE.SphereGeometry(MEASUREMENT_MARKER_RADIUS_M, 16, 12);
    const material = new THREE.MeshBasicMaterial({
        color: MEASUREMENT_COLOR,
        transparent: true,
        opacity: 1,
        depthTest: false,
        depthWrite: false,
    });
    const marker = new THREE.Mesh(geometry, material);
    const position = appToThree({ x: point.x, y: point.y, z: MEASUREMENT_VISUAL_OFFSET_M });
    marker.position.set(position.x, position.y, position.z);
    marker.renderOrder = 1000;
    marker.userData = { isMeasurement: true, isMeasurementMarker: true };
    return marker;
}

function createMeasurementLine(first: Point2DM, second: Point2DM): THREE.LineSegments {
    const a = appToThree({ x: first.x, y: first.y, z: MEASUREMENT_VISUAL_OFFSET_M });
    const b = appToThree({ x: second.x, y: second.y, z: MEASUREMENT_VISUAL_OFFSET_M });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute([a.x, a.y, a.z, b.x, b.y, b.z], 3),
    );
    const material = new THREE.LineBasicMaterial({
        color: MEASUREMENT_COLOR,
        transparent: true,
        opacity: 1,
        depthTest: false,
        depthWrite: false,
    });
    const line = new THREE.LineSegments(geometry, material);
    line.renderOrder = 999;
    line.userData = { isMeasurement: true };
    return line;
}

/**
 * Builds transient overlay geometry for the current measurement state.
 * The small visual elevation is presentation-only; measured points remain ground-plane 2D.
 */
export function buildMeasurementOverlay(state: MeasurementState): THREE.Group | null {
    if (state.status !== "awaiting-second" && state.status !== "completed") return null;

    const group = new THREE.Group();
    group.name = "Plan measurement";
    group.userData = { isMeasurement: true };
    group.add(createMarker(state.first));

    if (state.status === "completed") {
        group.add(createMarker(state.second));
        group.add(createMeasurementLine(state.first, state.second));
    }

    return group;
}

export interface MeasurementControllerOptions {
    readonly canvas: HTMLCanvasElement;
    readonly getCamera: () => THREE.Camera;
    readonly getViewMode: () => MeasurementMode;
    readonly addObject: (object: THREE.Object3D) => void;
    readonly removeObject: (object: THREE.Object3D) => void;
    readonly onChange: (state: MeasurementState) => void;
}

interface PointerCandidate {
    readonly pointerId: number;
    readonly startX: number;
    readonly startY: number;
    moved: boolean;
}

function isEscapeBlockedTarget(target: EventTarget | null): boolean {
    if (typeof Element === "undefined" || !(target instanceof Element)) return false;
    if (target.closest('input, textarea, select, dialog, [role="dialog"], [aria-modal="true"]')) {
        return true;
    }
    const editable = target.closest("[contenteditable]");
    if (editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false") {
        return true;
    }
    return false;
}

/**
 * Owns transient plan-measurement interaction state and pointer handling.
 * Listeners are attached once and removed on destroy; navigation remains handled by OrbitControls.
 */
export class MeasurementController {
    private readonly options: MeasurementControllerOptions;
    private readonly ownerDocument: Document;
    private state: MeasurementState = IDLE_MEASUREMENT_STATE;
    private overlay: THREE.Group | null = null;
    private appliedMarkerScale: number | null = null;
    private candidate: PointerCandidate | null = null;
    private readonly activePointers = new Set<number>();
    private isDestroyed = false;

    private readonly handlePointerDown = (event: PointerEvent): void => {
        if (this.isDestroyed) return;
        if (event.button !== 0) {
            // Secondary input (for example right-drag pan) cancels a pending primary click
            // without clearing the existing measurement or interfering with navigation.
            if (this.options.getViewMode() === "plan") this.candidate = null;
            return;
        }
        if (this.options.getViewMode() !== "plan") return;
        if (this.state.status !== "awaiting-first" && this.state.status !== "awaiting-second") return;

        if (this.activePointers.size > 0) {
            // A second pointer cancels the candidate click; it is a multi-pointer gesture.
            this.activePointers.add(event.pointerId);
            this.candidate = null;
            return;
        }

        this.activePointers.add(event.pointerId);
        this.candidate = {
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            moved: false,
        };
    };

    private readonly handlePointerMove = (event: PointerEvent): void => {
        const candidate = this.candidate;
        if (this.isDestroyed || !candidate || candidate.pointerId !== event.pointerId) return;
        if ((event.buttons & ~1) !== 0) {
            // Browsers report a secondary-button press while the primary button is held
            // as pointermove button bits (not pointerdown); cancel only the click candidate.
            this.candidate = null;
            return;
        }

        if (
            Math.hypot(event.clientX - candidate.startX, event.clientY - candidate.startY) >
            MEASUREMENT_DRAG_THRESHOLD_PX
        ) {
            candidate.moved = true;
        }
    };

    private readonly handlePointerUp = (event: PointerEvent): void => {
        if (this.isDestroyed) return;

        const wasTracked = this.activePointers.delete(event.pointerId);
        const candidate = this.candidate;
        if (!candidate || candidate.pointerId !== event.pointerId) {
            if (this.activePointers.size === 0) this.candidate = null;
            return;
        }

        this.candidate = null;
        if (!wasTracked || event.button !== 0 || candidate.moved) return;
        if (this.activePointers.size > 0) return;
        if (this.options.getViewMode() !== "plan") return;
        if (this.state.status !== "awaiting-first" && this.state.status !== "awaiting-second") return;

        const travel = Math.hypot(
            event.clientX - candidate.startX,
            event.clientY - candidate.startY,
        );
        if (travel > MEASUREMENT_DRAG_THRESHOLD_PX) return;

        const rect = this.options.canvas.getBoundingClientRect();
        const point = pointerToGroundPlaneApp(
            this.options.getCamera(),
            rect,
            event.clientX,
            event.clientY,
        );
        if (!point) return;

        this.setState(addMeasurementPoint(this.state, point));
    };

    private readonly handlePointerCancel = (event: PointerEvent): void => {
        this.activePointers.delete(event.pointerId);
        if (this.candidate?.pointerId === event.pointerId) this.candidate = null;
    };

    private readonly handlePointerLeave = (event: PointerEvent): void => {
        this.activePointers.delete(event.pointerId);
        if (this.candidate?.pointerId === event.pointerId) this.candidate = null;
    };

    private readonly handleWheel = (): void => {
        if (this.isDestroyed || this.options.getViewMode() !== "plan") return;
        // Wheel zoom during a held primary pointer cancels that click candidate only.
        this.candidate = null;
    };

    private readonly handleKeyDown = (event: KeyboardEvent): void => {
        if (this.isDestroyed || event.defaultPrevented) return;
        if (event.key !== "Escape" || event.ctrlKey || event.metaKey || event.altKey) return;
        if (event.isComposing === true) return;
        if (this.options.getViewMode() !== "plan") return;
        if (this.state.status !== "awaiting-first" && this.state.status !== "awaiting-second") return;
        if (isEscapeBlockedTarget(event.target)) return;
        if (this.ownerDocument.querySelector('dialog[open], [aria-modal="true"]')) return;
        this.cancel();
    };

    constructor(options: MeasurementControllerOptions) {
        this.options = options;
        this.ownerDocument = options.canvas.ownerDocument;
        options.canvas.addEventListener("pointerdown", this.handlePointerDown);
        options.canvas.addEventListener("pointermove", this.handlePointerMove);
        options.canvas.addEventListener("pointerup", this.handlePointerUp);
        options.canvas.addEventListener("pointercancel", this.handlePointerCancel);
        options.canvas.addEventListener("pointerleave", this.handlePointerLeave);
        options.canvas.addEventListener("wheel", this.handleWheel, { passive: true });
        this.ownerDocument.addEventListener("keydown", this.handleKeyDown);
    }

    public getState(): MeasurementState {
        return cloneMeasurementState(this.state);
    }

    /** Starts a fresh measurement. Rejected outside Plan mode. */
    public begin(): boolean {
        if (this.isDestroyed || this.options.getViewMode() !== "plan") return false;
        this.clearPendingPointer();
        this.setState(beginMeasurementState());
        return true;
    }

    /** Cancels an armed measurement without affecting the camera or completed states. */
    public cancel(): boolean {
        if (this.isDestroyed || this.options.getViewMode() !== "plan") return false;
        if (this.state.status !== "awaiting-first" && this.state.status !== "awaiting-second") {
            return false;
        }
        this.clearPendingPointer();
        this.setState(IDLE_MEASUREMENT_STATE);
        return true;
    }

    /** Removes completed or incomplete measurement state and its overlay. */
    public clear(): void {
        if (this.isDestroyed) return;
        if (this.state.status === "idle" && !this.overlay) return;
        this.clearPendingPointer();
        this.setState(IDLE_MEASUREMENT_STATE);
    }

    /** Keeps marker diameter constant in CSS pixels for the orthographic Plan camera. */
    public updatePlanMarkerScale(
        camera: PlanMarkerCamera | null | undefined,
        viewportCssHeight: number,
    ): void {
        if (this.isDestroyed || !this.overlay || this.options.getViewMode() !== "plan") return;
        const scale = computePlanMarkerScale(camera, viewportCssHeight);
        if (scale === null || scale === this.appliedMarkerScale) return;
        this.appliedMarkerScale = scale;
        applyPlanMarkerScale(this.overlay, scale);
    }

    /** Clears any measurement when the viewport leaves plan mode. */
    public handleViewModeChange(mode: MeasurementMode): void {
        if (mode !== "plan") this.clear();
    }

    public destroy(): void {
        if (this.isDestroyed) return;
        this.isDestroyed = true;
        this.options.canvas.removeEventListener("pointerdown", this.handlePointerDown);
        this.options.canvas.removeEventListener("pointermove", this.handlePointerMove);
        this.options.canvas.removeEventListener("pointerup", this.handlePointerUp);
        this.options.canvas.removeEventListener("pointercancel", this.handlePointerCancel);
        this.options.canvas.removeEventListener("pointerleave", this.handlePointerLeave);
        this.options.canvas.removeEventListener("wheel", this.handleWheel);
        this.ownerDocument.removeEventListener("keydown", this.handleKeyDown);
        this.clearPendingPointer();
        this.removeOverlay();
        this.state = IDLE_MEASUREMENT_STATE;
    }

    private clearPendingPointer(): void {
        this.candidate = null;
        this.activePointers.clear();
    }

    private setState(state: MeasurementState): void {
        this.state = state;
        this.updateOverlay();
        this.options.onChange(cloneMeasurementState(state));
    }

    private updateOverlay(): void {
        this.removeOverlay();
        const overlay = buildMeasurementOverlay(this.state);
        if (!overlay || this.options.getViewMode() !== "plan") return;
        this.overlay = overlay;
        this.appliedMarkerScale = null;
        this.options.addObject(overlay);
        const rect = this.options.canvas.getBoundingClientRect();
        this.updatePlanMarkerScale(this.options.getCamera() as THREE.OrthographicCamera, rect.height);
    }

    private removeOverlay(): void {
        if (!this.overlay) return;
        const overlay = this.overlay;
        this.overlay = null;
        this.appliedMarkerScale = null;
        this.options.removeObject(overlay);
    }
}
