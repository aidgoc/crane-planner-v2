import type * as THREE from "three";
import sampleSite from "../../data/sample-site/sample-site.json";
import {
    evaluateTowerPlan,
    SLEW_RADIUS_NOTE,
    statedValue,
    type CheckStatus,
    type TowerPlanResult,
} from "../planning/towerPlan";
import { computeSceneBoundsM, type SceneBoundingBoxM, type SiteScene } from "../scene/sceneModel";
import { createSceneStore, type SceneStore } from "../scene/sceneStore";
import type { DxfLengthUnit } from "../scene/units";
import { importSiteFromDxf } from "../site/dxfImporter";
import { loadTowerCatalogue } from "../tower/catalogue";
import type { PickEvaluationResult } from "../tower/pick";
import type { CraneCatalogueEntry } from "../tower/types";
import { buildCraneGroup, buildSiteGroup } from "../viewport/siteLayer";
import type { ViewMode } from "../viewport/Viewport";
import { formatMeasurementDistance, type MeasurementState } from "../viewport/measurement";
import { PLANNING_DISCLAIMER } from "./app-shell";
import { createProjectPanelMarkup, createPropertiesPanelMarkup } from "./planner-panels";

export interface PlannerViewport {
    addObject(object: THREE.Object3D): void;
    removeObject(object: THREE.Object3D): void;
    frameBounds(bounds: SceneBoundingBoxM): void;
    removeReferenceObject(): void;
    getViewMode(): ViewMode;
    setViewMode(mode: ViewMode): void;
    getMeasurement(): MeasurementState;
    beginMeasurement(): boolean;
    clearMeasurement(): void;
    onMeasurementChange(listener: (state: MeasurementState) => void): () => void;
    onViewModeChange(listener: (mode: ViewMode) => void): () => void;
}

export interface PlannerControllerOptions {
    readonly root: HTMLElement;
    readonly viewport: PlannerViewport;
    readonly sampleDxf: string;
    readonly store?: SceneStore;
}

type UnitOverride = Exclude<DxfLengthUnit, "unitless">;

interface LiftInputs {
    readonly positionM: { readonly x: number; readonly y: number };
    readonly loadT: number;
    readonly radiusM: number;
    readonly windKmh: number | null;
    readonly powerLineClearanceM: number | null;
}

/** Example lift for the synthetic sample site. Not a recommendation. */
const SAMPLE_LIFT = { mastX: 45, mastY: 51, loadT: 2, radiusM: 20 } as const;

function requireElement<T extends Element>(root: ParentNode, selector: string): T {
    const element = root.querySelector<T>(selector);
    if (!element) throw new Error(`Planner element not found: ${selector}`);
    return element;
}

function textElement(tag: "p" | "span" | "h4" | "li", text: string, className?: string): HTMLElement {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
}

function optionElement(text: string, value: string): HTMLOptionElement {
    const option = document.createElement("option");
    option.textContent = text;
    option.value = value;
    return option;
}

function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function formatNumber(value: number, digits = 2): string {
    return String(Number(value.toFixed(digits)));
}

function describeSite(scene: SiteScene): HTMLElement[] {
    const { widthM, depthM, areaM2 } = scene.boundary;
    const list = (title: string, items: readonly string[]): HTMLElement[] => {
        if (items.length === 0) return [];
        const ul = document.createElement("ul");
        ul.append(...items.map((item) => textElement("li", item)));
        return [textElement("h4", title), ul];
    };
    const hazards = [
        ...scene.powerLines.map((line) => `Power line${line.voltageKv === null ? "" : `, ${line.voltageKv} kV`}`),
        ...scene.noGoZones.map((zone) => zone.label),
        ...(scene.road ? [`Road: ${scene.road.note}`] : []),
    ];

    return [
        textElement("p", `Plot ${formatNumber(widthM)} × ${formatNumber(depthM)} m, ${formatNumber(areaM2, 0)} m²`),
        ...list(
            "Buildings",
            Object.values(scene.buildings).map(
                (building) =>
                    `${building.label} (${building.heightM === null ? "height unknown" : `${formatNumber(building.heightM)} m high`})`,
            ),
        ),
        ...list("Supply zones", Object.values(scene.supplyZones).map((zone) => zone.label)),
        ...list("Hazards", hazards),
        ...list("Import warnings", scene.warnings),
    ];
}

function resultRow(status: CheckStatus | PickEvaluationResult["status"], title: string, lines: readonly string[]): HTMLElement {
    const row = document.createElement("div");
    row.className = "check-row";
    row.dataset.status = status;
    const heading = document.createElement("div");
    heading.className = "check-heading";
    heading.append(
        textElement("span", status.replaceAll("_", " "), "check-status"),
        textElement("span", title, "check-title"),
    );
    row.append(heading, ...lines.map((line) => textElement("p", line)));
    return row;
}

