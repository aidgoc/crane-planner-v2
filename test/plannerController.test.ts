import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GroundDragHandler } from "../src/viewport/groundDrag";
import * as THREE from "three";
import { createAppShellMarkup } from "../src/app/app-shell";
import { createPlannerController, describePick, type PlannerController } from "../src/app/plannerController";
import { loadTowerCatalogue } from "../src/tower/catalogue";
import { TWO_FALL_RULE_TEXT } from "../src/tower/modelRules";
import { evaluatePick } from "../src/tower/pick";
import type { LiftLoad } from "../src/tower/liftLoad";
import { createSceneStore, type SceneStore } from "../src/scene/sceneStore";
import {
    addMeasurementPoint,
    IDLE_MEASUREMENT_STATE,
    MeasurementController,
    type MeasurementState,
} from "../src/viewport/measurement";
import { configurePlanCamera } from "../src/viewport/planCamera";

const sampleDxf = readFileSync(resolve(process.cwd(), "data/sample-site/sample-site.dxf"), "utf8");
const ISSUE_COMMENT_ATTRIBUTION =
    "Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests";
const ISSUE_COMMENT_URL =
    "https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812";

class FakeViewport {
    readonly objects: THREE.Object3D[] = [];
    private mode: "3d" | "plan" = "3d";
    private measurement: MeasurementState = IDLE_MEASUREMENT_STATE;
    private readonly measurementListeners = new Set<(state: MeasurementState) => void>();
    private readonly viewModeListeners = new Set<(mode: "3d" | "plan") => void>();

    addObject(object: THREE.Object3D): void { this.objects.push(object); }
    removeObject(object: THREE.Object3D): void { const index = this.objects.indexOf(object); if (index >= 0) this.objects.splice(index, 1); }
    frameBounds(): void { this.clearMeasurement(); }
    removeReferenceObject(): void { }
    getViewMode(): "3d" | "plan" { return this.mode; }
    setViewMode(mode: "3d" | "plan"): void {
        if (mode === this.mode) return;
        this.mode = mode;
        if (mode === "3d") this.clearMeasurement();
        for (const listener of [...this.viewModeListeners]) listener(mode);
    }
    groundDrag: GroundDragHandler | null = null;
    setGroundDrag(handler: GroundDragHandler | null): void { this.groundDrag = handler; }
    getMeasurement(): MeasurementState { return this.measurement; }
    beginMeasurement(): boolean {
        if (this.mode !== "plan") return false;
        this.setMeasurement({ status: "awaiting-first" });
        return true;
    }
    clearMeasurement(): void {
        if (this.measurement.status === "idle") return;
        this.setMeasurement(IDLE_MEASUREMENT_STATE);
    }
    onMeasurementChange(listener: (state: MeasurementState) => void): () => void {
        this.measurementListeners.add(listener);
        return () => { this.measurementListeners.delete(listener); };
    }
    onViewModeChange(listener: (mode: "3d" | "plan") => void): () => void {
        this.viewModeListeners.add(listener);
        return () => { this.viewModeListeners.delete(listener); };
    }
    placeMeasurementPoint(x: number, y: number): void {
        if (this.mode !== "plan") return;
        this.setMeasurement(addMeasurementPoint(this.measurement, { x, y }));
    }
    private setMeasurement(state: MeasurementState): void {
        this.measurement = state;
        for (const listener of [...this.measurementListeners]) listener(state);
    }
}

class MeasurementBackedViewport {
    readonly objects: THREE.Object3D[] = [];
    readonly canvas: HTMLCanvasElement;
    private mode: "3d" | "plan" = "3d";
    private readonly controller: MeasurementController;
    private readonly measurementListeners = new Set<(state: MeasurementState) => void>();
    private readonly viewModeListeners = new Set<(mode: "3d" | "plan") => void>();

    constructor() {
        this.canvas = document.createElement("canvas");
        vi.spyOn(this.canvas, "getBoundingClientRect").mockReturnValue({
            x: 100,
            y: 50,
            left: 100,
            top: 50,
            width: 800,
            height: 400,
            right: 900,
            bottom: 450,
            toJSON: () => ({}),
        } as DOMRect);
        const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
        configurePlanCamera(
            camera,
            { min: { x: 0, y: 0, z: 0 }, max: { x: 20, y: 10, z: 0 } },
            2,
        );
        this.controller = new MeasurementController({
            canvas: this.canvas,
            getCamera: () => camera,
            getViewMode: () => this.mode,
            addObject: (object) => this.addObject(object),
            removeObject: (object) => this.removeObject(object),
            onChange: (state) => {
                for (const listener of [...this.measurementListeners]) listener(state);
            },
        });
        measurementControllers.push(this.controller);
    }

    addObject(object: THREE.Object3D): void {
        this.objects.push(object);
    }

    removeObject(object: THREE.Object3D): void {
        const index = this.objects.indexOf(object);
        if (index >= 0) this.objects.splice(index, 1);
    }

    frameBounds(): void {
        this.clearMeasurement();
    }

    removeReferenceObject(): void { }

    getViewMode(): "3d" | "plan" {
        return this.mode;
    }

    setViewMode(mode: "3d" | "plan"): void {
        if (mode === this.mode) return;
        this.mode = mode;
        this.controller.handleViewModeChange(mode);
        for (const listener of [...this.viewModeListeners]) listener(mode);
    }

    getMeasurement(): MeasurementState {
        return this.controller.getState();
    }

    beginMeasurement(): boolean {
        return this.controller.begin();
    }

    clearMeasurement(): void {
        this.controller.clear();
    }

    onMeasurementChange(listener: (state: MeasurementState) => void): () => void {
        this.measurementListeners.add(listener);
        return () => {
            this.measurementListeners.delete(listener);
        };
    }

    onViewModeChange(listener: (mode: "3d" | "plan") => void): () => void {
        this.viewModeListeners.add(listener);
        return () => {
            this.viewModeListeners.delete(listener);
        };
    }

    click(clientX: number, clientY: number): void {
        for (const type of ["pointerdown", "pointerup"]) {
            const event = new MouseEvent(type, {
                bubbles: true,
                cancelable: true,
                clientX,
                clientY,
                button: 0,
            });
            Object.defineProperty(event, "pointerId", { value: 1 });
            Object.defineProperty(event, "pointerType", { value: "mouse" });
            this.canvas.dispatchEvent(event);
        }
    }

    destroy(): void {
        this.controller.destroy();
    }
}

const measurementControllers: MeasurementController[] = [];

afterEach(() => {
    while (measurementControllers.length > 0) {
        measurementControllers.pop()?.destroy();
    }
});

function setup(store?: SceneStore): FakeViewport {
    document.body.innerHTML = createAppShellMarkup();
    const root = document.querySelector<HTMLElement>("#app") ?? document.body;
    const viewport = new FakeViewport();
    createPlannerController({ root, viewport, ...(store ? { store } : {}) });
    return viewport;
}

function setupWithController(store?: SceneStore): {
    readonly viewport: FakeViewport;
    readonly controller: PlannerController;
} {
    document.body.innerHTML = createAppShellMarkup();
    const root = document.querySelector<HTMLElement>("#app") ?? document.body;
    const viewport = new FakeViewport();
    const controller = createPlannerController({ root, viewport, ...(store ? { store } : {}) });
    return { viewport, controller };
}

