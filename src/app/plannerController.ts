import type * as THREE from "three";
import {
    evaluateBoomClearance,
    INDICATIVE_BOOM_PIVOT_HEIGHT_M,
    INDICATIVE_BOOM_PIVOT_OFFSET_M,
    type BoomClearanceResult,
} from "../mobile/minDistance";
import { MAX_SWEEP_SAMPLES, sweepBoomClearance, type SwingSweepResult } from "../mobile/swingSweep";
import {
    evaluateTowerPlan,
    MIN_TIE_IN_SPACING_M,
    resolveHeightUnderHookM,
    SLEW_RADIUS_NOTE,
    statedValue,
    type CheckStatus,
    type TowerPlanInput,
    type TowerPlanResult,
} from "../planning/towerPlan";
import type { Point2DM } from "../scene/units";
import { computeSceneBoundsM, type SceneBoundingBoxM, type SiteScene } from "../scene/sceneModel";
import { createSceneStore, type SceneStore } from "../scene/sceneStore";
import type { DxfLengthUnit } from "../scene/units";
import { importSiteFromDxf } from "../site/dxfImporter";
import { buildTowerReport, openReportPrintWindow } from "../report";
import type { ReportData, TowerReportInput } from "../report";
import { loadTowerCatalogue } from "../tower/catalogue";
import { assessedLoadT, describeLiftLoad } from "../tower/liftLoad";
import type { LiftLoad, LiftLoadMode } from "../tower/liftLoad";
import { evaluatePickUserChart } from "../tower/pick";
import type { PickEvaluationResult, UserPickEvaluationResult } from "../tower/pick";
import type { CraneCatalogueEntry, UserSuppliedCrane } from "../tower/types";
import {
    validateUserSuppliedCrane,
    parseCsvLoadChart,
} from "../tower/userLoadChart";
import { buildMobileBoomGroup } from "../viewport/mobileLayer";
import { buildCraneGroup, craneRings, type CraneRing, type SlewStatus } from "../viewport/craneLayer";
import type { GroundDragHandler } from "../viewport/groundDrag";
import { buildSiteGroup } from "../viewport/siteLayer";
import type { ViewMode } from "../viewport/Viewport";
import { formatMeasurementDistance, type MeasurementState } from "../viewport/measurement";
import { PLANNING_DISCLAIMER } from "./app-shell";
import { createProjectPanelMarkup, createPropertiesPanelMarkup } from "./planner-panels";
import { HIGH_RISE_SAMPLE, LOW_RISE_SAMPLE, type SampleSite } from "./sampleSites";

const SWEEP_RECALCULATION_DELAY_MS = 150;
const MOBILE_BUILDING_NOTE =
    "Buildings are checked as bounding boxes of their footprint. For L-shaped or rotated buildings this is conservative, so a FAIL near a notch may not be a real collision.";
const SLEW_CHECK_ID = /^(oversail:|power-line:|no-go:|road$)/;
const MOBILE_SCOPE_NOTE = "Only the boom is checked, not the carrier body, counterweight or load.";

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
    setGroundDrag?(handler: GroundDragHandler | null): void;
}

export interface PlannerControllerOptions {
    readonly root: HTMLElement;
    readonly viewport: PlannerViewport;
    readonly store?: SceneStore;
}

type UnitOverride = Exclude<DxfLengthUnit, "unitless">;

interface LiftInputs {
    readonly positionM: { readonly x: number; readonly y: number };
    readonly load: LiftLoad;
    readonly radiusM: number;
    readonly slewDeg: number;
    readonly windKmh: number | null;
    readonly powerLineClearanceM: number | null;
    readonly heightClearanceM: number | null;
    readonly tieInSpacingM: { readonly valueM: number; readonly provenance: string } | null;
}

type PlannerMode = "tower" | "mobile";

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

function describePick(
    pick: PickEvaluationResult | UserPickEvaluationResult,
    crane: CraneCatalogueEntry | UserSuppliedCrane,
    load: LiftLoad,
): string[] {
    if ("message" in pick) return [pick.message, describeLiftLoad(load)];

    // User-supplied charts carry USER_INPUT provenance and are never labelled SOURCED.
    if (!("sourceId" in pick.capacityProvenance)) {
        return [
            `${formatNumber(pick.loadT, 3)} t load against ${pick.adjustedCapacityT.toFixed(2)} t capacity: ${pick.utilisationPct.toFixed(1)}% used.`,
            describeLiftLoad(load),
            `Chart radius used: ${formatNumber(pick.chartRadiusM)} m for a ${formatNumber(pick.requestedRadiusM)} m hook radius.`,
            "Source: User-supplied load chart.",
            ...(pick.windFactor === 1
                ? []
                : [`${pick.windAssumption.kind}, ${pick.windAssumption.provenance}: ${pick.windAssumption.note}`]),
        ];
    }

    const catalogueCrane = crane as CraneCatalogueEntry;
    const source = catalogueCrane.sources[pick.capacityProvenance.sourceId];
    return [
        `${formatNumber(pick.loadT, 3)} t load against ${pick.adjustedCapacityT.toFixed(2)} t capacity: ${pick.utilisationPct.toFixed(1)}% used.`,
        describeLiftLoad(load),
        `Chart radius used: ${formatNumber(pick.chartRadiusM)} m for a ${formatNumber(pick.requestedRadiusM)} m hook radius.`,
        source ? `Source: ${source.document}, page ${source.page}.` : "Source not recorded.",
        ...(pick.windFactor === 1
            ? []
            : [`${pick.windAssumption.kind}, ${pick.windAssumption.provenance}: ${pick.windAssumption.note}`]),
    ];
}

function slewStatusOf(plan: TowerPlanResult): SlewStatus {
    const statuses = plan.checks.filter((check) => SLEW_CHECK_ID.test(check.id)).map((check) => check.status);
    if (statuses.includes("FAIL")) return "FAIL";
    return statuses.includes("REVIEW") ? "REVIEW" : "PASS";
}

