import { SLEW_RADIUS_NOTE, resolveHeightUnderHookM } from "../planning/towerPlan";
import type { PlanCheck, TowerPlanInput, TowerPlanResult } from "../planning/towerPlan";
import { describeLiftLoad } from "../tower/liftLoad";
import type { LiftLoad } from "../tower/liftLoad";
import { SIMULATED_WIND_ASSUMPTION } from "../tower/pick";
import type {
    PickEvaluationResult,
    UserPickEvaluationResult,
} from "../tower/pick";
import type { CraneCatalogueEntry, SourceMetadata } from "../tower/types";
import { STATUS_SEVERITY } from "./reportBuilder";
import { drawTowerPlan } from "./towerPlanSvg";
import type { ReportData, ReportMetricRow, ReportStatus } from "./types";

export interface TowerReportInput {
    readonly input: TowerPlanInput;
    readonly plan: TowerPlanResult;
    readonly load: LiftLoad;
    readonly slewDeg: number;
    readonly author: string;
    /** Calendar date as YYYY-MM-DD. */
    readonly date: string;
}

const ENTERED = "Entered by the user";
const metres = (value: number): string => `${Number(value.toFixed(2))} m`;
const describeSource = (source: SourceMetadata): string => `${source.document}, page ${source.page}`;
/** Source qualifications per crane, from data/tower/T10-REPORT-SOURCES-ASSUMPTIONS.md section 2.5. */
const CHART_NOTES: Readonly<Record<string, (jibM: number) => readonly string[]>> = {
    "potain-mct-88": () => ["The lower 3 t hook table on the same page is not used."],
    "potain-mct-85-f5": (jibM) => jibM === 25
        ? ["25 m jib: the page 1 overview gives a 3.00 t tip load; the page 3 chart gives 3.02 t. Capacity uses the chart."]
        : [],
};

function inputRows({ input, plan, load }: TowerReportInput): ReportMetricRow[] {
    const row = (label: string, value: string, source = ENTERED): ReportMetricRow => ({
        label, value, status: "INFO", source, sourceStatus: "INDICATIVE",
    });
    return [
        row("Crane", `${input.crane.name}, ${metres(input.jibM)} jib`, "Selected from the catalogue"),
        row("Mast position", `X ${metres(input.positionM.x)} east, Y ${metres(input.positionM.y)} north`),
        row("Load", describeLiftLoad(load, "message" in plan.pick ? undefined : plan.pick.loadT)),
        row("Hook radius", metres(input.radiusM)),
        row("Wind", input.windKmh === null ? "Not entered" : `${input.windKmh} km/h`),
    ];
}

function capacityRow(
    pick: PickEvaluationResult | UserPickEvaluationResult,
    crane: CraneCatalogueEntry,
): ReportMetricRow {
    const label = "Load against crane capacity";
    if ("message" in pick) {
        return { label, value: `Capacity was not assessed: ${pick.message}`, status: pick.status, source: "Capacity check", sourceStatus: "UNKNOWN" };
    }

    // User-supplied charts carry USER_INPUT provenance and are never labelled SOURCED.
    if (!("sourceId" in pick.capacityProvenance)) {
        return {
            label,
            value: `${Number(pick.loadT.toFixed(3))} t against ${pick.windFactor === 1 ? `${pick.capacityT.toFixed(2)} t capacity` : `${pick.capacityT.toFixed(2)} t capacity and ${pick.adjustedCapacityT.toFixed(2)} t wind-adjusted capacity`}: ${pick.utilisationPct.toFixed(1)}% used. Chart radius ${metres(pick.chartRadiusM)} for a ${metres(pick.requestedRadiusM)} hook radius.`,
            status: pick.status,
            source: "User-supplied load chart",
            sourceStatus: "USER_INPUT",
        };
    }

    const source = crane.sources[pick.capacityProvenance.sourceId];
    return {
        label,
        value: `${Number(pick.loadT.toFixed(3))} t against ${pick.windFactor === 1 ? `${pick.capacityT.toFixed(2)} t published capacity` : `${pick.capacityT.toFixed(2)} t published capacity and ${pick.adjustedCapacityT.toFixed(2)} t wind-adjusted capacity`}: ${pick.utilisationPct.toFixed(1)}% used. Chart radius ${metres(pick.chartRadiusM)} for a ${metres(pick.requestedRadiusM)} hook radius.`,
        status: pick.status,
        source: source ? `${source.section ?? "Load chart"}, page ${source.page}` : "Source not recorded",
        // A simulated wind factor makes the compared capacity a project figure, not the published one.
        sourceStatus: !source ? "UNKNOWN" : pick.windFactor === 1 ? "SOURCED" : "INDICATIVE",
    };
}

function checkRow(check: PlanCheck): ReportMetricRow {
    return {
        label: check.title,
        value: check.message,
        status: check.status,
        source: check.id === "height-clearance" ? "Site drawing and catalogue" : "Site drawing",
        sourceStatus: check.status === "NOT_CHECKED" ? "UNKNOWN" : "INDICATIVE",
    };
}