function setupMeasurementBacked(): MeasurementBackedViewport {
    document.body.innerHTML = createAppShellMarkup();
    const root = document.querySelector<HTMLElement>("#app") ?? document.body;
    const viewport = new MeasurementBackedViewport();
    createPlannerController({ root, viewport });
    return viewport;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function field(selector: string): HTMLInputElement {
    const element = document.querySelector<HTMLInputElement>(selector);
    if (!element) throw new Error(`Field missing: ${selector}`);
    return element;
}

function element<T extends Element>(selector: string): T {
    const found = document.querySelector<T>(selector);
    if (!found) throw new Error(`Element missing: ${selector}`);
    return found;
}

function enter(selector: string, value: string): void {
    const input = field(selector);
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
}

function openFile(name: string, content: string | Promise<string>): void {
    const input = field("#dxf-file");
    const file = new File([], name);
    Object.defineProperty(file, "text", { value: () => Promise.resolve(content) });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    input.dispatchEvent(new Event("change"));
}

function rowStatus(title: string): string | undefined {
    const rows = [...document.querySelectorAll<HTMLElement>(".check-row")];
    return rows.find((row) => row.querySelector(".check-title")?.textContent?.includes(title))?.dataset.status;
}

describe("planner controller", () => {
    beforeEach(() => { document.body.innerHTML = ""; });

    it("loads the sample site and shows a cited pick result with the school", () => {
        const viewport = setup();
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        expect(document.querySelector("#site-details")?.textContent).toContain("90 × 72 m");
        expect(document.querySelector("#site-details")?.textContent).toContain("SCHOOL");
        expect(document.querySelector("#results")?.textContent).toContain("PASS");
        expect(document.querySelector("#results")?.textContent).toContain("TOWER A");
        expect(viewport.objects).toHaveLength(2);
    });

    it("passes every check on the low-rise sample except height, which needs review, and fails when the load is too heavy", () => {
        setup();
        field("#load-low-rise").click();
        expect(document.querySelector("#header-project-name")?.textContent).toBe("DGOC low-rise sample site (synthetic)");
        const statuses = [...document.querySelectorAll<HTMLElement>(".check-row")].map((row) => [
            row.querySelector(".check-title")?.textContent,
            row.dataset.status,
        ]);
        expect(statuses).toEqual([
            ["Load against crane capacity", "PASS"],
            ["Mast inside plot", "PASS"],
            ["Mast clear of building footprints", "PASS"],
            ["Oversail: plot boundary", "PASS"],
            ["Oversail: NEIGHBOUR - CLINIC  9.0 m  (NO OVERSAIL)", "PASS"],
            ["Oversail: NEIGHBOUR - HOUSES  7.0 m", "PASS"],
            ["Power line 1", "PASS"],
            ["Road clearance", "PASS"],
            ["No-go zone: NO-GO: BOREWELL", "PASS"],
            ["Height clearance", "REVIEW"],
        ]);
        // HAND CHECK: distances are worked out in data/low-rise-site/README.md.
        const text = document.querySelector("#results")?.textContent ?? "";
        for (const distance of ["6.00 m to spare", "14.00 m", "12.00 m", "22.00 m", "10.52 m", "clears the road by 10.00 m"]) expect(text).toContain(distance);
        expect(document.querySelector("#site-details")?.textContent).not.toContain("height unknown");
        enter("#load-t", "4");
        expect(rowStatus("Load against crane capacity")).toBe("FAIL");
    });

    it("checks the payload alone or the total suspended load, as chosen", () => {
        const viewport = setup();
        const results = (): string => element("#results").textContent ?? "";
        const mode = element<HTMLSelectElement>("#load-mode");
        const setMode = (value: string): void => { mode.value = value; mode.dispatchEvent(new Event("change")); };
        field("#load-low-rise").click();
        expect(element<HTMLElement>("#suspended-fields").hidden).toBe(true);
        expect(results()).toContain("2 t load against 3.90 t capacity");
        expect(results()).toContain("Payload only: 2 t. Rigging and hook block are not included");

        setMode("total_suspended");
        expect(element<HTMLElement>("#suspended-fields").hidden).toBe(false);
        expect(field("#rigging-t").value).toBe("");
        expect(element("#result-message").textContent).toBe("Enter the rigging mass (0 if none).");
        expect(results()).toBe("");
        enter("#rigging-t", "1.5");
        expect(element("#result-message").textContent).toBe("Enter the hook block mass (0 if none).");
        enter("#hook-block-t", "0.3");
        // HAND CHECK: 2 + 1.5 + 0.3 = 3.8 t; 3.8 / 3.90 = 97.4%.
        expect(results()).toContain("3.8 t load against 3.90 t capacity: 97.4% used.");
        expect(results()).toContain("payload 2 t + rigging 1.5 t + hook block 0.3 t = 3.8 t");
        expect(rowStatus("Load against crane capacity")).toBe("PASS");
        enter("#hook-block-t", "0.5");
        expect(rowStatus("Load against crane capacity")).toBe("FAIL");
        // Rushikesh's #31 case: 3.9000000004 t is over 3.90 t, though it displays as 3.9 t.
        enter("#rigging-t", "1.9000000004");
        enter("#hook-block-t", "0");
        expect(rowStatus("Load against crane capacity")).toBe("FAIL");
        enter("#rigging-t", "1.5");
        enter("#hook-block-t", "-0.5");
        expect(element("#result-message").textContent).toBe("Enter a hook block mass of 0 t or more.");
        expect(viewport.objects).toHaveLength(1);

        setMode("payload_only");
        expect(results()).toContain("2 t load against 3.90 t capacity");
        field("#load-sample").click();
        setMode("total_suspended");
        expect(field("#rigging-t").value).toBe("");
        field("#load-low-rise").click();
        expect(mode.value).toBe("payload_only");
        expect(element<HTMLElement>("#suspended-fields").hidden).toBe(true);
    });

    it("opens the tower report for the current result, and only then", () => {
        const viewport = setup();
        const write = vi.fn();
        const open = vi.spyOn(window, "open").mockReturnValue({ document: { open: vi.fn(), write, close: vi.fn() } } as unknown as Window);
        const controls = element<HTMLElement>("#report-controls");
        const button = element<HTMLButtonElement>("#open-report");
        const error = element<HTMLElement>("#report-error");
        expect(controls.hidden).toBe(true);
        field("#load-low-rise").click();
        expect(controls.hidden).toBe(false);
        button.click();
        expect(error.textContent).toBe("Enter who prepared the report.");
        expect(open).not.toHaveBeenCalled();

        field("#report-author").value = "Test Author";
        enter("#mast-x", "41");

        const crane = element<HTMLSelectElement>("#crane-select");
        crane.value = "potain-mc-85a";
        crane.dispatchEvent(new Event("change", { bubbles: true }));
        const reeving = element<HTMLSelectElement>("#reeving-select");
        reeving.value = "2-fall";
        reeving.dispatchEvent(new Event("change", { bubbles: true }));

        button.click();
        expect(error.hidden).toBe(true);
        const html = String(write.mock.calls[0]?.[0]);
        for (const text of ["Test Author", "DGOC low-rise sample site (synthetic)", "X 41 m east", "Payload only: 2 t", "2-fall", "derived 2-fall", "INDICATIVE", "3.90 t"]) {
            expect(html).toContain(text);
        }

        open.mockReturnValue(null);
        button.click();
        expect(error.textContent).toContain("Allow pop-ups");
        enter("#load-t", "");
        expect(controls.hidden).toBe(true);
        enter("#load-t", "2");
        element<HTMLButtonElement>('[data-planner-mode="mobile"]').click();
        expect(controls.hidden).toBe(true);
        expect(viewport.objects.length).toBeGreaterThan(0);
        open.mockRestore();
    });

    it("labels the reeving selector accessibly and preserves the visible label", () => {
        setup();
        const reeving = element<HTMLSelectElement>("#reeving-select");
        expect(reeving.getAttribute("aria-label")).toBe("Reeving");
        expect(reeving.getAttribute("aria-describedby")).toBe("reeving-note");
        expect(reeving.closest("label")?.textContent).toContain("Reeving");
        expect(reeving.disabled).toBe(false);
        expect(element<HTMLOptionElement>('option[value="2-fall"]').textContent).toBe(
            "2-fall (calculated, INDICATIVE)",
        );
        expect(element("#reeving-note").textContent).not.toMatch(/Issue #33/i);
    });

    it("restores 2-fall only for Issue #33 models and recalculates through the controller", () => {
        const { controller } = setupWithController();
        field("#load-low-rise").click();

        const crane = element<HTMLSelectElement>("#crane-select");
        for (const craneId of ["potain-mc-85a", "potain-mci85-a-b"] as const) {
            crane.value = craneId;
            crane.dispatchEvent(new Event("change", { bubbles: true }));
            expect(controller.restoreTowerReeving("2-fall")).toBe("2-fall");
            expect(element<HTMLSelectElement>("#reeving-select").value).toBe("2-fall");
            expect(element("#results").textContent).toContain("Derived 2-fall capacity");
        }

        crane.value = "potain-mct-88";
        crane.dispatchEvent(new Event("change", { bubbles: true }));
        expect(controller.restoreTowerReeving("2-fall")).toBe("4-fall");
        expect(element<HTMLSelectElement>("#reeving-select").value).toBe("4-fall");
        expect(element<HTMLOptionElement>('option[value="2-fall"]').disabled).toBe(true);
        expect(element("#results").textContent).toContain("published 4-fall chart value");

        for (const invalid of [undefined, null, "3-fall", "", 2]) {
            expect(controller.restoreTowerReeving(invalid)).toBe("4-fall");
            expect(element<HTMLSelectElement>("#reeving-select").value).toBe("4-fall");
        }
    });

    it("does not retain 2-fall when switching to an unsupported crane and reports the 4-fall fallback", () => {
        setup();
        field("#load-low-rise").click();

        const crane = element<HTMLSelectElement>("#crane-select");
        crane.value = "potain-mc-85a";
        crane.dispatchEvent(new Event("change", { bubbles: true }));
        const reeving = element<HTMLSelectElement>("#reeving-select");
        reeving.value = "2-fall";
        reeving.dispatchEvent(new Event("change", { bubbles: true }));
        expect(element("#results").textContent).toContain("2.50 t capacity");

        crane.value = "potain-mct-88";
        crane.dispatchEvent(new Event("change", { bubbles: true }));
        expect(reeving.value).toBe("4-fall");
        expect(reeving.disabled).toBe(false);
        expect(element<HTMLOptionElement>('option[value="2-fall"]').disabled).toBe(true);
        expect(element<HTMLElement>("#reeving-note").textContent).toContain("unsupported");
        expect(element<HTMLElement>("#reeving-note").textContent).not.toMatch(/Issue #33/i);
        expect(element("#results").textContent).toContain("3.90 t capacity");
        expect(element("#results").textContent).toContain("published 4-fall chart value");
    });

    it("moves the crane, its rings and the results while dragging on the plan", () => {
        const viewport = setup();
        const ringX = (): number | undefined => viewport.objects
            .find((object) => object.name === "Schematic crane")?.children
            .find((child) => child.userData.kind === "ring-max-hook")?.position.x;
        const button = element<HTMLButtonElement>("#move-crane");
        field("#load-low-rise").click();
        expect(button.disabled).toBe(true);
        element<HTMLButtonElement>('[data-view-mode="plan"]').click();
        expect(button.disabled).toBe(false);
        button.click();
        expect(button.getAttribute("aria-pressed")).toBe("true");
        expect(ringX()).toBe(40);

        // HAND CHECK: the grab point is not the mast, so only the 10 m the pointer moves counts.
        viewport.groundDrag?.onStart({ x: 3, y: 5 });
        viewport.groundDrag?.onMove({ x: 13.04, y: 5 });
        expect(field("#mast-x").value).toBe("50");
        expect(field("#mast-y").value).toBe("36");
        expect(ringX()).toBe(50);
        // East plot edge x = 80: 80 - 50 = 30 m, so a 30 m jib has nothing to spare. Clinic at x = 84: 4 m.
        expect(element("#results").textContent).toContain("0.00 m to spare");
        expect(element("#results").textContent).toContain("by 4.00 m");
        viewport.groundDrag?.onMove({ x: 23, y: 5 });
        expect(rowStatus("Oversail: plot boundary")).toBe("REVIEW");
        expect(rowStatus("NEIGHBOUR - CLINIC")).toBe("FAIL");
        viewport.groundDrag?.onEnd();

        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
        expect(button.getAttribute("aria-pressed")).toBe("false");
        expect(viewport.groundDrag).toBeNull();
    });

    it("stops moving the crane when measuring, changing view or changing mode", () => {
        const viewport = setup();
        field("#load-low-rise").click();
        const plan = element<HTMLButtonElement>('[data-view-mode="plan"]');
        for (const other of ["#measure-distance", '[data-view-mode="3d"]', '[data-planner-mode="mobile"]']) {
            element<HTMLButtonElement>('[data-planner-mode="tower"]').click();
            plan.click();
            element<HTMLButtonElement>("#move-crane").click();
            expect(viewport.groundDrag).not.toBeNull();
            element<HTMLButtonElement>(other).click();
            expect(viewport.groundDrag).toBeNull();
        }
    });

    it("lists the rings with catalogue radii and marks the base ring INDICATIVE", () => {
        setup();
        field("#load-low-rise").click();
        const legend = [...document.querySelectorAll(".ring-legend li")].map((item) => item.textContent);
        expect(legend).toHaveLength(4);
        expect(legend[0]).toBe("Maximum hook radius: 30 m");
        expect(legend[1]).toBe("Minimum hook radius: 2.7 m");
        expect(legend[2]).toBe("Counter-jib radius: 13.7 m");
        expect(legend[3]).toContain("INDICATIVE");
        const cranes = element<HTMLSelectElement>("#crane-select");
        cranes.value = "jaso-j438pa-2r-td-213";
        cranes.dispatchEvent(new Event("change"));
        expect(document.querySelector(".ring-legend")).toBeNull();
        expect(element("#results").textContent).toContain("does not draw luffing cranes");
    });

    it("clears the high-rise mobile example when the low-rise sample loads", () => {
        setup();
        field("#load-sample").click();
        expect(field("#mobile-x").value).toBe("10");
        field("#load-low-rise").click();
        expect(field("#mobile-x").value).toBe("");
        expect(field("#height-clearance-m").value).toBe("5");
    });

    it("recalculates, clears stale result and crane when a required load is empty", () => {
        const viewport = setup();
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        const load = document.querySelector<HTMLInputElement>("#load-t");
        if (!load) throw new Error("load input missing");
        load.value = "4"; load.dispatchEvent(new Event("input", { bubbles: true }));
        const radius = document.querySelector<HTMLInputElement>("#radius-m");
        if (!radius) throw new Error("radius input missing");
        radius.value = "30"; radius.dispatchEvent(new Event("input", { bubbles: true }));
        expect(document.querySelector("#results")?.textContent).toContain("FAIL");
        expect(document.querySelector("#results")?.textContent).toContain("160");
        expect(document.querySelector("#results")?.textContent).toContain("2.50");
        load.value = ""; load.dispatchEvent(new Event("input", { bubbles: true }));
        expect(document.querySelector("#results")?.textContent).toBe("");
        expect(document.querySelector("#result-message")?.textContent).toBe("Enter the payload.");
        expect(viewport.objects).toHaveLength(1);
    });

    it("preserves the current site after a failed DXF import", async () => {
        const viewport = setup();
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        const oldSite = viewport.objects[0];
        const file = document.querySelector<HTMLInputElement>("#dxf-file");
        if (!file) throw new Error("DXF input missing");
        const badFile = new File(["not a DXF"], "bad.dxf");
        Object.defineProperty(file, "files", { configurable: true, value: [badFile] });
        file.dispatchEvent(new Event("change"));
        await settle();
        expect(document.querySelector("#site-error")?.textContent).toBeTruthy();
        expect(viewport.objects).toHaveLength(2);
        expect(viewport.objects[0]).toBe(oldSite);
    });

    it("clears sample picks when a user DXF loads", async () => {
        const viewport = setup();
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        const fileInput = document.querySelector<HTMLInputElement>("#dxf-file");
        if (!fileInput) throw new Error("DXF input missing");
        const file = new File([sampleDxf], "user-site.dxf");
        Object.defineProperty(fileInput, "files", { configurable: true, value: [file] });
        fileInput.dispatchEvent(new Event("change"));
        await settle();
        expect(document.querySelector<HTMLInputElement>("#mast-x")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#mast-y")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#load-t")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#radius-m")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#wind-kmh")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#clearance-m")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#height-clearance-m")?.value).toBe("");
        expect(document.querySelector<HTMLInputElement>("#tie-in-spacing-m")?.value).toBe("");
        expect(viewport.objects.filter((object) => object.name === "Site")).toHaveLength(1);
    });

    it("renders DXF labels as text rather than HTML", async () => {
        const viewport = setup();
        const fileInput = document.querySelector<HTMLInputElement>("#dxf-file");
        if (!fileInput) throw new Error("DXF input missing");
        const hostileDxf = sampleDxf.replace("NEIGHBOUR - SCHOOL  12.0 m  (NO OVERSAIL)", "<img src=x onerror=1>");
        const hostileFile = new File([hostileDxf], "hostile.dxf");
        Object.defineProperty(fileInput, "files", { configurable: true, value: [hostileFile] });
        fileInput.dispatchEvent(new Event("change"));
        await settle();
        const details = document.querySelector("#site-details");
        expect(details?.querySelector("img")).toBeNull();
        expect(details?.textContent).toContain("<img src=x onerror=1>");
        expect(viewport.objects).toHaveLength(1);
    });

    it("shows unsupported crane status and replaces the prior site on another load", () => {
        const viewport = setup();
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        const crane = document.querySelector<HTMLSelectElement>("#crane-select");
        if (!crane) throw new Error("crane selector missing");
        crane.value = "jaso-j438pa-2r-td-213";
        crane.dispatchEvent(new Event("change", { bubbles: true }));
        expect(document.querySelector("#results")?.textContent).toContain("UNSUPPORTED");
        document.querySelector<HTMLButtonElement>("#load-sample")?.click();
        expect(viewport.objects.filter((object) => object.name === "Site")).toHaveLength(1);
    });

    it("shows each check with its own status and the disclaimer, with no overall verdict", () => {
        setup();
        field("#load-sample").click();
        expect(rowStatus("Load against crane capacity")).toBe("PASS");
        expect(rowStatus("SCHOOL")).toBe("FAIL");
        expect(rowStatus("Power line")).toBe("PASS");
        // HAND CHECK (T9): 75 m building + 5 m INDICATIVE clearance = 80 m required; MCT 88 hook 43.1 m => FAIL.
        expect(rowStatus("Height clearance")).toBe("FAIL");
        const results = document.querySelector("#results")?.textContent ?? "";
        expect(results).toContain("Planning aid, not a certified lift plan.");
        expect(results).toContain("schematic");
        expect(results).toContain("page 4");
        expect(results).toContain("INDICATIVE");
        expect(results.toLowerCase()).not.toContain("safe");
    });

    it.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "renders Issue #33 comment provenance and recalculates panel 2-fall for %s",
        (craneId) => {
            setup();
            field("#load-low-rise").click();
            const crane = element<HTMLSelectElement>("#crane-select");
            crane.value = craneId;
            crane.dispatchEvent(new Event("change", { bubbles: true }));

            const reeving = element<HTMLSelectElement>("#reeving-select");
            expect(reeving.value).toBe("4-fall");
            expect(reeving.disabled).toBe(false);
            const twoFallOption = element<HTMLOptionElement>('option[value="2-fall"]');
            expect(twoFallOption.disabled).toBe(false);
            expect(twoFallOption.textContent).toBe("2-fall (calculated, INDICATIVE)");
            const note = element<HTMLElement>("#reeving-note").textContent ?? "";
            expect(note).toContain("derived");
            expect(note).toContain("INDICATIVE");
            expect(note).not.toMatch(/Issue #33/i);

            reeving.value = "2-fall";
            reeving.dispatchEvent(new Event("change", { bubbles: true }));

            const results = element("#results").textContent ?? "";
            expect(results).toContain("2.50 t capacity");
            expect(results).toContain("Selected reeving: 2-fall");
            expect(results).toContain("Derived 2-fall capacity");
            expect(results).toContain("underlying published 4-fall capacity 3.90 t");
            expect(results).toContain("calculated INDICATIVE value");
            expect(results).not.toContain("2.50 t published");

            reeving.value = "4-fall";
            reeving.dispatchEvent(new Event("change", { bubbles: true }));
            expect(element("#results").textContent).toContain("3.90 t capacity");
            expect(element("#results").textContent).toContain("published 4-fall chart value");

            const source = [...document.querySelectorAll<HTMLParagraphElement>("#results p")]
                .find((paragraph) => paragraph.textContent?.startsWith("Source:"));
            expect(source?.textContent).toBe(
                `Source: GitHub issue #33 comment 8138940812 (${ISSUE_COMMENT_ATTRIBUTION}; ${ISSUE_COMMENT_URL}).`,
            );
            expect(source?.textContent).not.toContain("page");
        },
    );

    it("blocks the result when an optional field holds invalid text instead of treating it as empty", () => {
        const viewport = setup();
        field("#load-sample").click();
        const wind = field("#wind-kmh");
        Object.defineProperty(wind, "validity", { configurable: true, value: { badInput: true } });
        enter("#wind-kmh", "");
        expect(document.querySelector("#results")?.textContent).toBe("");
        expect(document.querySelector("#result-message")?.textContent).toContain("wind speed");
        expect(viewport.objects).toHaveLength(1);
    });

    it("does not check the power line when its clearance is empty, and rejects zero", () => {
        setup();
        field("#load-sample").click();
        enter("#clearance-m", "");
        expect(rowStatus("Power line")).toBe("NOT_CHECKED");
        enter("#clearance-m", "0");
        expect(document.querySelectorAll(".check-row")).toHaveLength(0);
    });

    it("treats height clearance as optional INDICATIVE input and reports missing-clearance behavior", () => {
        setup();
        field("#load-sample").click();
        expect(field("#height-clearance-m").value).toBe("5");
        expect(document.querySelector("#height-clearance-note")?.textContent).toContain("INDICATIVE");
        expect(rowStatus("Height clearance")).toBe("FAIL");
        expect(document.querySelector("#results")?.textContent).toContain("INDICATIVE");
        enter("#height-clearance-m", "");
        // MCT 88 hook (43.1 m) is below Tower A (75 m), so missing clearance is still a definite FAIL.
        expect(rowStatus("Height clearance")).toBe("FAIL");
        expect(document.querySelector("#results")?.textContent?.toLowerCase()).toContain("clearance is not provided");
        expect(document.querySelector("#results")?.textContent).toContain("below the governing building height");
    });

    it("accepts optional indicative tie-in spacing and rejects values below the software limit", () => {
        setup();
        field("#load-sample").click();
        expect(field("#tie-in-spacing-m").value).toBe("");
        expect(document.querySelector("#tie-in-spacing-note")?.textContent).toContain("not engineering limits");
        enter("#tie-in-spacing-m", "20");
        expect(rowStatus("Height clearance")).toBe("FAIL");
        enter("#tie-in-spacing-m", "0.05");
        expect(document.querySelector("#results")?.textContent).toBe("");
        expect(document.querySelector("#result-message")?.textContent).toContain("at least 0.1 m");
        enter("#tie-in-spacing-m", "");
        expect(rowStatus("Height clearance")).toBe("FAIL");
    });

    it("shows the wind assumption as SIMULATED and INDICATIVE", () => {
        setup();
        field("#load-sample").click();
        enter("#wind-kmh", "25");
        // HAND CHECK: 3.90 t at 20 m x 0.8 = 3.12 t.
        expect(document.querySelector("#results")?.textContent).toContain("3.12 t");
        expect(document.querySelector("#results")?.textContent).toContain("SIMULATED, INDICATIVE");
    });

    it("keeps the crane drawn when the radius is beyond the jib, because the oversail checks still apply", () => {
        const viewport = setup();
        field("#load-sample").click();
        enter("#radius-m", "35");
        expect(rowStatus("Load against crane capacity")).toBe("OUT_OF_RANGE");
        expect(rowStatus("SCHOOL")).toBe("FAIL");
        expect(viewport.objects).toHaveLength(2);
    });

    it("retries a DXF without units once the user chooses them", async () => {
        setup();
        openFile("no-units.dxf", sampleDxf.replace("$INSUNITS", "$UNKNOWN"));
        await settle();
        expect(field("#site-error").hidden).toBe(false);
        field("#dxf-units").value = "m";
        field("#dxf-units").dispatchEvent(new Event("change"));
        await settle();
        expect(field("#site-error").hidden).toBe(true);
        expect(document.querySelector("#site-details")?.textContent).toContain("90 × 72 m");
    });

    it("does not carry a unit choice over to the next file", async () => {
        setup();
        openFile("no-units.dxf", sampleDxf.replace("$INSUNITS", "$UNKNOWN"));
        await settle();
        field("#dxf-units").value = "mm";
        field("#dxf-units").dispatchEvent(new Event("change"));
        await settle();
        expect(document.querySelector("#site-details")?.textContent).toContain("0.09 × 0.07 m");
        openFile("metres.dxf", sampleDxf);
        await settle();
        expect(field("#dxf-units").value).toBe("");
        expect(document.querySelector("#site-details")?.textContent).toContain("90 × 72 m");
    });

    it("clears the unit choice when the sample site loads", () => {
        setup();
        field("#dxf-units").value = "mm";
        field("#load-sample").click();
        expect(field("#dxf-units").value).toBe("");
        expect(document.querySelector("#site-details")?.textContent).toContain("90 × 72 m");
    });

    it("loads the site into a store passed in by the caller", () => {
        const store = createSceneStore();
        setup(store);
        field("#load-sample").click();
        expect(store.getScene()?.name).toBe("DGOC sample site (synthetic)");
    });

    it("ignores a slow file read that finishes after a newer load", async () => {
        setup();
        let finish: (text: string) => void = () => undefined;
        openFile("slow.dxf", new Promise<string>((resolve) => { finish = resolve; }));
        field("#load-sample").click();
        finish(sampleDxf);
        await settle();
        expect(document.querySelector("#header-project-name")?.textContent).toBe("DGOC sample site (synthetic)");
        expect(field("#mast-x").value).toBe("45");
    });

    it("switches to Mobile (M6) mode, shows numeric distance readout, red FAIL highlight, and disclaimer", () => {
        const viewport = setup();
        field("#load-sample").click();
        const mobileBtn = document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]');
        if (!mobileBtn) throw new Error("Mobile mode button missing");
        mobileBtn.click();

        expect(document.querySelector("#properties-heading")?.textContent).toBe("Mobile boom clearance");
        const resultsText = document.querySelector("#results")?.textContent ?? "";
        expect(resultsText).toContain("Minimum 3D distance");
        expect(resultsText).toContain("INDICATIVE");
        expect(resultsText).toContain("Planning aid, not a certified lift plan.");
        expect(document.querySelector(".clearance-readout")?.getAttribute("data-status")).toBe("FAIL");
        expect(resultsText).toContain("bounding boxes of their footprint");
        expect(resultsText).toContain("Only the boom is checked");

        const boomGroup = viewport.objects.find((obj) => obj.name === "Mobile boom");
        expect(boomGroup).toBeDefined();
        expect(boomGroup?.userData.underClearance).toBe(true);
    });

    it("rejects a boom tube radius larger than the boom length and says what the field means", () => {
        setup();
        field("#load-sample").click();
        document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]')?.click();
        const message = (): string => document.querySelector("#result-message")?.textContent ?? "";
        const change = (selector: string, value: string): void => {
            const input = field(selector);
            input.value = value;
            input.dispatchEvent(new Event("change", { bubbles: true }));
        };
        change("#mobile-boom-length", "20");
        change("#mobile-boom-radius", "25");
        expect(message()).toBe("The boom tube radius (25 m) cannot be larger than the boom length (20 m).");
        change("#mobile-boom-radius", "20.01");
        expect(message()).toBe("The boom tube radius (20.01 m) cannot be larger than the boom length (20 m).");
        change("#mobile-boom-radius", "20");
        expect(message()).toBe("");
        change("#mobile-boom-radius", "0.5");
        expect(message()).toBe("");
        expect(document.querySelector("#mobile-fields")?.textContent).toContain("Boom tube radius (m)");
        expect(document.querySelector("#mobile-boom-radius-note")?.textContent).toContain("not the working radius");
    });

    it("shows plain messages for an invalid boom length, radius or elevation, and asks for a site first", () => {
        setup();
        document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]')?.click();
        expect(document.querySelector("#result-message")?.textContent).toBe("Load a site to start.");

        field("#load-sample").click();
        const message = (): string => document.querySelector("#result-message")?.textContent ?? "";
        const change = (selector: string, value: string): void => {
            const input = field(selector);
            input.value = value;
            input.dispatchEvent(new Event("change", { bubbles: true }));
        };

        change("#mobile-boom-length", "0");
        expect(message()).toBe("Enter a boom length above 0 m.");
        change("#mobile-boom-length", "20");
        change("#mobile-boom-radius", "0");
        expect(message()).toBe("Enter a boom tube radius above 0 m.");
        change("#mobile-boom-radius", "0.5");
        change("#mobile-elevation", "95");
        expect(message()).toBe("Enter a boom elevation from 0° to 90°.");
        change("#mobile-elevation", "-5");
        expect(message()).toBe("Enter a boom elevation from 0° to 90°.");
        change("#mobile-elevation", "30");
        expect(message()).toBe("");
        for (const text of ["boom.", "boomLengthM", "boomRadiusM", "elevationDeg"]) expect(message()).not.toContain(text);
    });

    it("rejects an M7 sweep step outside 2° to 5° with a clear message and shows the turn direction", () => {
        vi.useFakeTimers();
        try {
            setup();
            field("#load-sample").click();
            document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]')?.click();
            const sweepCheckbox = field("#mobile-sweep-enabled");
            sweepCheckbox.checked = true;
            sweepCheckbox.dispatchEvent(new Event("change", { bubbles: true }));

            const step = field("#mobile-sweep-step");
            step.value = "0.5";
            step.dispatchEvent(new Event("change", { bubbles: true }));
            expect(document.querySelector("#result-message")?.textContent).toContain("2° to 5°");

            step.value = "5";
            step.dispatchEvent(new Event("change", { bubbles: true }));
            expect(document.querySelector("#result-message")?.textContent ?? "").not.toContain("2° to 5°");
            expect(document.querySelector("#results")?.textContent).toContain("counter-clockwise");
        } finally {
            vi.useRealTimers();
        }
    });

    it("waits for a short pause before recalculating the sweep while typing, and not at all for committed values", () => {
        vi.useFakeTimers();
        try {
            setup();
            field("#load-sample").click();
            document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]')?.click();
            const sweepCheckbox = field("#mobile-sweep-enabled");
            sweepCheckbox.checked = true;
            sweepCheckbox.dispatchEvent(new Event("change", { bubbles: true }));
            const before = document.querySelector("#results")?.textContent ?? "";
            expect(before).toContain("step 5°");

            // Typing: three quick key presses do not recalculate until 150 ms after the last one.
            const step = field("#mobile-sweep-step");
            for (const value of ["2", "2.", "2.5"]) {
                step.value = value;
                step.dispatchEvent(new Event("input", { bubbles: true }));
                vi.advanceTimersByTime(100);
            }
            expect(document.querySelector("#results")?.textContent).toContain("step 5°");
            vi.advanceTimersByTime(60);
            expect(document.querySelector("#results")?.textContent).toContain("step 2.5°");

            // Committing the field (Tab / Enter) recalculates at once.
            step.value = "4";
            step.dispatchEvent(new Event("input", { bubbles: true }));
            step.dispatchEvent(new Event("change", { bubbles: true }));
            expect(document.querySelector("#results")?.textContent).toContain("step 4°");
            vi.advanceTimersByTime(500);
            expect(document.querySelector("#results")?.textContent).toContain("step 4°");
        } finally {
            vi.useRealTimers();
        }
    });

    it("runs M7 swing sweep in Mobile mode and reports worst distance and angle", () => {
        const viewport = setup();
        field("#load-sample").click();
        const mobileBtn = document.querySelector<HTMLButtonElement>('[data-planner-mode="mobile"]');
        if (!mobileBtn) throw new Error("Mobile mode button missing");
        mobileBtn.click();

        const sweepCheckbox = field("#mobile-sweep-enabled");
        sweepCheckbox.checked = true;
        sweepCheckbox.dispatchEvent(new Event("change", { bubbles: true }));

        expect(document.querySelector("#properties-heading")?.textContent).toBe("Mobile swing sweep");
        const resultsText = document.querySelector("#results")?.textContent ?? "";
        expect(resultsText).toContain("Worst 3D distance along swing");
        expect(resultsText).toContain("°");
        expect(resultsText).toContain("Sweep 0° → 90°");
        expect(resultsText).toContain("Planning aid, not a certified lift plan.");

        const boomGroup = viewport.objects.find((obj) => obj.name === "Mobile boom");
        expect(boomGroup?.children.some((child) => child.userData.kind === "mobile-sweep-sector")).toBe(true);
    });

    it("switches the viewport between 3D and plan modes from the viewport toggle", () => {
        const viewport = setup();
        const plan = document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]');
        const threeD = document.querySelector<HTMLButtonElement>('[data-view-mode="3d"]');
        if (!plan || !threeD) throw new Error("View mode toggle missing");

        expect(viewport.getViewMode()).toBe("3d");
        expect(threeD.getAttribute("aria-pressed")).toBe("true");
        expect(plan.getAttribute("aria-pressed")).toBe("false");
        expect(element<HTMLElement>(".viewport-measurement").dataset.mode).toBe("3d");

        plan.click();

        expect(viewport.getViewMode()).toBe("plan");
        expect(plan.getAttribute("aria-pressed")).toBe("true");
        expect(threeD.getAttribute("aria-pressed")).toBe("false");
        expect(plan.classList.contains("is-active")).toBe(true);
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("Plan Viewport");
        expect(document.querySelector("#viewport-interaction-hint")?.textContent).toBe(
            "Drag to pan; scroll or pinch to zoom.",
        );
        expect(element<HTMLElement>(".viewport-measurement").dataset.mode).toBe("plan");

        threeD.click();

        expect(viewport.getViewMode()).toBe("3d");
        expect(threeD.getAttribute("aria-pressed")).toBe("true");
        expect(plan.getAttribute("aria-pressed")).toBe("false");
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("3D Viewport");
        expect(document.querySelector("#viewport-interaction-hint")?.textContent).toBe("Orbit · pan · zoom");
        expect(element<HTMLElement>(".viewport-measurement").dataset.mode).toBe("3d");
    });

    it("does not change the site, crane inputs or results when the view mode changes", () => {
        const viewport = setup();
        field("#load-sample").click();
        const results = document.querySelector("#results")?.textContent ?? "";
        const mastX = field("#mast-x").value;
        const objects = [...viewport.objects];

        document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]')?.click();
        document.querySelector<HTMLButtonElement>('[data-view-mode="3d"]')?.click();

        expect(document.querySelector("#results")?.textContent).toBe(results);
        expect(field("#mast-x").value).toBe(mastX);
        expect(viewport.objects).toHaveLength(objects.length);
        objects.forEach((object, index) => expect(viewport.objects[index]).toBe(object));
    });

    it("explains that measurement is unavailable until Plan view is active", () => {
        setup();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");

        expect(measure.disabled).toBe(true);
        expect(measure.getAttribute("aria-pressed")).toBe("false");
        expect(clear.disabled).toBe(true);
        expect(status.textContent).toBe("Switch to Plan view to measure a distance.");
    });

    it("refuses to start a measurement from 3D even when invoked directly", () => {
        const viewport = setup();

        expect(viewport.beginMeasurement()).toBe(false);
        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(element<HTMLElement>("#measurement-status").textContent).toBe(
            "Switch to Plan view to measure a distance.",
        );
    });

    it("measures a horizontal distance from two plan-view points", () => {
        const viewport = setup();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");

        document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]')?.click();
        expect(measure.disabled).toBe(false);
        expect(status.textContent).toBe("Select Measure to measure a distance.");

        measure.click();
        expect(measure.getAttribute("aria-pressed")).toBe("true");
        expect(clear.disabled).toBe(false);
        expect(clear.textContent).toBe("Cancel");
        expect(clear.getAttribute("aria-label")).toBe("Cancel measurement");
        expect(status.textContent).toBe("Select the first point. Esc to cancel.");

        viewport.placeMeasurementPoint(0, 0);
        expect(status.textContent).toBe("Select the second point. Esc to cancel.");
        expect(measure.getAttribute("aria-pressed")).toBe("true");

        viewport.placeMeasurementPoint(30, 40);
        expect(status.textContent).toBe("Horizontal distance: 50.000 m");
        expect(status.dataset.status).toBe("completed");
        expect(measure.getAttribute("aria-pressed")).toBe("false");
        expect(clear.textContent).toBe("Clear");
        expect(clear.getAttribute("aria-label")).toBe("Clear measurement");
        expect(clear.disabled).toBe(false);
    });

    it("cancels an incomplete measurement and clears a completed one", () => {
        const viewport = setup();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");

        document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]')?.click();
        measure.click();
        viewport.placeMeasurementPoint(5, 5);
        expect(status.textContent).toBe("Select the second point. Esc to cancel.");

        clear.click();
        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(status.textContent).toBe("Select Measure to measure a distance.");
        expect(clear.disabled).toBe(true);
        expect(clear.textContent).toBe("Clear");

        measure.click();
        viewport.placeMeasurementPoint(0, 0);
        viewport.placeMeasurementPoint(0, 12);
        expect(status.textContent).toBe("Horizontal distance: 12.000 m");

        clear.click();
        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(status.textContent).toBe("Select Measure to measure a distance.");
    });

    it("returns measurement UI to idle when Escape is pressed from the focused Measure toolbar button", () => {
        const viewport = setupMeasurementBacked();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");
        const panel = element<HTMLElement>(".viewport-measurement");

        document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]')?.click();
        measure.focus();
        measure.click();
        expect(viewport.getMeasurement().status).toBe("awaiting-first");
        expect(status.textContent).toBe("Select the first point. Esc to cancel.");
        expect(status.dataset.status).toBe("awaiting-first");
        expect(measure.getAttribute("aria-pressed")).toBe("true");
        expect(clear.disabled).toBe(false);
        expect(clear.textContent).toBe("Cancel");

        measure.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );

        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(status.textContent).toBe("Select Measure to measure a distance.");
        expect(status.dataset.status).toBe("idle");
        expect(panel.dataset.mode).toBe("plan");
        expect(measure.getAttribute("aria-pressed")).toBe("false");
        expect(clear.disabled).toBe(true);
        expect(clear.textContent).toBe("Clear");
        expect(clear.getAttribute("aria-label")).toBe("Clear measurement");
        expect(viewport.objects).toHaveLength(0);
    });

    it("cancels an armed second-point measurement on Escape from the viewport canvas and preserves completed UI", () => {
        const viewport = setupMeasurementBacked();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");

        document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]')?.click();
        measure.click();
        viewport.click(500, 250);
        expect(viewport.getMeasurement().status).toBe("awaiting-second");
        expect(status.textContent).toBe("Select the second point. Esc to cancel.");
        expect(status.dataset.status).toBe("awaiting-second");
        expect(viewport.objects).toHaveLength(1);

        document.querySelector("#viewport-container")?.append(viewport.canvas);
        viewport.canvas.tabIndex = 0;
        viewport.canvas.focus();
        expect(document.activeElement).toBe(viewport.canvas);
        viewport.canvas.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );

        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(status.textContent).toBe("Select Measure to measure a distance.");
        expect(status.dataset.status).toBe("idle");
        expect(measure.getAttribute("aria-pressed")).toBe("false");
        expect(clear.disabled).toBe(true);
        expect(clear.textContent).toBe("Clear");
        expect(viewport.objects).toHaveLength(0);

        measure.click();
        viewport.click(400, 250);
        viewport.click(600, 250);
        const completed = viewport.getMeasurement();
        expect(completed.status).toBe("completed");
        if (completed.status !== "completed") throw new Error("Expected completion");
        expect(completed.distanceM).toBeCloseTo(5.75);
        const completedText = status.textContent;
        expect(completedText).toBe("Horizontal distance: 5.750 m");
        expect(clear.disabled).toBe(false);
        expect(clear.textContent).toBe("Clear");

        document.dispatchEvent(
            new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
        );

        expect(viewport.getMeasurement()).toEqual(completed);
        expect(status.textContent).toBe(completedText);
        expect(status.dataset.status).toBe("completed");
        expect(clear.disabled).toBe(false);
        expect(viewport.objects).toHaveLength(1);
    });

    it("synchronizes measurement controls when the viewport mode changes programmatically", () => {
        const viewport = setup();
        const measure = element<HTMLButtonElement>("#measure-distance");
        const clear = element<HTMLButtonElement>("#measurement-clear");
        const status = element<HTMLElement>("#measurement-status");
        const plan = element<HTMLButtonElement>('[data-view-mode="plan"]');
        const threeD = element<HTMLButtonElement>('[data-view-mode="3d"]');

        viewport.setViewMode("plan");
        expect(plan.getAttribute("aria-pressed")).toBe("true");
        expect(threeD.getAttribute("aria-pressed")).toBe("false");
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("Plan Viewport");
        expect(measure.disabled).toBe(false);
        expect(status.textContent).toBe("Select Measure to measure a distance.");

        measure.click();
        viewport.placeMeasurementPoint(0, 0);
        expect(status.textContent).toBe("Select the second point. Esc to cancel.");

        viewport.setViewMode("3d");
        expect(threeD.getAttribute("aria-pressed")).toBe("true");
        expect(plan.getAttribute("aria-pressed")).toBe("false");
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("3D Viewport");
        expect(measure.disabled).toBe(true);
        expect(clear.disabled).toBe(true);
        expect(status.textContent).toBe("Switch to Plan view to measure a distance.");
        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
    });

    it("clears a measurement on site replacement but preserves it after a failed import", async () => {
        const viewport = setup();
        const status = element<HTMLElement>("#measurement-status");

        viewport.setViewMode("plan");
        element<HTMLButtonElement>("#measure-distance").click();
        viewport.placeMeasurementPoint(0, 0);
        viewport.placeMeasurementPoint(10, 0);
        expect(status.textContent).toBe("Horizontal distance: 10.000 m");

        openFile("bad.dxf", "not a DXF");
        await settle();
        expect(document.querySelector("#site-error")?.textContent).toBeTruthy();
        expect(viewport.getMeasurement().status).toBe("completed");
        expect(status.textContent).toBe("Horizontal distance: 10.000 m");

        field("#load-sample").click();
        expect(viewport.getMeasurement()).toEqual(IDLE_MEASUREMENT_STATE);
        expect(status.textContent).toBe("Select Measure to measure a distance.");
        expect(element<HTMLButtonElement>("#measurement-clear").disabled).toBe(true);
    });

    it("does not change crane inputs, results or scene objects while measuring", () => {
        const viewport = setup();
        field("#load-sample").click();
        const results = document.querySelector("#results")?.textContent ?? "";
        const mastX = field("#mast-x").value;
        const objectCount = viewport.objects.length;
        const firstObject = viewport.objects[0];

        viewport.setViewMode("plan");
        element<HTMLButtonElement>("#measure-distance").click();
        viewport.placeMeasurementPoint(0, 0);
        viewport.placeMeasurementPoint(20, 0);

        expect(document.querySelector("#results")?.textContent).toBe(results);
        expect(field("#mast-x").value).toBe(mastX);
        expect(viewport.objects).toHaveLength(objectCount);
        expect(viewport.objects[0]).toBe(firstObject);
    });
});

