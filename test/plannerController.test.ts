import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import * as THREE from "three";
import { createAppShellMarkup } from "../src/app/app-shell";
import { createPlannerController } from "../src/app/plannerController";
import { createSceneStore, type SceneStore } from "../src/scene/sceneStore";

const sampleDxf = readFileSync(resolve(process.cwd(), "data/sample-site/sample-site.dxf"), "utf8");

class FakeViewport {
    readonly objects: THREE.Object3D[] = [];
    addObject(object: THREE.Object3D): void { this.objects.push(object); }
    removeObject(object: THREE.Object3D): void { const index = this.objects.indexOf(object); if (index >= 0) this.objects.splice(index, 1); }
    frameBounds(): void {}
    removeReferenceObject(): void {}
}

function setup(store?: SceneStore): FakeViewport {
    document.body.innerHTML = createAppShellMarkup();
    const root = document.querySelector<HTMLElement>("#app") ?? document.body;
    const viewport = new FakeViewport();
    createPlannerController({ root, viewport, ...(store ? { store } : {}) });
    return viewport;
}

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function field(selector: string): HTMLInputElement {
    const element = document.querySelector<HTMLInputElement>(selector);
    if (!element) throw new Error(`Field missing: ${selector}`);
    return element;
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

    it("passes every check on the low-rise sample except height, and fails when the load is too heavy", () => {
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
            ["Oversail: NEIGHBOUR - CLINIC  9.0 m  (NO OVERSAIL)", "PASS"],
            ["Oversail: NEIGHBOUR - HOUSES  7.0 m", "PASS"],
            ["Power line 1", "PASS"],
            ["Road clearance", "PASS"],
            ["No-go zone: NO-GO: BOREWELL", "PASS"],
            ["Height clearance", "NOT_CHECKED"],
        ]);
        // HAND CHECK: distances are worked out in data/low-rise-site/README.md.
        const text = document.querySelector("#results")?.textContent ?? "";
        for (const distance of ["14.00 m", "12.00 m", "22.00 m", "10.52 m"]) expect(text).toContain(distance);
        expect(document.querySelector("#site-details")?.textContent).not.toContain("height unknown");
        enter("#load-t", "4");
        expect(rowStatus("Load against crane capacity")).toBe("FAIL");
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
});
