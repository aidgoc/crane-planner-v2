import { SLEW_RADIUS_NOTE, resolveHeightUnderHookM } from "../planning/towerPlan";
import type { PlanCheck, TowerPlanInput, TowerPlanResult } from "../planning/towerPlan";
import { describeLiftLoad } from "../tower/liftLoad";
import type { LiftLoad } from "../tower/liftLoad";
import { TWO_FALL_RULE_TEXT, resolveJibM } from "../tower/modelRules";
import { SIMULATED_WIND_ASSUMPTION } from "../tower/pick";
import type { PickEvaluationResult } from "../tower/pick";
import {
    describeSourceMetadata,
    describeSourceRow,
    isIssueCommentSourceMetadata,
} from "../tower/sourceMetadata";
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
/** Source qualifications per crane, from data/tower/T10-REPORT-SOURCES-ASSUMPTIONS.md section 2.5. */
const CHART_NOTES: Readonly<Record<string, (jibM: number) => readonly string[]>> = {
    "potain-mct-88": () => ["The lower 3 t hook table on the same page is not used."],
    "potain-mct-85-f5": (jibM) => jibM === 25
        ? ["25 m jib: the page 1 overview gives a 3.00 t tip load; the page 3 chart gives 3.02 t. Capacity uses the chart."]
        : [],
};

function compareRequestedJib(
    crane: CraneCatalogueEntry,
    requestedJibM: number,
): { readonly resolved: boolean; readonly effectiveJibM: number | null } {
    const resolution = resolveJibM(crane, requestedJibM);
    return {
        resolved: resolution.ok,
        effectiveJibM: resolution.ok ? resolution.effectiveJibM : null,
    };
}

function reevingDescription(plan: TowerPlanResult): string {
    const reeving = plan.reeving ?? plan.pick.reeving;
    if (reeving === null) return "Invalid reeving selection";
    if (reeving === "2-fall") {
        if (!("message" in plan.pick) && plan.pick.capacityBasis === "derived-2-fall") {
            return "2-fall (derived from the published 4-fall chart)";
        }
        const notAssessed = "message" in plan.pick
            && (plan.pick.issue === "unsupported-reeving" || plan.pick.issue === "unsupported-crane-type");
        return notAssessed
            ? "2-fall (not supported for this crane; capacity not assessed)"
            : "2-fall (selected; capacity not assessed)";
    }
    return "message" in plan.pick ? "4-fall (capacity not assessed)" : "4-fall (published chart basis)";
}

function inputRows({ input, plan, load }: TowerReportInput): ReportMetricRow[] {
    const row = (label: string, value: string, source = ENTERED): ReportMetricRow => ({
        label, value, status: "INFO", source, sourceStatus: "INDICATIVE",
    });
    const requested = metres(input.jibM);
    const { resolved, effectiveJibM } = compareRequestedJib(input.crane, input.jibM);
    const effectiveText = resolved && effectiveJibM !== null
        ? effectiveJibM === input.jibM
            ? `${metres(effectiveJibM)} published jib`
            : `${metres(effectiveJibM)} published jib (rounded down from the requested ${requested} jib)`
        : `No published jib resolved for the requested ${requested} jib`;
    return [
        row(
            "Crane",
            resolved && effectiveJibM !== null
                ? `${input.crane.name}, ${metres(effectiveJibM)} jib`
                : `${input.crane.name}, no published jib resolved`,
            "Selected from the catalogue",
        ),
        row("Requested jib", requested),
        row("Effective jib", effectiveText),
        row("Reeving", reevingDescription(plan)),
        row("Mast position", `X ${metres(input.positionM.x)} east, Y ${metres(input.positionM.y)} north`),
        row("Load", describeLiftLoad(load, "message" in plan.pick ? undefined : plan.pick.loadT)),
        row("Hook radius", metres(input.radiusM)),
        row("Wind", input.windKmh === null ? "Not entered" : `${input.windKmh} km/h`),
    ];
}