function describePick(pick: PickEvaluationResult, crane: CraneCatalogueEntry): string[] {
    if ("message" in pick) return [pick.message];
    const source = crane.sources[pick.capacityProvenance.sourceId];
    return [
        `${formatNumber(pick.loadT, 3)} t load against ${pick.adjustedCapacityT.toFixed(2)} t capacity: ${pick.utilisationPct.toFixed(1)}% used.`,
        `Chart radius used: ${formatNumber(pick.chartRadiusM)} m for a ${formatNumber(pick.requestedRadiusM)} m hook radius.`,
        source ? `Source: ${source.document}, page ${source.page}.` : "Source not recorded.",
        ...(pick.windFactor === 1
            ? []
            : [`${pick.windAssumption.kind}, ${pick.windAssumption.provenance}: ${pick.windAssumption.note}`]),
    ];
}

export function createPlannerController({
    root,
    viewport,
    sampleDxf,
    store = createSceneStore(),
}: PlannerControllerOptions): void {
    const projectPanel = requireElement<HTMLElement>(root, "#project-panel-content");
    const propertiesPanel = requireElement<HTMLElement>(root, "#properties-panel-content");
    projectPanel.innerHTML = createProjectPanelMarkup();
    propertiesPanel.innerHTML = createPropertiesPanelMarkup();
    propertiesPanel.className = "planner-content";
    requireElement<HTMLElement>(root, "#properties-heading").textContent = "Tower lift check";

    const projectName = requireElement<HTMLElement>(root, "#header-project-name");
    const projectFooter = requireElement<HTMLElement>(root, "#project-footer-text");
    const siteError = requireElement<HTMLElement>(root, "#site-error");
    const siteDetails = requireElement<HTMLElement>(root, "#site-details");
    const fileInput = requireElement<HTMLInputElement>(root, "#dxf-file");
    const unitSelect = requireElement<HTMLSelectElement>(root, "#dxf-units");
    const fields = requireElement<HTMLFieldSetElement>(root, "#crane-fields");
    const craneSelect = requireElement<HTMLSelectElement>(root, "#crane-select");
    const jibSelect = requireElement<HTMLSelectElement>(root, "#jib-select");
    const clearanceField = requireElement<HTMLElement>(root, "#clearance-field");
    const sampleNote = requireElement<HTMLElement>(root, "#sample-note");
    const resultMessage = requireElement<HTMLElement>(root, "#result-message");
    const results = requireElement<HTMLElement>(root, "#results");
    const inputs = {
        mastX: requireElement<HTMLInputElement>(root, "#mast-x"),
        mastY: requireElement<HTMLInputElement>(root, "#mast-y"),
        loadT: requireElement<HTMLInputElement>(root, "#load-t"),
        radiusM: requireElement<HTMLInputElement>(root, "#radius-m"),
        windKmh: requireElement<HTMLInputElement>(root, "#wind-kmh"),
        clearanceM: requireElement<HTMLInputElement>(root, "#clearance-m"),
    };

    const catalogue = loadTowerCatalogue();
    const cranes = catalogue.ok ? catalogue.catalogue.cranes : [];
    let siteObject: THREE.Object3D | null = null;
    let craneObject: THREE.Object3D | null = null;
    let lastFile: File | null = null;
    let loadSequence = 0;

    const selectedCrane = (): CraneCatalogueEntry | undefined => cranes.find((crane) => crane.id === craneSelect.value);

    const readRequired = (input: HTMLInputElement, label: string): number => {
        const value = input.value.trim();
        if (value === "" || !Number.isFinite(Number(value))) throw new RangeError(`Enter ${label}.`);
        return Number(value);
    };

    const readOptional = (input: HTMLInputElement, label: string, isValid: (value: number) => boolean): number | null => {
        const value = input.value.trim();
        // A number input reports unparseable text as an empty value, so badInput must be checked first.
        if (value === "" && !input.validity?.badInput) return null;
        if (value === "" || !Number.isFinite(Number(value)) || !isValid(Number(value))) {
            throw new RangeError(`Enter a valid ${label}, or leave it empty.`);
        }
        return Number(value);
    };

    const readInputs = (): LiftInputs => ({
        positionM: { x: readRequired(inputs.mastX, "the mast X position"), y: readRequired(inputs.mastY, "the mast Y position") },
        loadT: readRequired(inputs.loadT, "the load"),
        radiusM: readRequired(inputs.radiusM, "the hook radius"),
        windKmh: readOptional(inputs.windKmh, "wind speed", (value) => value >= 0),
        powerLineClearanceM: clearanceField.hidden
            ? null
            : readOptional(inputs.clearanceM, "power-line clearance above 0 m", (value) => value > 0),
    });

    const showCrane = (crane: CraneCatalogueEntry, jibM: number, positionM: LiftInputs["positionM"]): void => {
        if (crane.craneType !== "trolley-jib") return;
        craneObject = buildCraneGroup({
            positionM,
            jibM,
            counterJibRadiusM: statedValue(crane.dimensions.counterJibRadiusM),
            heightM: statedValue(crane.heightUnderHookM),
        });
        craneObject.name = "Schematic crane";
        viewport.addObject(craneObject);
    };

    const showResults = (plan: TowerPlanResult, crane: CraneCatalogueEntry): void => {
        results.replaceChildren(
            resultRow(plan.pick.status, "Load against crane capacity", describePick(plan.pick, crane)),
            ...plan.checks.map((check) => resultRow(check.status, check.title, [check.message])),
            textElement("p", SLEW_RADIUS_NOTE, "field-note"),
            ...(craneObject ? [textElement("p", "The crane in the 3D view is a schematic, not its real shape.", "field-note")] : []),
            textElement("p", PLANNING_DISCLAIMER, "results-disclaimer"),
        );
    };

    const recalculate = (): void => {
        if (craneObject) viewport.removeObject(craneObject);
        craneObject = null;
        results.replaceChildren();
        resultMessage.textContent = "";

        const scene = store.getScene();
        const crane = selectedCrane();
        if (!scene || !crane) return;

        try {
            const lift = readInputs();
            const jibM = Number(jibSelect.value);
            const plan = evaluateTowerPlan({ scene, crane, jibM, ...lift });
            showCrane(crane, jibM, lift.positionM);
            showResults(plan, crane);
        } catch (error) {
            resultMessage.textContent = errorMessage(error);
        }
    };

    const updateJibs = (): void => {
        const crane = selectedCrane();
        if (!crane) return;
        jibSelect.replaceChildren(
            ...crane.loadChart.map((row) => optionElement(formatNumber(row.jibM.value), String(row.jibM.value))),
        );
        jibSelect.value = String(crane.defaultJibM.value);
    };

    const loadSite = (dxfText: string, name: string, isSample: boolean, unitOverride?: UnitOverride): void => {
        // Parse and build first, so a bad file leaves the current site untouched.
        const scene = importSiteFromDxf(dxfText, unitOverride ? { name, unitOverride } : { name });
        const nextSite = buildSiteGroup(scene);
        nextSite.name = "Site";

        // A replacement site invalidates any measurement on the previous ground plane.
        viewport.clearMeasurement();
        viewport.removeReferenceObject();
        if (siteObject) viewport.removeObject(siteObject);
        siteObject = nextSite;
        viewport.addObject(nextSite);
        viewport.frameBounds(computeSceneBoundsM(scene));
        store.setScene(scene);

        for (const input of Object.values(inputs)) input.value = "";
        if (isSample) {
            inputs.mastX.value = String(SAMPLE_LIFT.mastX);
            inputs.mastY.value = String(SAMPLE_LIFT.mastY);
            inputs.loadT.value = String(SAMPLE_LIFT.loadT);
            inputs.radiusM.value = String(SAMPLE_LIFT.radiusM);
            inputs.clearanceM.value = String(sampleSite.power_line.clearance_m);
        }
        clearanceField.hidden = !scene.powerLines.some((line) => line.clearanceM === null);
        sampleNote.hidden = !isSample;
        fields.disabled = !catalogue.ok;
        projectName.textContent = scene.name;
        projectFooter.textContent = `${scene.name} loaded`;
        siteDetails.replaceChildren(...describeSite(scene));
        recalculate();
    };

    const tryLoadSite = (load: () => void): void => {
        siteError.hidden = true;
        try {
            load();
        } catch (error) {
            siteError.textContent = errorMessage(error);
            siteError.hidden = false;
        }
    };

    const loadSelectedFile = async (file: File): Promise<void> => {
        const sequence = ++loadSequence;
        const unit = unitSelect.value as UnitOverride | "";
        let text: string;
        try {
            text = await file.text();
        } catch (error) {
            if (sequence !== loadSequence) return;
            tryLoadSite(() => {
                throw error;
            });
            return;
        }
        if (sequence !== loadSequence) return;
        tryLoadSite(() => loadSite(text, file.name.replace(/\.dxf$/i, ""), false, unit || undefined));
    };

    const viewModeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-view-mode]"));
    const viewportHeading = requireElement<HTMLElement>(root, "#viewport-heading");
    const interactionHint = requireElement<HTMLElement>(root, "#viewport-interaction-hint");
    const measureButton = requireElement<HTMLButtonElement>(root, "#measure-distance");
    const measurementClearButton = requireElement<HTMLButtonElement>(root, "#measurement-clear");
    const measurementPanel = requireElement<HTMLElement>(root, ".viewport-measurement");
    const measurementStatus = requireElement<HTMLElement>(root, "#measurement-status");

    const syncMeasurementUi = (state: MeasurementState = viewport.getMeasurement()): void => {
        const isPlan = viewport.getViewMode() === "plan";
        measurementPanel.dataset.mode = isPlan ? "plan" : "3d";
        const awaitingPoint =
            state.status === "awaiting-first" || state.status === "awaiting-second";

        measureButton.disabled = !isPlan;
        measureButton.setAttribute("aria-pressed", awaitingPoint ? "true" : "false");
        measureButton.title = isPlan
            ? "Measure a horizontal distance"
            : "Switch to Plan view to measure a distance";
        measurementClearButton.disabled = state.status === "idle";
        measurementClearButton.textContent = awaitingPoint ? "Cancel" : "Clear";
        measurementClearButton.setAttribute(
            "aria-label",
            awaitingPoint ? "Cancel measurement" : "Clear measurement",
        );
        measurementStatus.dataset.status = state.status;

        if (!isPlan) {
            measurementStatus.textContent = "Switch to Plan view to measure a distance.";
            return;
        }

        switch (state.status) {
            case "idle":
                measurementStatus.textContent = "Select Measure to measure a distance.";
                break;
            case "awaiting-first":
                measurementStatus.textContent = "Select the first point. Esc to cancel.";
                break;
            case "awaiting-second":
                measurementStatus.textContent = "Select the second point. Esc to cancel.";
                break;
            case "completed": {
                const formatted = formatMeasurementDistance(state.distanceM);
                measurementStatus.textContent = formatted
                    ? `Horizontal distance: ${formatted}`
                    : "Measurement unavailable.";
                break;
            }
        }
    };

    const syncViewModeUi = (): void => {
        const mode = viewport.getViewMode();
        for (const button of viewModeButtons) {
            const isActive = button.dataset.viewMode === mode;
            button.classList.toggle("is-active", isActive);
            button.setAttribute("aria-pressed", isActive ? "true" : "false");
        }
        const isPlan = mode === "plan";
        viewportHeading.textContent = isPlan ? "Plan Viewport" : "3D Viewport";
        interactionHint.textContent = isPlan
            ? "Drag to pan; scroll or pinch to zoom."
            : "Orbit · pan · zoom";
        syncMeasurementUi();
    };

    for (const button of viewModeButtons) {
        button.addEventListener("click", () => {
            const mode = button.dataset.viewMode;
            if (mode !== "3d" && mode !== "plan") return;
            viewport.setViewMode(mode);
            syncViewModeUi();
        });
    }

    measureButton.addEventListener("click", () => {
        viewport.beginMeasurement();
        syncMeasurementUi();
    });
    measurementClearButton.addEventListener("click", () => {
        viewport.clearMeasurement();
        syncMeasurementUi();
    });

    viewport.onMeasurementChange((state) => syncMeasurementUi(state));
    viewport.onViewModeChange(() => syncViewModeUi());
    syncViewModeUi();

    if (catalogue.ok) {
        craneSelect.append(...cranes.map((crane) => optionElement(crane.name, crane.id)));
        craneSelect.value = catalogue.catalogue.defaultCraneId;
        updateJibs();
    } else {
        const catalogueError = requireElement<HTMLElement>(root, "#catalogue-error");
        catalogueError.textContent = `Crane catalogue is invalid. ${catalogue.errors.map((error) => `${error.path}: ${error.message}`).join(" ")}`;
        catalogueError.hidden = false;
    }

    requireElement<HTMLButtonElement>(root, "#load-sample").addEventListener("click", () => {
        loadSequence += 1;
        lastFile = null;
        unitSelect.value = "";
        tryLoadSite(() => loadSite(sampleDxf, sampleSite.name, true));
    });
    fileInput.addEventListener("change", () => {
        lastFile = fileInput.files?.[0] ?? null;
        fileInput.value = "";
        // A unit choice belongs to one file. Carrying it over would silently rescale the next site.
        unitSelect.value = "";
        if (lastFile) void loadSelectedFile(lastFile);
    });
    unitSelect.addEventListener("change", () => {
        if (lastFile) void loadSelectedFile(lastFile);
    });
    craneSelect.addEventListener("change", () => {
        updateJibs();
        recalculate();
    });
    jibSelect.addEventListener("change", recalculate);
    for (const input of Object.values(inputs)) input.addEventListener("input", recalculate);
    root.querySelectorAll<HTMLButtonElement>("[data-scroll-target]").forEach((button) => {
        button.addEventListener("click", () => {
            const section = requireElement<HTMLElement>(root, `#${button.dataset.scrollTarget}`);
            section.scrollIntoView({ block: "start" });
            section.focus({ preventScroll: true });
        });
    });
}