function summarise(rows: readonly ReportMetricRow[]): string {
    const passed = rows.filter((row) => row.status === "PASS").length;
    const open = [...rows]
        .filter((row) => row.status !== "PASS")
        .sort((a, b) => STATUS_SEVERITY[b.status] - STATUS_SEVERITY[a.status])
        .map((row) => `${row.label} (${row.status.replaceAll("_", " ")})`);
    return `${passed} of ${rows.length} checks pass.${open.length > 0 ? ` Not passed: ${open.join("; ")}.` : ""} This covers the listed checks only, not overall lift feasibility.`;
}

function windAssumption(pick: PickEvaluationResult | UserPickEvaluationResult): string {
    if (pick.effectiveWindKmh === null) return "No wind value was applied. Wind suitability has not been established.";
    if (pick.windFactor === 1) return "No simulated wind reduction was applied at the recorded wind speed. This does not establish that wind conditions are suitable for lifting.";
    return `${SIMULATED_WIND_ASSUMPTION.kind}, ${SIMULATED_WIND_ASSUMPTION.provenance}: ${SIMULATED_WIND_ASSUMPTION.note}`;
}

/** Wording follows data/tower/T10-REPORT-SOURCES-ASSUMPTIONS.md, Part 1. */
function assumptions({ input, plan, load }: TowerReportInput): string[] {
    const { scene } = input;
    return [
        load.mode === "payload_only"
            ? "The load is the payload alone. Rigging and hook block masses are excluded and need separate confirmation."
            : "The load is the payload, rigging and hook block together. Lifting attachments must be included in the rigging mass.",
        "Each mass (payload, rigging and lifting attachments, hook block) is counted once. Do not add the hook block if the chart already deducts it.",
        ...("message" in plan.pick
            ? [`Capacity was not assessed: ${plan.pick.message}`]
            : !("sourceId" in plan.pick.capacityProvenance)
                ? ["Capacity is taken from the user-supplied load chart for the selected jib, at the requested radius or the next larger published radius. Nothing is interpolated.", windAssumption(plan.pick)]
                : ["Capacity is taken from the published chart for the selected jib, at the requested radius or the next larger published radius. Nothing is interpolated.", windAssumption(plan.pick)]),
        SLEW_RADIUS_NOTE,
        ...(scene.powerLines.length > 0
            ? ["Power lines are treated as running north-south without end. Confirm the required distance with the electricity authority."]
            : []),
        "Only features recorded in the site drawing are checked. A hazard that is not drawn is not checked.",
        ...scene.warnings.map((warning) => `Site import warning: ${warning}`),
    ];
}

function sources({ input, plan }: TowerReportInput): string[] {
    const { crane, scene } = input;
    const ids = new Set<string>();
    if (!("message" in plan.pick) && "sourceId" in plan.pick.capacityProvenance) {
        ids.add(plan.pick.capacityProvenance.sourceId);
    }
    const cited = Object.entries(crane.sources).filter(([id]) => ids.has(id));
    const height = resolveHeightUnderHookM(crane, input.jibM);
    const heightSource = Object.entries(crane.sources).find(([id]) => height.provenance.includes(`(${id})`));
    const sourceNotes: string[] = [
        ...cited.map(([, source]) => `${source.section ?? "Load chart"}: ${describeSource(source)}.`),
        ...(cited.length > 0 ? CHART_NOTES[crane.id]?.(input.jibM) ?? [] : []),
        height.valueM !== null && heightSource
            ? `Height under hook, ${metres(height.valueM)}: ${describeSource(heightSource[1])}.`
            : `Height under hook: ${height.provenance}.`,
        ...("value" in crane.freestandingHeightM ? [] : ["Freestanding height: not stated in the manufacturer document."]),
        `Site drawing: ${scene.name}.`,
    ];

    // User-supplied charts are reported with USER_INPUT provenance and no
    // catalogue source reference.
    if (!("message" in plan.pick) && !("sourceId" in plan.pick.capacityProvenance)) {
        sourceNotes.unshift("Load chart: User-supplied load chart.");
    }

    return sourceNotes;
}

export function buildTowerReport(report: TowerReportInput): ReportData {
    const { input, plan } = report;
    const checks = [capacityRow(plan.pick, input.crane), ...plan.checks.map(checkRow)];
    const drawing = drawTowerPlan(input, report.slewDeg);
    const verdict = checks.reduce<ReportStatus>(
        (worst, row) => (STATUS_SEVERITY[row.status] > STATUS_SEVERITY[worst] ? row.status : worst),
        "PASS",
    );
    return {
        metadata: {
            product: "tower-planner",
            title: "Tower crane lift check",
            projectName: input.scene.name,
            author: report.author,
            date: report.date,
        },
        layout: "compact",
        verdict,
        verdictSummary: summarise(checks),
        planView: {
            svgContent: drawing.svg,
            caption: [
                input.crane.craneType === "trolley-jib"
                    ? "Schematic plan, north up. Solid circle: slew radius. Dashed circle: hook radius."
                    : "Schematic plan, north up. The mast position is shown; luffing cranes are not drawn.",
                drawing.key.map((name, index) => `${index + 1}: ${name}`).join("; "),
            ].join(" "),
        },
        sections: [
            { heading: "Lift", rows: inputRows(report) },
            { heading: "Checks", rows: checks },
        ],
        assumptions: assumptions(report),
        sources: sources(report),
    };
}
