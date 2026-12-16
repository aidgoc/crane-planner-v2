import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createAppShellMarkup } from "../src/app/app-shell";
import { createPlannerController } from "../src/app/plannerController";
import { createSceneStore, type SceneStore } from "../src/scene/sceneStore";
import {
    addMeasurementPoint,
    IDLE_MEASUREMENT_STATE,
    type MeasurementState,
} from "../src/viewport/measurement";

const sampleDxf = readFileSync(resolve(process.cwd(), "data/sample-site/sample-site.dxf"), "utf8");

class FakeViewport {
    readonly objects: THREE.Object3D[] = [];
    private mode: "3d" | "plan" = "3d";
    private measurement: MeasurementState = IDLE_MEASUREMENT_STATE;
    private readonly measurementListeners = new Set<(state: MeasurementState) => void>();
    private readonly viewModeListeners = new Set<(mode: "3d" | "plan") => void>();

    addObject(object: THREE.Object3D): void { this.objects.push(object); }
    removeObject(object: THREE.Object3D): void { const index = this.objects.indexOf(object); if (index >= 0) this.objects.splice(index, 1); }
    frameBounds(): void { this.clearMeasurement(); }
    removeReferenceObject(): void {}
    getViewMode(): "3d" | "plan" { return this.mode; }
    setViewMode(mode: "3d" | "plan"): void {
        if (mode === this.mode) return;
        this.mode = mode;
        if (mode === "3d") this.clearMeasurement();
        for (const listener of [...this.viewModeListeners]) listener(mode);
    }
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

function setup(store?: SceneStore): FakeViewport {
    document.body.innerHTML = createAppShellMarkup();
    const root = document.querySelector<HTMLElement>("#app") ?? document.body;
    const viewport = new FakeViewport();
    createPlannerController({ root, viewport, sampleDxf, ...(store ? { store } : {}) });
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
        expect(document.querySelector("#results")?.textContent).toContain("NOT CHECKED");
        expect(document.querySelector("#results")?.textContent).toContain("TOWER A");
        expect(viewport.objects).toHaveLength(2);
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
        expect(document.querySelector("#result-message")?.textContent).toBe("Enter the load.");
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
        expect(rowStatus("Height clearance")).toBe("NOT_CHECKED");
        const results = document.querySelector("#results")?.textContent ?? "";
        expect(results).toContain("Planning aid, not a certified lift plan.");
        expect(results).toContain("schematic");
        expect(results).toContain("page 4");
        expect(results.toLowerCase()).not.toContain("safe");
    });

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

    it("switches the viewport between 3D and plan modes from the viewport toggle", () => {
        const viewport = setup();
        const plan = document.querySelector<HTMLButtonElement>('[data-view-mode="plan"]');
        const threeD = document.querySelector<HTMLButtonElement>('[data-view-mode="3d"]');
        if (!plan || !threeD) throw new Error("View mode toggle missing");

        expect(viewport.getViewMode()).toBe("3d");
        expect(threeD.getAttribute("aria-pressed")).toBe("true");
        expect(plan.getAttribute("aria-pressed")).toBe("false");

        plan.click();

        expect(viewport.getViewMode()).toBe("plan");
        expect(plan.getAttribute("aria-pressed")).toBe("true");
        expect(threeD.getAttribute("aria-pressed")).toBe("false");
        expect(plan.classList.contains("is-active")).toBe(true);
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("Plan Viewport");
        expect(document.querySelector("#viewport-interaction-hint")?.textContent).toBe("Pan · zoom");

        threeD.click();

        expect(viewport.getViewMode()).toBe("3d");
        expect(threeD.getAttribute("aria-pressed")).toBe("true");
        expect(plan.getAttribute("aria-pressed")).toBe("false");
        expect(document.querySelector("#viewport-heading")?.textContent).toBe("3D Viewport");
        expect(document.querySelector("#viewport-interaction-hint")?.textContent).toBe("Orbit · pan · zoom");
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
        expect(status.textContent).toBe("Select the first point.");

        viewport.placeMeasurementPoint(0, 0);
        expect(status.textContent).toBe("Select the second point.");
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
        expect(status.textContent).toBe("Select the second point.");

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
        expect(status.textContent).toBe("Select the second point.");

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