function ringLegend(rings: readonly CraneRing[]): HTMLElement {
    const list = document.createElement("ul");
    list.className = "ring-legend";
    list.setAttribute("aria-label", "Rings around the crane");
    list.append(...rings.map((ring) => {
        const item = document.createElement("li");
        item.dataset.ring = ring.kind;
        const swatch = document.createElement("span");
        swatch.className = "ring-swatch";
        swatch.style.backgroundColor = `#${ring.color.toString(16).padStart(6, "0")}`;
        item.append(swatch, `${ring.label}: ${formatNumber(ring.radiusM)} m`);
        return item;
    }));
    return list;
}

export function createPlannerController({
    root,
    viewport,
    store = createSceneStore(),
}: PlannerControllerOptions): void {
    const projectPanel = requireElement<HTMLElement>(root, "#project-panel-content");
    const propertiesPanel = requireElement<HTMLElement>(root, "#properties-panel-content");
    projectPanel.innerHTML = createProjectPanelMarkup();
    propertiesPanel.innerHTML = createPropertiesPanelMarkup();
    propertiesPanel.className = "planner-content";
    const propertiesHeading = requireElement<HTMLElement>(root, "#properties-heading");
    propertiesHeading.textContent = "Tower lift check";

    const projectName = requireElement<HTMLElement>(root, "#header-project-name");
    const projectFooter = requireElement<HTMLElement>(root, "#project-footer-text");
    const siteError = requireElement<HTMLElement>(root, "#site-error");
    const siteDetails = requireElement<HTMLElement>(root, "#site-details");
    const fileInput = requireElement<HTMLInputElement>(root, "#dxf-file");
    const unitSelect = requireElement<HTMLSelectElement>(root, "#dxf-units");
    const fields = requireElement<HTMLFieldSetElement>(root, "#crane-fields");
    const towerFields = requireElement<HTMLElement>(root, "#tower-fields");
    const mobileFields = requireElement<HTMLElement>(root, "#mobile-fields");
    const chartSourceSelect = requireElement<HTMLSelectElement>(root, "#chart-source-select");
    const catalogueCraneFields = requireElement<HTMLElement>(root, "#catalogue-crane-fields");
    const userSuppliedChartFields = requireElement<HTMLElement>(root, "#user-supplied-chart-fields");
    const userChartError = requireElement<HTMLElement>(root, "#user-chart-error");
    const userCraneName = requireElement<HTMLInputElement>(root, "#user-crane-name");
    const userCraneModelId = requireElement<HTMLInputElement>(root, "#user-crane-model-id");
    const userCraneJibM = requireElement<HTMLInputElement>(root, "#user-crane-jib-m");
    const userCraneMinRadiusM = requireElement<HTMLInputElement>(root, "#user-crane-min-radius-m");
    const userLoadChartRows = requireElement<HTMLTableSectionElement>(root, "#user-load-chart-rows");
    const userAddChartRow = requireElement<HTMLButtonElement>(root, "#user-add-chart-row");
    const userRemoveChartRow = requireElement<HTMLButtonElement>(root, "#user-remove-chart-row");
    const userCsvImport = requireElement<HTMLInputElement>(root, "#user-csv-import");
    const modeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-planner-mode]"));
    const craneSelect = requireElement<HTMLSelectElement>(root, "#crane-select");
    const jibSelect = requireElement<HTMLSelectElement>(root, "#jib-select");
    const clearanceField = requireElement<HTMLElement>(root, "#clearance-field");
    const mobilePowerClearanceField = requireElement<HTMLElement>(root, "#mobile-power-clearance-field");
    const mobileSweepEnabled = requireElement<HTMLInputElement>(root, "#mobile-sweep-enabled");
    const mobileSweepFields = requireElement<HTMLElement>(root, "#mobile-sweep-fields");
    const mobileSlewInput = requireElement<HTMLInputElement>(root, "#mobile-slew");
    const moveCraneButton = requireElement<HTMLButtonElement>(root, "#move-crane");
    const interactionHint = requireElement<HTMLElement>(root, "#viewport-interaction-hint");
    const sampleNote = requireElement<HTMLElement>(root, "#sample-note");
    const resultMessage = requireElement<HTMLElement>(root, "#result-message");
    const results = requireElement<HTMLElement>(root, "#results");
    const loadModeSelect = requireElement<HTMLSelectElement>(root, "#load-mode");
    const suspendedFields = requireElement<HTMLElement>(root, "#suspended-fields");
    const reportControls = requireElement<HTMLElement>(root, "#report-controls");
    const reportAuthor = requireElement<HTMLInputElement>(root, "#report-author");
    const reportError = requireElement<HTMLElement>(root, "#report-error");
    let assessed: Omit<TowerReportInput, "author" | "date"> | null = null;
    const inputs = {
        mastX: requireElement<HTMLInputElement>(root, "#mast-x"),
        mastY: requireElement<HTMLInputElement>(root, "#mast-y"),
        payloadT: requireElement<HTMLInputElement>(root, "#load-t"),
        riggingT: requireElement<HTMLInputElement>(root, "#rigging-t"),
        hookBlockT: requireElement<HTMLInputElement>(root, "#hook-block-t"),
        radiusM: requireElement<HTMLInputElement>(root, "#radius-m"),
        slewDeg: requireElement<HTMLInputElement>(root, "#slew-deg"),
        windKmh: requireElement<HTMLInputElement>(root, "#wind-kmh"),
        clearanceM: requireElement<HTMLInputElement>(root, "#clearance-m"),
        heightClearanceM: requireElement<HTMLInputElement>(root, "#height-clearance-m"),
        tieInSpacingM: requireElement<HTMLInputElement>(root, "#tie-in-spacing-m"),
    };
    const mobileInputs = {
        x: requireElement<HTMLInputElement>(root, "#mobile-x"),
        y: requireElement<HTMLInputElement>(root, "#mobile-y"),
        boomLengthM: requireElement<HTMLInputElement>(root, "#mobile-boom-length"),
        boomRadiusM: requireElement<HTMLInputElement>(root, "#mobile-boom-radius"),
        elevationDeg: requireElement<HTMLInputElement>(root, "#mobile-elevation"),
        slewDeg: requireElement<HTMLInputElement>(root, "#mobile-slew"),
        buildingClearanceM: requireElement<HTMLInputElement>(root, "#mobile-building-clearance"),
        powerLineClearanceM: requireElement<HTMLInputElement>(root, "#mobile-power-clearance"),
        sweepStartDeg: requireElement<HTMLInputElement>(root, "#mobile-sweep-start"),
        sweepEndDeg: requireElement<HTMLInputElement>(root, "#mobile-sweep-end"),
        sweepStepDeg: requireElement<HTMLInputElement>(root, "#mobile-sweep-step"),
    };

    const catalogue = loadTowerCatalogue();
    const cranes = catalogue.ok ? catalogue.catalogue.cranes : [];
    let plannerMode: PlannerMode = "tower";
    let chartSource: "catalogue" | "user-supplied" = "catalogue";
    let userChartPoints: { readonly radiusM: number; readonly capacityT: number }[] = [];
    let assessedUserChart: {
        readonly chart: UserSuppliedCrane;
        readonly pick: UserPickEvaluationResult;
        readonly load: LiftLoad;
        readonly slewDeg: number;
    } | null = null;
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

    const setLoadMode = (mode: LiftLoadMode): void => {
        loadModeSelect.value = mode;
        suspendedFields.hidden = mode === "payload_only";
    };

    const readLoad = (): LiftLoad => {
        const payloadT = readRequired(inputs.payloadT, "the payload");
        if (loadModeSelect.value === "payload_only") return { mode: "payload_only", payloadT };
        return {
            mode: "total_suspended",
            payloadT,
            riggingT: readRequired(inputs.riggingT, "the rigging mass (0 if none)"),
            hookBlockT: readRequired(inputs.hookBlockT, "the hook block mass (0 if none)"),
        };
    };

    const readInputs = (): LiftInputs => ({
        positionM: { x: readRequired(inputs.mastX, "the mast X position"), y: readRequired(inputs.mastY, "the mast Y position") },
        load: readLoad(),
        radiusM: readRequired(inputs.radiusM, "the hook radius"),
        slewDeg: readOptional(inputs.slewDeg, "jib direction", () => true) ?? 0,
        windKmh: readOptional(inputs.windKmh, "wind speed", (value) => value >= 0),
        powerLineClearanceM: clearanceField.hidden
            ? null
            : readOptional(inputs.clearanceM, "power-line clearance above 0 m", (value) => value > 0),
        heightClearanceM: readOptional(inputs.heightClearanceM, "height clearance above 0 m", (value) => value > 0),
        tieInSpacingM: (() => {
            const valueM = readOptional(
                inputs.tieInSpacingM,
                `tie-in spacing of at least ${MIN_TIE_IN_SPACING_M} m`,
                (value) => value >= MIN_TIE_IN_SPACING_M,
            );
            return valueM === null ? null : { valueM, provenance: "INDICATIVE user-provided tie-in spacing rule" };
        })(),
    });

    const showCrane = (crane: CraneCatalogueEntry, jibM: number, lift: LiftInputs, plan: TowerPlanResult): CraneRing[] => {
        const row = crane.loadChart.find((candidate) => candidate.jibM.value === jibM);
        if (crane.craneType !== "trolley-jib" || !row) return [];
        const options = {
            positionM: lift.positionM,
            jibM,
            slewDeg: lift.slewDeg,
            hookRadiusM: Math.min(Math.max(lift.radiusM, row.minRadiusM.value), jibM),
            minHookRadiusM: row.minRadiusM.value,
            counterJibRadiusM: statedValue(crane.dimensions.counterJibRadiusM),
            mastWidthM: statedValue(crane.dimensions.mastWidthM),
            heightM: resolveHeightUnderHookM(crane, jibM).valueM,
            slewStatus: slewStatusOf(plan),
        };
        craneObject = buildCraneGroup(options);
        craneObject.name = "Schematic crane";
        viewport.addObject(craneObject);
        return craneRings(options);
    };

    const showResults = (plan: TowerPlanResult, crane: CraneCatalogueEntry, load: LiftLoad, rings: readonly CraneRing[]): void => {
        results.replaceChildren(
            resultRow(plan.pick.status, "Load against crane capacity", describePick(plan.pick, crane, load)),
            ...plan.checks.map((check) => resultRow(check.status, check.title, [check.message])),
            ...(rings.length > 0 ? [ringLegend(rings)] : []),
            textElement("p", SLEW_RADIUS_NOTE, "field-note"),
            textElement(
                "p",
                craneObject
                    ? "The crane in the 3D view is a schematic, not its real shape."
                    : "The 3D view does not draw luffing cranes yet, and slew checks are not performed for them.",
                "field-note",
            ),
            textElement("p", PLANNING_DISCLAIMER, "results-disclaimer"),
        );
    };

    let dragStart: { readonly pointer: Point2DM; readonly mast: Point2DM } | null = null;
    let movingCrane = false;
    const canMoveCrane = (): boolean =>
        Boolean(viewport.setGroundDrag) && plannerMode === "tower" && viewport.getViewMode() === "plan" && craneObject !== null;

    const syncMoveCraneUi = (): void => {
        const isPlan = viewport.getViewMode() === "plan";
        moveCraneButton.disabled = !canMoveCrane();
        moveCraneButton.setAttribute("aria-pressed", movingCrane ? "true" : "false");
        moveCraneButton.title = isPlan ? "Drag on the plan to move the crane" : "Switch to Plan view to move the crane";
        interactionHint.textContent = movingCrane
            ? "Drag to move the crane. Esc to stop."
            : isPlan
              ? "Drag to pan; scroll or pinch to zoom."
              : "Orbit · pan · zoom";
    };

    const setMovingCrane = (on: boolean): void => {
        const next = on && canMoveCrane();
        if (next !== movingCrane) {
            movingCrane = next;
            dragStart = null;
            viewport.setGroundDrag?.(next ? craneDrag : null);
        }
        syncMoveCraneUi();
    };

    const craneDrag: GroundDragHandler = {
        onStart: (pointer) => {
            dragStart = { pointer, mast: { x: Number(inputs.mastX.value), y: Number(inputs.mastY.value) } };
        },
        onMove: (pointer) => {
            if (!dragStart) return;
            inputs.mastX.value = String(Number((dragStart.mast.x + pointer.x - dragStart.pointer.x).toFixed(1)));
            inputs.mastY.value = String(Number((dragStart.mast.y + pointer.y - dragStart.pointer.y).toFixed(1)));
            recalculate();
        },
        onEnd: () => { dragStart = null; },
    };

    const showMobileResults = (clearance: BoomClearanceResult, sweep?: SwingSweepResult): void => {
        const readout = document.createElement("div");
        readout.className = "clearance-readout";
        readout.dataset.status = sweep ? sweep.overallStatus : clearance.overallStatus;

        const minDistance = sweep ? sweep.worstDistanceM : clearance.minimumDistanceM;
        const minText = minDistance === null
            ? "No obstacles checked"
            : sweep
              ? `${minDistance.toFixed(3)} m at ${sweep.worstSlewDeg.toFixed(1)}°`
              : `${minDistance.toFixed(3)} m`;
        const nearest = sweep ? sweep.worstObstacle : clearance.nearestObstacle;
        const nearestText = nearest
            ? `${sweep ? "Critical (smallest margin to its limit)" : "Nearest"}: ${nearest.label} (${nearest.distanceM.toFixed(3)} m)`
            : "No obstacles with known geometry.";
        const collides = sweep ? sweep.collides : clearance.collides;
        const underClearance = sweep ? sweep.underClearance : clearance.underClearance;
        const overallStatus = sweep ? sweep.overallStatus : clearance.overallStatus;
        const summaryStatus = collides
            ? "Collision (0.000 m)"
            : underClearance
              ? "Below clearance limit"
              : overallStatus === "PASS"
                ? "Meets clearance limits"
                : sweep && sweep.guaranteedMarginM !== null && sweep.guaranteedMarginM < 0
                  ? "Not guaranteed between samples"
                  : "Threshold not checked";

        const badge = textElement("span", overallStatus.replaceAll("_", " "), "check-status");
        const valueEl = textElement("span", minText, "clearance-readout-value");
        const heading = document.createElement("div");
        heading.className = "check-heading";
        heading.append(badge, valueEl);
        readout.append(
            textElement("p", sweep ? "Worst 3D distance along swing" : "Minimum 3D distance", "clearance-readout-label"),
            heading,
            textElement("p", `${summaryStatus}. ${nearestText}`),
            ...(sweep
                ? [
                      textElement(
                          "p",
                          `Sweep ${formatNumber(sweep.startSlewDeg, 1)}° → ${formatNumber(sweep.endSlewDeg, 1)}° (step ${formatNumber(sweep.stepDeg, 1)}°, ${sweep.coarseSampleCount} coarse / ${sweep.totalEvaluations} total evaluations). The boom turns directly from pick to set: ${formatNumber(Math.abs(sweep.spanDeg), 1)}° ${sweep.spanDeg < 0 ? "clockwise" : "counter-clockwise"}.`,
                          "field-note",
                      ),
                      ...(sweep.capReached
                          ? [
                                textElement(
                                    "p",
                                    `Warning: refinement stopped at the ${MAX_SWEEP_SAMPLES}-evaluation limit, so clearance between samples is not guaranteed. Use a larger step or a shorter swing.`,
                                    "field-note",
                                ),
                            ]
                          : []),
                  ]
                : []),
        );

        const obstacleRows = clearance.obstacles.map((item) => {
            const limitText = item.requiredClearanceM === null
                ? "no limit entered"
                : `limit ${formatNumber(item.requiredClearanceM)} m`;
            const detail = item.collides
                ? `Gap: 0.000 m (collides; ${limitText}).`
                : item.highlightRed
                  ? `Gap: ${item.distanceM.toFixed(3)} m — ${item.shortfallM.toFixed(3)} m below ${limitText}.`
                  : `Gap: ${item.distanceM.toFixed(3)} m (${limitText}).`;
            return resultRow(item.status, item.label, [detail]);
        });

        const skippedRows = clearance.skippedBuildings.map((item) =>
            resultRow("NOT_CHECKED", item.label, ["Skipped: height unknown."]),
        );

        results.replaceChildren(
            readout,
            ...obstacleRows,
            ...skippedRows,
            textElement(
                "p",
                `INDICATIVE boom pivot: offset ${INDICATIVE_BOOM_PIVOT_OFFSET_M} m, height ${INDICATIVE_BOOM_PIVOT_HEIGHT_M} m above z = 0. Horizontal working radius: ${clearance.boom.horizontalRadiusM.toFixed(2)} m.`,
                "field-note",
            ),
            textElement("p", MOBILE_BUILDING_NOTE, "field-note"),
            textElement("p", MOBILE_SCOPE_NOTE, "field-note"),
            textElement("p", PLANNING_DISCLAIMER, "results-disclaimer"),
        );
    };

    const recalculateMobile = (scene: SiteScene): void => {
        const positionM = {
            x: readRequired(mobileInputs.x, "the crane X position"),
            y: readRequired(mobileInputs.y, "the crane Y position"),
        };
        const boomLengthM = readRequired(mobileInputs.boomLengthM, "the boom length");
        const boomRadiusM = readRequired(mobileInputs.boomRadiusM, "the boom radius");
        const elevationDeg = readRequired(mobileInputs.elevationDeg, "the boom elevation");
        if (boomLengthM <= 0) throw new RangeError("Enter a boom length above 0 m.");
        // A real boom has a radius, and the M8 placement module also needs one above 0.
        // The M6 function itself still accepts 0 (a line), as the M5 kernel does.
        if (boomRadiusM <= 0) throw new RangeError("Enter a boom tube radius above 0 m.");
        if (boomRadiusM > boomLengthM) {
            throw new RangeError(
                `The boom tube radius (${formatNumber(boomRadiusM)} m) cannot be larger than the boom length (${formatNumber(boomLengthM)} m).`,
            );
        }
        if (elevationDeg < 0 || elevationDeg > 90) throw new RangeError("Enter a boom elevation from 0° to 90°.");
        const buildingClearanceM = readOptional(
            mobileInputs.buildingClearanceM,
            "building clearance (0 m or more)",
            (value) => value >= 0,
        );
        const powerLineClearanceM = mobilePowerClearanceField.hidden
            ? null
            : readOptional(mobileInputs.powerLineClearanceM, "power-line clearance (0 m or more)", (value) => value >= 0);

        if (mobileSweepEnabled.checked) {
            const startSlewDeg = readRequired(mobileInputs.sweepStartDeg, "the pick slew angle");
            const endSlewDeg = readRequired(mobileInputs.sweepEndDeg, "the set slew angle");
            const stepDeg = readRequired(mobileInputs.sweepStepDeg, "the sweep step angle");
            if (stepDeg < 2 || stepDeg > 5) throw new RangeError("Enter a sweep step from 2° to 5°.");
            const sweep = sweepBoomClearance({
                scene,
                boom: { positionM, boomLengthM, boomRadiusM, elevationDeg },
                startSlewDeg,
                endSlewDeg,
                stepDeg,
                buildingClearanceM,
                powerLineClearanceM,
            });
            craneObject = buildMobileBoomGroup(sweep.worstResult, {
                startSlewDeg: sweep.startSlewDeg,
                spanDeg: sweep.spanDeg,
            });
            viewport.addObject(craneObject);
            showMobileResults(sweep.worstResult, sweep);
            return;
        }

        const slewDeg = readRequired(mobileInputs.slewDeg, "the slew angle");
        const clearance = evaluateBoomClearance({
            scene,
            boom: { positionM, boomLengthM, boomRadiusM, elevationDeg, slewDeg },
            buildingClearanceM,
            powerLineClearanceM,
        });
        craneObject = buildMobileBoomGroup(clearance);
        viewport.addObject(craneObject);
        showMobileResults(clearance);
    };

    const showUserChartResults = (
        pick: UserPickEvaluationResult,
        chart: UserSuppliedCrane,
        lift: LiftInputs,
    ): void => {
        results.replaceChildren();
        if ("message" in pick) {
            results.appendChild(
                resultRow(pick.status, "Load against crane capacity", [pick.message]),
            );
        } else {
            results.appendChild(
                resultRow(pick.status, "Load against crane capacity", describePick(pick, chart, lift.load)),
            );
            // Visible USER INPUT badge so the provenance is unambiguous.
            if (!("sourceId" in pick.capacityProvenance)) {
                const badge = document.createElement("span");
                badge.className = "badge badge-user-input";
                badge.textContent = "USER INPUT";
                badge.title = "Load chart supplied by the user, not from a manufacturer catalogue.";
                results.appendChild(badge);
            }
        }
        results.appendChild(
            textElement(
                "p",
                "Site checks (oversail, height clearance, etc.) are not available for user-supplied cranes because crane geometry and configuration are not defined.",
                "field-note",
            ),
        );
        results.appendChild(
            textElement("p", PLANNING_DISCLAIMER, "results-disclaimer"),
        );
    };

    const recalculateUserChart = (): void => {
        results.replaceChildren();
        resultMessage.textContent = "";
        userChartError.hidden = true;

        const name = userCraneName.value.trim();
        const modelId = userCraneModelId.value.trim();
        const jibM = Number(userCraneJibM.value);
        const minRadiusM = Number(userCraneMinRadiusM.value);

        const validation = validateUserSuppliedCrane({
            id: "user-supplied",
            name,
            modelId,
            jibM: Number.isFinite(jibM) && jibM > 0 ? jibM : null,
            minRadiusM: Number.isFinite(minRadiusM) && minRadiusM > 0 ? minRadiusM : null,
            points: userChartPoints,
        });

        if (!validation.ok) {
            userChartError.textContent = validation.errors
                .map((e) => `${e.path}: ${e.message}`)
                .join(" ");
            userChartError.hidden = false;
            resultMessage.textContent = "Fix chart validation errors above.";
            reportControls.hidden = true;
            assessedUserChart = null;
            return;
        }

        const chart = validation.chart;
        const lift = readInputs();
        const pick = evaluatePickUserChart(chart, {
            radiusM: lift.radiusM,
            loadT: assessedLoadT(lift.load),
            windKmh: lift.windKmh,
        });

        showUserChartResults(pick, chart, lift);
        assessedUserChart = { chart, pick, load: lift.load, slewDeg: lift.slewDeg };
        reportControls.hidden = false;
    };

    const recalculate = (): void => {
        if (craneObject) viewport.removeObject(craneObject);
        craneObject = null;
        results.replaceChildren();
        resultMessage.textContent = "";
        assessed = null;
        assessedUserChart = null;
        reportControls.hidden = true;
        reportError.hidden = true;

        const scene = store.getScene();
        if (!scene) {
            resultMessage.textContent = "Load a site to start.";
            return;
        }

        try {
            if (plannerMode === "mobile") {
                recalculateMobile(scene);
                return;
            }
            if (chartSource === "user-supplied") {
                recalculateUserChart();
                return;
            }
            const crane = selectedCrane();
            if (!crane) return;
            const lift = readInputs();
            const jibM = Number(jibSelect.value);
            const { load, slewDeg, ...limits } = lift;
            const input: TowerPlanInput = { scene, crane, jibM, ...limits, loadT: assessedLoadT(load) };
            const plan = evaluateTowerPlan(input);
            showResults(plan, crane, load, showCrane(crane, jibM, lift, plan));
            assessed = { input, plan, load, slewDeg };
            reportControls.hidden = false;
        } catch (error) {
            resultMessage.textContent = errorMessage(error);
        } finally {
            setMovingCrane(movingCrane);
        }
    };

    const openReport = (): void => {
        const author = reportAuthor.value.trim();
        const now = new Date();
        const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
        reportError.hidden = true;
        try {
            if (author === "") throw new RangeError("Enter who prepared the report.");

            if (assessedUserChart !== null) {
                const { chart, pick, load } = assessedUserChart;
                const loadT = assessedLoadT(load);
                const windFactor = pick.windFactor ?? 1;

                // A failed capacity lookup has no usable capacity or chart radius
                // (capacityT is null on failure, a number on success).
                // Report the failure accurately instead of fabricating zero values.
                if (pick.capacityT === null) {
                    const capacityLine = `Capacity was not assessed: ${pick.message}. Requested radius ${(pick.requestedRadiusM ?? 0).toFixed(2)} m is outside the user-supplied chart range.`;
                    const reportData = {
                        metadata: {
                            product: "tower-planner" as const,
                            title: "Tower crane lift check",
                            projectName: store.getScene()?.name ?? "Untitled project",
                            author,
                            date,
                        },
                        layout: "compact" as const,
                        verdict: "FAIL" as const,
                        verdictSummary: `Capacity check: ${pick.status}. ${capacityLine}`,
                        sections: [
                            {
                                heading: "Lift",
                                rows: [
                                    {
                                        label: "Crane",
                                        value: `${chart.name}, ${chart.loadChart[0]?.jibM ?? 0} m jib`,
                                        status: "INFO" as const,
                                        source: "User-supplied crane",
                                        sourceStatus: "USER_INPUT" as const,
                                    },
                                    {
                                        label: "Load",
                                        value: describeLiftLoad(load),
                                        status: "INFO" as const,
                                        source: "Entered by the user",
                                        sourceStatus: "INDICATIVE" as const,
                                    },
                                    {
                                        label: "Hook radius",
                                        value: `${(pick.requestedRadiusM ?? 0).toFixed(2)} m`,
                                        status: "INFO" as const,
                                        source: "Entered by the user",
                                        sourceStatus: "INDICATIVE" as const,
                                    },
                                    {
                                        label: "Wind",
                                        value: inputs.windKmh.value.trim() === "" ? "Not entered" : `${Number(inputs.windKmh.value.trim())} km/h`,
                                        status: "INFO" as const,
                                        source: "Entered by the user",
                                        sourceStatus: "INDICATIVE" as const,
                                    },
                                ],
                            },
                            {
                                heading: "Checks",
                                rows: [
                                    {
                                        label: "Load against crane capacity",
                                        value: capacityLine,
                                        status: pick.status,
                                        source: "User-supplied load chart",
                                        sourceStatus: "USER_INPUT" as const,
                                    },
                                ],
                            },
                        ],
                        assumptions: [
                            "Capacity is taken from the user-supplied load chart for the selected jib, at the requested radius or the next larger published radius. Nothing is interpolated.",
                            ...(windFactor !== 1
                                ? [`Wind derating applied: factor ${windFactor}. This is a project assumption, not a manufacturer-published limit.`]
                                : []),
                        ],
                        sources: ["Load chart: User-supplied load chart."],
                    } as ReportData;
                    if (!openReportPrintWindow(reportData)) {
                        throw new Error("The browser blocked the report window. Allow pop-ups for this page, then try again.");
                    }
                    return;
                }

                // Pick succeeded: capacityT is a number.
                const radiusM = pick.requestedRadiusM;
                const capacityT = pick.capacityT;
                const adjustedCapacityT = pick.adjustedCapacityT;
                const utilisationPct = pick.utilisationPct;
                const chartRadiusM = pick.chartRadiusM;
                const method = pick.method ?? "EXACT";

                const capacityLine = windFactor === 1
                    ? `${loadT.toFixed(3)} t against ${capacityT.toFixed(2)} t capacity: ${utilisationPct.toFixed(1)}% used. Chart radius ${chartRadiusM.toFixed(2)} m for a ${radiusM.toFixed(2)} m hook radius (${method}).`
                    : `${loadT.toFixed(3)} t against ${capacityT.toFixed(2)} t capacity and ${adjustedCapacityT.toFixed(2)} t wind-adjusted capacity: ${utilisationPct.toFixed(1)}% used. Chart radius ${chartRadiusM.toFixed(2)} m for a ${radiusM.toFixed(2)} m hook radius (${method}).`;

                const windKmhValue = inputs.windKmh.value.trim();
                const windKmh = windKmhValue === "" ? null : Number(windKmhValue);

                const reportData = {
                    metadata: {
                        product: "tower-planner" as const,
                        title: "Tower crane lift check",
                        projectName: store.getScene()?.name ?? "Untitled project",
                        author,
                        date,
                    },
                    layout: "compact" as const,
                    verdict: (status === "PASS" ? "PASS" : "FAIL") as "PASS" | "FAIL",
                    verdictSummary: `Capacity check: ${status}. ${capacityLine}`,
                    sections: [
                        {
                            heading: "Lift",
                            rows: [
                                {
                                    label: "Crane",
                                    value: `${chart.name}, ${chart.loadChart[0]?.jibM ?? 0} m jib`,
                                    status: "INFO" as const,
                                    source: "User-supplied crane",
                                    sourceStatus: "USER_INPUT" as const,
                                },
                                {
                                    label: "Load",
                                    value: describeLiftLoad(load),
                                    status: "INFO" as const,
                                    source: "Entered by the user",
                                    sourceStatus: "INDICATIVE" as const,
                                },
                                {
                                    label: "Hook radius",
                                    value: `${radiusM.toFixed(2)} m`,
                                    status: "INFO" as const,
                                    source: "Entered by the user",
                                    sourceStatus: "INDICATIVE" as const,
                                },
                                {
                                    label: "Wind",
                                    value: windKmh === null ? "Not entered" : `${windKmh} km/h`,
                                    status: "INFO" as const,
                                    source: "Entered by the user",
                                    sourceStatus: "INDICATIVE" as const,
                                },
                            ],
                        },
                        {
                            heading: "Checks",
                            rows: [
                                {
                                    label: "Load against crane capacity",
                                    value: capacityLine,
                                    status,
                                    source: "User-supplied load chart",
                                    sourceStatus: "USER_INPUT" as const,
                                },
                            ],
                        },
                    ],
                    assumptions: [
                        "Capacity is taken from the user-supplied load chart for the selected jib, at the requested radius or the next larger published radius. Nothing is interpolated.",
                        ...(windFactor !== 1
                            ? [`Wind derating applied: factor ${windFactor}. This is a project assumption, not a manufacturer-published limit.`]
                            : []),
                    ],
                    sources: ["Load chart: User-supplied load chart."],
                } as ReportData;
                if (!openReportPrintWindow(reportData)) {
                    throw new Error("The browser blocked the report window. Allow pop-ups for this page, then try again.");
                }
                return;
            }

            if (!assessed) return;
            if (!openReportPrintWindow(buildTowerReport({ ...assessed, author, date }))) {
                throw new Error("The browser blocked the report window. Allow pop-ups for this page, then try again.");
            }
        } catch (error) {
            reportError.textContent = errorMessage(error);
            reportError.hidden = false;
        }
    };

    const setPlannerMode = (mode: PlannerMode): void => {
        plannerMode = mode;
        const isMobile = mode === "mobile";
        towerFields.hidden = isMobile;
        mobileFields.hidden = !isMobile;
        propertiesHeading.textContent = isMobile
            ? mobileSweepEnabled.checked
                ? "Mobile swing sweep"
                : "Mobile boom clearance"
            : "Tower lift check";
        for (const button of modeButtons) {
            const active = button.dataset.plannerMode === mode;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", active ? "true" : "false");
        }
        const hasScene = Boolean(store.getScene());
        fields.disabled = isMobile ? !hasScene : !hasScene || !catalogue.ok;
        recalculate();
    };

    const updateJibs = (): void => {
        const crane = selectedCrane();
        if (!crane) return;
        jibSelect.replaceChildren(
            ...crane.loadChart.map((row) => optionElement(formatNumber(row.jibM.value), String(row.jibM.value))),
        );
        jibSelect.value = String(crane.defaultJibM.value);
    };

    const syncChartSourceUI = (): void => {
        const isUserSupplied = chartSource === "user-supplied";
        catalogueCraneFields.hidden = isUserSupplied;
        userSuppliedChartFields.hidden = !isUserSupplied;
        jibSelect.disabled = isUserSupplied;
        craneSelect.disabled = isUserSupplied;
    };

    const renderChartRows = (): void => {
        userLoadChartRows.replaceChildren();
        for (let rowIndex = 0; rowIndex < userChartPoints.length; rowIndex += 1) {
            const point = userChartPoints[rowIndex];
            if (point === undefined) continue;
            const tr = document.createElement("tr");
            const radiusTd = document.createElement("td");
            const radiusInput = document.createElement("input");
            radiusInput.type = "number";
            radiusInput.step = "any";
            radiusInput.value = String(point.radiusM);
            radiusInput.addEventListener("change", () => {
                const v = Number(radiusInput.value);
                if (Number.isFinite(v)) {
                    userChartPoints = userChartPoints.map((p, index) =>
                        index === rowIndex
                            ? { radiusM: v, capacityT: p.capacityT }
                            : p,
                    );
                    renderChartRows();
                    recalculate();
                    const inputs = userLoadChartRows.querySelectorAll("input");
                    if (inputs[rowIndex * 2]) {
                        (inputs[rowIndex * 2] as HTMLInputElement).focus();
                    }
                }
            });
            radiusTd.appendChild(radiusInput);
            tr.appendChild(radiusTd);
            const capacityTd = document.createElement("td");
            const capacityInput = document.createElement("input");
            capacityInput.type = "number";
            capacityInput.step = "any";
            capacityInput.value = String(point.capacityT);
            capacityInput.addEventListener("change", () => {
                const v = Number(capacityInput.value);
                if (Number.isFinite(v)) {
                    userChartPoints = userChartPoints.map((p, index) =>
                        index === rowIndex
                            ? { radiusM: p.radiusM, capacityT: v }
                            : p,
                    );
                    renderChartRows();
                    recalculate();
                    const inputs = userLoadChartRows.querySelectorAll("input");
                    if (inputs[rowIndex * 2 + 1]) {
                        (inputs[rowIndex * 2 + 1] as HTMLInputElement).focus();
                    }
                }
            });
            capacityTd.appendChild(capacityInput);
            tr.appendChild(capacityTd);
            userLoadChartRows.appendChild(tr);
        }
    };

    const addChartRow = (): void => {
        userChartPoints = [...userChartPoints, { radiusM: 0, capacityT: 0 }];
        renderChartRows();
    };

    const removeChartRow = (): void => {
        if (userChartPoints.length === 0) return;
        userChartPoints = userChartPoints.slice(0, -1);
        renderChartRows();
    };

    const loadSite = (dxfText: string, name: string, sample: SampleSite | null, unitOverride?: UnitOverride): void => {
        // Parse and build first, so a bad file leaves the current site untouched.
        const scene = importSiteFromDxf(dxfText, unitOverride ? { name, unitOverride } : { name });
        const nextSite = buildSiteGroup(scene);
        nextSite.name = "Site";

        // A replacement site invalidates any measurement on the previous ground plane.
        viewport.clearMeasurement();
        setMovingCrane(false);
        viewport.removeReferenceObject();
        if (siteObject) viewport.removeObject(siteObject);
        siteObject = nextSite;
        viewport.addObject(nextSite);
        viewport.frameBounds(computeSceneBoundsM(scene));
        store.setScene(scene);

        for (const input of Object.values(inputs)) input.value = "";
        setLoadMode("payload_only");
        for (const input of Object.values(mobileInputs)) input.value = "";
        if (sample) {
            const { lift, mobileBoom } = sample;
            inputs.mastX.value = String(lift.mastX);
            inputs.mastY.value = String(lift.mastY);
            inputs.payloadT.value = String(lift.loadT);
            inputs.radiusM.value = String(lift.radiusM);
            inputs.clearanceM.value = String(lift.clearanceM);
            inputs.heightClearanceM.value = String(lift.heightClearanceM);
            mobileInputs.powerLineClearanceM.value = String(lift.clearanceM);
            if (mobileBoom) {
                mobileInputs.x.value = String(mobileBoom.x);
                mobileInputs.y.value = String(mobileBoom.y);
                mobileInputs.boomLengthM.value = String(mobileBoom.boomLengthM);
                mobileInputs.boomRadiusM.value = String(mobileBoom.boomRadiusM);
                mobileInputs.elevationDeg.value = String(mobileBoom.elevationDeg);
                mobileInputs.slewDeg.value = String(mobileBoom.slewDeg);
                mobileInputs.buildingClearanceM.value = String(mobileBoom.buildingClearanceM);
                mobileInputs.sweepStartDeg.value = String(mobileBoom.sweepStartDeg);
                mobileInputs.sweepEndDeg.value = String(mobileBoom.sweepEndDeg);
                mobileInputs.sweepStepDeg.value = String(mobileBoom.sweepStepDeg);
            }
        }
        const needsPowerClearance = scene.powerLines.some((line) => line.clearanceM === null);
        clearanceField.hidden = !needsPowerClearance;
        mobilePowerClearanceField.hidden = !needsPowerClearance;
        sampleNote.hidden = sample === null;
        fields.disabled = plannerMode === "mobile" ? false : !catalogue.ok;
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
        tryLoadSite(() => loadSite(text, file.name.replace(/\.dxf$/i, ""), null, unit || undefined));
    };

    const viewModeButtons = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-view-mode]"));
    const viewportHeading = requireElement<HTMLElement>(root, "#viewport-heading");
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
        setMovingCrane(false);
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
        setMovingCrane(false);
        viewport.beginMeasurement();
        syncMeasurementUi();
    });
    measurementClearButton.addEventListener("click", () => {
        viewport.clearMeasurement();
        syncMeasurementUi();
    });

    moveCraneButton.addEventListener("click", () => {
        if (!movingCrane) viewport.clearMeasurement();
        setMovingCrane(!movingCrane);
    });
    root.ownerDocument.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && movingCrane) setMovingCrane(false);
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
    syncChartSourceUI();

    const loadSample = (sample: SampleSite): void => {
        loadSequence += 1;
        lastFile = null;
        unitSelect.value = "";
        tryLoadSite(() => loadSite(sample.dxf, sample.name, sample));
    };
    requireElement<HTMLButtonElement>(root, "#load-low-rise").addEventListener("click", () => loadSample(LOW_RISE_SAMPLE));
    requireElement<HTMLButtonElement>(root, "#load-sample").addEventListener("click", () => loadSample(HIGH_RISE_SAMPLE));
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
    chartSourceSelect.addEventListener("change", () => {
        chartSource = chartSourceSelect.value as "catalogue" | "user-supplied";
        syncChartSourceUI();
        userChartPoints = [];
        userChartError.hidden = true;
        renderChartRows();
        recalculate();
    });
    userAddChartRow.addEventListener("click", () => {
        addChartRow();
        recalculate();
    });
    userRemoveChartRow.addEventListener("click", () => {
        removeChartRow();
        recalculate();
    });
    userCsvImport.addEventListener("change", async () => {
        const file = userCsvImport.files?.[0] ?? null;
        if (file === null) return;
        try {
            const text = await file.text();
            const parsed = parseCsvLoadChart(text);
            if (!parsed.ok) {
                userChartError.textContent = parsed.error;
                userChartError.hidden = false;
                userChartPoints = [];
                renderChartRows();
                return;
            }
            userChartPoints = [...parsed.points];
            userChartError.hidden = true;
            renderChartRows();
            recalculate();
        } catch (error) {
            userChartError.textContent = `Failed to read CSV file: ${error instanceof Error ? error.message : String(error)}`;
            userChartError.hidden = false;
        }
        userCsvImport.value = "";
    });
    requireElement<HTMLButtonElement>(root, "#open-report").addEventListener("click", openReport);
    loadModeSelect.addEventListener("change", () => {
        setLoadMode(loadModeSelect.value as LiftLoadMode);
        recalculate();
    });
    // A sweep can take tens of milliseconds, so typing in a Mobile field with the sweep on waits for a short
    // pause (or for the field to be committed with Tab/Enter) instead of recalculating on every key press.
    let sweepTimer: ReturnType<typeof setTimeout> | undefined;
    const recalculateNow = (): void => {
        if (sweepTimer !== undefined) clearTimeout(sweepTimer);
        sweepTimer = undefined;
        recalculate();
    };
    const recalculateSoon = (): void => {
        if (plannerMode !== "mobile" || !mobileSweepEnabled.checked) {
            recalculateNow();
            return;
        }
        if (sweepTimer !== undefined) clearTimeout(sweepTimer);
        sweepTimer = setTimeout(recalculateNow, SWEEP_RECALCULATION_DELAY_MS);
    };
    for (const input of Object.values(inputs)) input.addEventListener("input", recalculate);
    for (const input of Object.values(mobileInputs)) {
        input.addEventListener("input", recalculateSoon);
        input.addEventListener("change", recalculateNow);
    }
    mobileSweepEnabled.addEventListener("change", () => {
        mobileSweepFields.hidden = !mobileSweepEnabled.checked;
        mobileSlewInput.disabled = mobileSweepEnabled.checked;
        if (plannerMode === "mobile") {
            propertiesHeading.textContent = mobileSweepEnabled.checked
                ? "Mobile swing sweep"
                : "Mobile boom clearance";
        }
        recalculateNow();
    });
    for (const button of modeButtons) {
        button.addEventListener("click", () => {
            const mode = button.dataset.plannerMode;
            if (mode === "tower" || mode === "mobile") setPlannerMode(mode);
        });
    }
    root.querySelectorAll<HTMLButtonElement>("[data-scroll-target]").forEach((button) => {
        button.addEventListener("click", () => {
            const section = requireElement<HTMLElement>(root, `#${button.dataset.scrollTarget}`);
            section.scrollIntoView({ block: "start" });
            section.focus({ preventScroll: true });
        });
    });
}