function capacityRow(pick: PickEvaluationResult, crane: CraneCatalogueEntry): ReportMetricRow {
    const label = "Load against crane capacity";
    if ("message" in pick) {
        return { label, value: `Capacity was not assessed: ${pick.message}`, status: pick.status, source: "Capacity check", sourceStatus: "UNKNOWN" };
    }
    const source = crane.sources[pick.capacityProvenance.sourceId];
    const derived = pick.capacityBasis === "derived-2-fall";
    const baseCapacity = derived
        ? `${pick.capacityT.toFixed(2)} t derived 2-fall capacity (${TWO_FALL_RULE_TEXT}; underlying published 4-fall chart value ${pick.publishedCapacityT.toFixed(2)} t)`
        : `${pick.capacityT.toFixed(2)} t published capacity`;
    const windText = pick.windFactor === 1
        ? ""
        : ` and ${pick.adjustedCapacityT.toFixed(2)} t wind-adjusted capacity`;
    const reevingText = derived
        ? "Reeving: 2-fall (derived calculated capacity; not a directly published manufacturer value)."
        : "Reeving: 4-fall (published chart basis).";
    const windDetail = pick.windFactor === 1
        ? ""
        : ` Wind factor ${pick.windFactor} was applied once after the reeving capacity was determined.`;
    return {
        label,
        value: `${Number(pick.loadT.toFixed(3))} t against ${baseCapacity}${windText}: ${pick.utilisationPct.toFixed(1)}% used. Chart radius ${metres(pick.chartRadiusM)} for a ${metres(pick.requestedRadiusM)} hook radius. ${reevingText}${windDetail}`,
        status: pick.status,
        source: source ? describeSourceRow(source) : "Source not recorded",
        // Derived reeving capacity and simulated wind adjustment are both project calculations, not published values.
        sourceStatus: !source ? "UNKNOWN" : derived || pick.windFactor !== 1 ? "INDICATIVE" : "SOURCED",
        ...(derived
            ? { note: `Calculated from the underlying published 4-fall chart: ${TWO_FALL_RULE_TEXT}. ${pick.windFactor === 1 ? "" : `The wind factor ${pick.windFactor} is applied once to this derived capacity.`}`.trim() }
            : {}),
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

function windAssumption(pick: PickEvaluationResult): string {
    if (pick.effectiveWindKmh === null) return "No wind value was applied. Wind suitability has not been established.";
    if (pick.windFactor === 1) return "No simulated wind reduction was applied at the recorded wind speed. This does not establish that wind conditions are suitable for lifting.";
    const basis = "capacityBasis" in pick && pick.capacityBasis === "derived-2-fall"
        ? "derived 2-fall capacity"
        : "published 4-fall capacity";
    return `${SIMULATED_WIND_ASSUMPTION.kind}, ${SIMULATED_WIND_ASSUMPTION.provenance}: ${SIMULATED_WIND_ASSUMPTION.note} The factor is applied once after the selected reeving capacity (${basis}) is determined.`;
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
            : [
                plan.pick.capacityBasis === "derived-2-fall"
                    ? `Selected reeving: 2-fall. The 2-fall capacity is derived from the published 4-fall chart as ${TWO_FALL_RULE_TEXT}; it is a calculated INDICATIVE value, not a directly published manufacturer 2-fall capacity. Nothing is interpolated.`
                    : "Selected reeving: 4-fall. Capacity is taken from the published 4-fall chart for the selected jib, at the requested radius or the next larger published radius. Nothing is interpolated.",
                windAssumption(plan.pick),
            ]),
        SLEW_RADIUS_NOTE,
        ...(scene.powerLines.length > 0
            ? ["Power lines are treated as running north-south without end. Confirm the required distance with the electricity authority."]
            : []),
        "Only features recorded in the site drawing are checked. A hazard that is not drawn is not checked.",
        ...scene.warnings.map((warning) => `Site import warning: ${warning}`),
    ];
}

function sourceForFreestandingHeight(
    crane: CraneCatalogueEntry,
    pick: PickEvaluationResult,
    heightSource: readonly [string, SourceMetadata] | undefined,
): SourceMetadata | undefined {
    if (!("message" in pick)) {
        const capacitySource = crane.sources[pick.capacityProvenance.sourceId];
        if (capacitySource !== undefined) return capacitySource;
    }
    if (heightSource !== undefined) return heightSource[1];
    const chartProvenance = crane.loadChart[0]?.points[0]?.capacityT.provenance;
    return chartProvenance?.kind === "source"
        ? crane.sources[chartProvenance.sourceId]
        : undefined;
}

function freestandingHeightNote(source: SourceMetadata | undefined): string {
    return source !== undefined && isIssueCommentSourceMetadata(source)
        ? "Freestanding height: not stated in the cited issue comment."
        : "Freestanding height: not stated in the manufacturer document.";
}

function sources({ input, plan }: TowerReportInput): string[] {
    const { crane, scene } = input;
    const ids = new Set<string>();
    if (!("message" in plan.pick)) ids.add(plan.pick.capacityProvenance.sourceId);
    const cited = Object.entries(crane.sources).filter(([id]) => ids.has(id));
    const { resolved, effectiveJibM } = compareRequestedJib(crane, input.jibM);
    const height = resolved && effectiveJibM !== null
        ? resolveHeightUnderHookM(crane, effectiveJibM)
        : {
              valueM: null,
              provenance: `not evaluated: no published jib resolved for the requested ${metres(input.jibM)} jib`,
          };
    const heightSource = height.valueM !== null
        ? Object.entries(crane.sources).find(([id]) => height.provenance.includes(`(${id})`))
        : undefined;
    const freestandingSource = sourceForFreestandingHeight(crane, plan.pick, heightSource);
    return [
        ...cited.map(([, source]) => `${source.section ?? "Load chart"}: ${describeSourceMetadata(source)}.`),
        ...(cited.length > 0 && resolved && effectiveJibM !== null
            ? CHART_NOTES[crane.id]?.(effectiveJibM) ?? []
            : []),
        height.valueM !== null && heightSource
            ? `Height under hook, ${metres(height.valueM)}: ${describeSourceMetadata(heightSource[1])}.`
            : `Height under hook: ${height.provenance}.`,
        ...("value" in crane.freestandingHeightM
            ? []
            : [freestandingHeightNote(freestandingSource)]),
        `Site drawing: ${scene.name}.`,
    ];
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
                drawing.craneGeometryDrawn
                    ? "Schematic plan, north up. Solid circle: slew radius. Dashed circle: hook radius."
                    : input.crane.craneType === "trolley-jib"
                        ? "Schematic plan, north up. The mast position is shown; no published jib resolved, so the crane reach is not drawn."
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