describe("planner pick presentation", () => {
    const load: LiftLoad = { mode: "payload_only", payloadT: 2 };
    const loadCrane = (id: string) => {
        const loaded = loadTowerCatalogue();
        if (!loaded.ok) throw new Error("catalogue");
        const crane = loaded.catalogue.cranes.find((entry) => entry.id === id);
        if (!crane) throw new Error(`Missing crane ${id}.`);
        return crane;
    };

    it("shows the default 4-fall selection and published capacity basis", () => {
        const crane = loadCrane("potain-mct-88");
        const pick = evaluatePick(
            crane,
            { radiusM: 20, loadT: 2 },
            { jibM: 30 },
        );
        const lines = describePick(pick, crane, load);

        expect(lines[0]).toBe(
            "2 t load against 3.90 t capacity: 51.3% used.",
        );
        expect(lines[1]).toBe(
            "Selected reeving: 4-fall. Capacity basis: published 4-fall chart value.",
        );
        expect(lines.join(" ")).toContain("Source: Potain MCT 88 Data Sheet");
        expect(lines.join(" ")).toContain("page 4");
    });

    it("shows derived 2-fall capacity, underlying published 4-fall value and INDICATIVE status", () => {
        const crane = loadCrane("potain-mc-85a");
        const pick = evaluatePick(
            crane,
            { radiusM: 20, loadT: 2, reeving: "2-fall" },
            { jibM: 30 },
        );
        const lines = describePick(pick, crane, load);
        const basis = lines[1] ?? "";

        expect(lines[0]).toBe(
            "2 t load against 2.50 t capacity: 80.0% used.",
        );
        expect(basis).toContain("Selected reeving: 2-fall.");
        expect(basis).toContain("Derived 2-fall capacity 2.50 t");
        expect(basis).toContain(TWO_FALL_RULE_TEXT);
        expect(basis).toContain("underlying published 4-fall capacity 3.90 t");
        expect(basis).toContain("calculated INDICATIVE value");
        expect(basis).toContain("not a directly published 2-fall capacity");
        expect(basis).not.toMatch(/2\.50 t published/);
        expect(lines.join(" ")).toContain(
            `Source: GitHub issue #33 comment 8138940812 (${ISSUE_COMMENT_ATTRIBUTION}; ${ISSUE_COMMENT_URL}).`,
        );
        expect(lines.join(" ")).not.toContain("page");
    });

    it("shows wind-adjusted capacity after derived 2-fall base and says wind was applied once", () => {
        const crane = loadCrane("potain-mc-85a");
        const pick = evaluatePick(
            crane,
            { radiusM: 20, loadT: 2, windKmh: 20, reeving: "2-fall" },
            { jibM: 30 },
        );
        const lines = describePick(pick, crane, load);

        expect(lines[0]).toBe(
            "2 t load against 2.00 t wind-adjusted capacity: 100.0% used.",
        );
        expect(lines[1]).toContain("Derived 2-fall capacity 2.50 t");
        expect(lines[2]).toBe(
            "Wind-adjusted capacity 2.00 t: factor 0.8 applied once to the derived 2-fall base capacity of 2.50 t.",
        );
        expect(lines.findIndex((line) => line.includes("wind-adjusted capacity")))
            .toBeLessThan(lines.findIndex((line) => line.includes("Derived 2-fall capacity")));
        expect(lines.findIndex((line) => line.includes("Derived 2-fall capacity")))
            .toBeLessThan(lines.findIndex((line) => line.includes("applied once")));
        expect(lines.join(" ")).toContain("SIMULATED, INDICATIVE");
        expect(lines.join(" ")).not.toContain("3.12 t");
    });

    it("shows 2-fall unsupported failures with the selected reeving and no capacity", () => {
        const crane = loadCrane("potain-mct-88");
        const pick = evaluatePick(
            crane,
            { radiusM: 20, loadT: 2.5, reeving: "2-fall" },
            { jibM: 30 },
        );
        const lines = describePick(pick, crane, load);

        expect(lines[0]).toContain("no documented 2-fall rule");
        expect(lines[0]).toContain("only 4-fall capacity is supported");
        expect(lines[1]).toBe("Selected reeving: 2-fall.");
        expect(lines.join(" ")).not.toContain("Chart radius used");
        expect(lines.join(" ")).not.toContain("Source:");
    });

    it("shows invalid reeving and unresolved requested jibs without inventing a chart lookup", () => {
        const mct88 = loadCrane("potain-mct-88");
        const invalidPick = evaluatePick(
            mct88,
            { radiusM: 20, loadT: 2, reeving: "3-fall" as never },
            { jibM: 30 },
        );
        const invalidLines = describePick(invalidPick, mct88, load);
        expect(invalidLines[0]).toContain('either "2-fall" or "4-fall"');
        expect(invalidLines[1]).toBe(
            "Reeving selection: invalid (must be 2-fall or 4-fall).",
        );

        const mc85a = loadCrane("potain-mc-85a");
        for (const jibM of [19, 51]) {
            const unresolvedPick = evaluatePick(
                mc85a,
                { radiusM: 20, loadT: 1 },
                { jibM },
            );
            const unresolvedLines = describePick(unresolvedPick, mc85a, load);
            expect(unresolvedLines[0]).toContain(
                jibM < 20
                    ? "below the minimum published jib length 20 m"
                    : "above the maximum published jib length 50 m",
            );
            expect(unresolvedLines[1]).toBe("Selected reeving: 4-fall.");
            expect(unresolvedLines.join(" ")).not.toContain("Chart radius used");
            expect(unresolvedLines.join(" ")).not.toContain("Source:");
        }
    });
});
