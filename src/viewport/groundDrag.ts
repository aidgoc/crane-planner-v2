import type * as THREE from "three";
import type { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { Point2DM } from "../scene/units";
import { pointerToGroundPlaneApp } from "./measurement";

/** Receives pointer positions on the ground plane, in application metres. */
export interface GroundDragHandler {
    onStart(point: Point2DM): void;
    onMove(point: Point2DM): void;
    onEnd(): void;
}

export interface GroundDragOptions {
    readonly canvas: HTMLElement;
    readonly getCamera: () => THREE.Camera;
    readonly controls: Pick<OrbitControls, "mouseButtons" | "touches">;
}

/** While a handler is set, a left or one-finger drag goes to it instead of panning the plan. */
export class GroundDragController {
    private handler: GroundDragHandler | null = null;
    private activePointerId: number | null = null;
    private readonly pointers = new Set<number>();
    private saved: { left: OrbitControls["mouseButtons"]["LEFT"]; one: OrbitControls["touches"]["ONE"] } | null = null;

    constructor(private readonly options: GroundDragOptions) {
        options.canvas.addEventListener("pointerdown", this.handleDown);
        options.canvas.addEventListener("pointermove", this.handleMove);
        options.canvas.addEventListener("pointerup", this.handleEnd);
        options.canvas.addEventListener("pointercancel", this.handleEnd);
    }

    setHandler(handler: GroundDragHandler | null): void {
        this.endDrag();
        this.pointers.clear();
        this.handler = handler;
        const { controls, canvas } = this.options;
        if (handler && !this.saved) {
            this.saved = { left: controls.mouseButtons.LEFT, one: controls.touches.ONE };
            controls.mouseButtons.LEFT = null;
            controls.touches.ONE = null;
        } else if (!handler && this.saved) {
            controls.mouseButtons.LEFT = this.saved.left;
            controls.touches.ONE = this.saved.one;
            this.saved = null;
        }
        canvas.style.cursor = handler ? "move" : "";
    }

    destroy(): void {
        this.setHandler(null);
        const { canvas } = this.options;
        canvas.removeEventListener("pointerdown", this.handleDown);
        canvas.removeEventListener("pointermove", this.handleMove);
        canvas.removeEventListener("pointerup", this.handleEnd);
        canvas.removeEventListener("pointercancel", this.handleEnd);
    }

    private groundPoint(event: PointerEvent): Point2DM | null {
        return pointerToGroundPlaneApp(this.options.getCamera(), this.options.canvas.getBoundingClientRect(), event.clientX, event.clientY);
    }

    private readonly handleDown = (event: PointerEvent): void => {
        if (!this.handler) return;
        this.pointers.add(event.pointerId);
        if (this.pointers.size > 1) {
            this.endDrag();
            return;
        }
        if (event.button !== 0) return;
        const point = this.groundPoint(event);
        if (!point) return;
        this.activePointerId = event.pointerId;
        this.options.canvas.setPointerCapture?.(event.pointerId);
        this.handler.onStart(point);
    };

    private readonly handleMove = (event: PointerEvent): void => {
        if (!this.handler || event.pointerId !== this.activePointerId) return;
        const point = this.groundPoint(event);
        if (point) this.handler.onMove(point);
    };

    private readonly handleEnd = (event: PointerEvent): void => {
        this.pointers.delete(event.pointerId);
        if (event.pointerId === this.activePointerId) this.endDrag();
    };

    private endDrag(): void {
        if (this.activePointerId === null) return;
        this.activePointerId = null;
        this.handler?.onEnd();
    }
}
