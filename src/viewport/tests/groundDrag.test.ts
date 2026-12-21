import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { GroundDragController } from "../groundDrag";

function setup() {
    const canvas = document.createElement("canvas");
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 100 }) as DOMRect;
    // 100 x 100 px over 100 x 100 m, looking straight down with north up.
    const camera = new THREE.OrthographicCamera(-50, 50, 50, -50, 0.1, 200);
    camera.up.set(0, 0, -1);
    camera.position.set(0, 100, 0);
    camera.lookAt(0, 0, 0);
    const controls = {
        mouseButtons: { LEFT: THREE.MOUSE.PAN as THREE.MOUSE | null, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN },
        touches: { ONE: THREE.TOUCH.PAN as THREE.TOUCH | null, TWO: THREE.TOUCH.DOLLY_PAN },
    };
    const handler = { onStart: vi.fn(), onMove: vi.fn(), onEnd: vi.fn() };
    const drag = new GroundDragController({ canvas, getCamera: () => camera, controls });
    const send = (type: string, clientX: number, clientY: number, pointerId = 1, button = 0): void => {
        canvas.dispatchEvent(new PointerEvent(type, { clientX, clientY, pointerId, button }));
    };
    canvas.setPointerCapture = vi.fn();
    return { drag, controls, handler, send };
}

describe("ground drag", () => {
    it("reports ground positions in metres, then restores panning", () => {
        const { drag, controls, handler, send } = setup();
        send("pointerdown", 50, 50);
        expect(handler.onStart).not.toHaveBeenCalled();
        send("pointerup", 50, 50);

        drag.setHandler(handler);
        expect(controls.mouseButtons.LEFT).toBeNull();
        expect(controls.touches.ONE).toBeNull();
        expect(controls.mouseButtons.RIGHT).toBe(THREE.MOUSE.PAN);
        send("pointerdown", 50, 50);
        send("pointermove", 60, 30);
        const moved = handler.onMove.mock.calls[0]?.[0];
        expect(moved.x).toBeCloseTo(10);
        expect(moved.y).toBeCloseTo(20);
        send("pointerup", 60, 30);
        expect(handler.onEnd).toHaveBeenCalledTimes(1);
        send("pointermove", 70, 30);
        expect(handler.onMove).toHaveBeenCalledTimes(1);

        drag.setHandler(null);
        expect(controls.mouseButtons.LEFT).toBe(THREE.MOUSE.PAN);
        expect(controls.touches.ONE).toBe(THREE.TOUCH.PAN);
    });

    it("ends the drag on a second pointer and ignores the right button", () => {
        const { drag, handler, send } = setup();
        drag.setHandler(handler);
        send("pointerdown", 50, 50, 1, 2);
        expect(handler.onStart).not.toHaveBeenCalled();
        send("pointerup", 50, 50, 1, 2);
        send("pointerdown", 50, 50, 1);
        send("pointerdown", 60, 60, 2);
        expect(handler.onEnd).toHaveBeenCalledTimes(1);
        send("pointermove", 70, 70, 1);
        expect(handler.onMove).not.toHaveBeenCalled();
    });

    it("stops listening after destroy", () => {
        const { drag, controls, handler, send } = setup();
        drag.setHandler(handler);
        drag.destroy();
        send("pointerdown", 50, 50);
        expect(handler.onStart).not.toHaveBeenCalled();
        expect(controls.mouseButtons.LEFT).toBe(THREE.MOUSE.PAN);
    });
});
