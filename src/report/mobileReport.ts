import { describeMobileCraneChartConfiguration, GMK5250L_1_CHART_CONFIGURATION, MOBILE_CRANE_CHART_SOURCE } from "../mobile/capacity";
import type { MobileLiftCheckInput, MobileLiftCheckResult } from "../mobile/liftCheck";
import type { BoomClearanceResult, MobileBoomPose } from "../mobile/minDistance";
import { INDICATIVE_BOOM_PIVOT_HEIGHT_M, INDICATIVE_BOOM_PIVOT_OFFSET_M } from "../mobile/minDistance";
import type { SiteScene } from "../scene/sceneModel";
import type { SwingSweepResult } from "../mobile/swingSweep";
import { STATUS_SEVERITY } from "./reportBuilder";
import { drawMobilePlan } from "./mobilePlanSvg";
import type { ReportData, ReportMetricRow, ReportStatus } from "./types";

export interface MobileReportInput {
    readonly scene: SiteScene;
    readonly boom: MobileBoomPose;
    readonly clearance: BoomClearanceResult;
    readonly sweep?: SwingSweepResult;
    readonly lift: MobileLiftCheckResult | null;
    readonly liftInput?: MobileLiftCheckInput;
    readonly buildingClearanceM: number | null;
    readonly powerLineClearanceM: number | null;
    readonly author: string;
    readonly date: string;
}

const metres = (value: number): string => `${Number(value.toFixed(2))} m`;
const tonnes = (value: number): string => `${Number(value.toFixed(3))}`;

function entered(label: string, value: string): ReportMetricRow {
    return {
        label,
        value,
        status: "INFO",
        source: "Entered by the user",
        sourceStatus: "INDICATIVE",
    };
}

function boomDescription(boom: MobileBoomPose): string {
    return `${metres(boom.boomLengthM)} length, ${metres(boom.boomRadiusM)} radius, `
        + `${Number(boom.elevationDeg.toFixed(1))}° elevation, ${Number(boom.slewDeg.toFixed(1))}° slew`;
}

function loadDescription(lift: MobileLiftCheckResult, liftInput: MobileLiftCheckInput): string {
    const totalT = lift.totalT ?? liftInput.loadT + liftInput.riggingT;
    return `${tonnes(liftInput.loadT)} t load + ${tonnes(liftInput.riggingT)} t rigging and hook block = `
        + `${tonnes(totalT)} t`;
}

function liftValue(lift: MobileLiftCheckResult): string {
    if (lift.status !== "PASS" && lift.status !== "FAIL") return lift.message;
    if (lift.governingPoint === null) return lift.message;

    const point = lift.governingPoint === "set" ? "Set" : "Pick";
    const otherPoint = point === "Set" ? "pick" : "set";
    const otherRadius = lift.governingPoint === "set" ? lift.pickRadiusM : lift.setRadiusM;
    const radiusDescription = lift.method === "NEXT_LARGER"
        ? `Next larger published radius ${lift.chartRadiusM?.toFixed(0)} m`
        : `Chart radius ${lift.chartRadiusM?.toFixed(0)} m (exact)`;
    const utilisation = lift.utilisation === null
        ? "not available"
        : `${(lift.utilisation * 100).toFixed(1)}% used`;
    return `${point} point governs: ${lift.requiredRadiusM?.toFixed(3)} m (${otherPoint} ${otherRadius?.toFixed(3)} m). `
        + `${radiusDescription}. ${tonnes(lift.totalT ?? 0)} t against ${lift.capacityT?.toFixed(1)} t: ${utilisation}.`;
}

function obstacleValue(item: BoomClearanceResult["obstacles"][number]): string {
    if (item.collides) {
        const limit = item.requiredClearanceM === null
            ? "no limit entered"
            : `limit ${metres(item.requiredClearanceM)}`;
        return `Gap: 0.000 m (collides; ${limit}).`;
    }
    if (item.highlightRed) {
        const limit = item.requiredClearanceM === null
            ? "clearance limit"
            : `limit ${metres(item.requiredClearanceM)}`;
        return `Gap: ${metres(item.distanceM)}; ${metres(item.shortfallM)} below ${limit}.`;
    }
    const limit = item.requiredClearanceM === null
        ? "no limit entered"
        : `limit ${metres(item.requiredClearanceM)}`;
    return `Gap: ${metres(item.distanceM)} (${limit}).`;
}

function liftRows(input: MobileReportInput): ReportMetricRow[] {
    const { boom, lift, liftInput } = input;
    const chartSource = `${MOBILE_CRANE_CHART_SOURCE.document}, page ${MOBILE_CRANE_CHART_SOURCE.page}`;
    const rows: ReportMetricRow[] = [
        {
            label: "Crane",
            value: GMK5250L_1_CHART_CONFIGURATION.crane,
            status: "INFO",
            source: chartSource,
            sourceStatus: "SOURCED",
        },
        entered("Crane position", `X ${metres(boom.positionM.x)} east, Y ${metres(boom.positionM.y)} north`),
        entered(
            "Boom",
            boomDescription(boom),
        ),
    ];

    if (lift && liftInput) {
        rows.push(entered("Load and rigging", loadDescription(lift, liftInput)));
        rows.push(entered(
            "Chart setup",
            liftInput.chartSetupConfirmed
                ? `Confirmed by the user: ${describeMobileCraneChartConfiguration()}.`
                : "Not confirmed. Capacity not checked.",
        ));
    }
    if (input.buildingClearanceM !== null) {
        rows.push(entered("Building clearance limit", metres(input.buildingClearanceM)));
    }
    if (input.powerLineClearanceM !== null) {
        rows.push(entered("Power-line clearance limit", metres(input.powerLineClearanceM)));
    }
    return rows;
}

function liftRow(lift: MobileLiftCheckResult | null): ReportMetricRow {
    if (!lift) {
        return {
            label: "Lift check",
            value: "Lift check fields were not entered.",
            status: "NOT_CHECKED",
            source: "Mobile crane load chart",
            sourceStatus: "UNKNOWN",
        };
    }

    return {
        label: "Lift check",
        value: liftValue(lift),
        status: lift.status,
        source: `${lift.source.document}, page ${lift.source.page}`,
        sourceStatus: "SOURCED",
    };
}

function obstacleRow(item: BoomClearanceResult["obstacles"][number]): ReportMetricRow {
    return {
        label: item.label,
        value: obstacleValue(item),
        status: item.status,
        source: "Site drawing",
        sourceStatus: "INDICATIVE",
    };
}

function summarize(rows: readonly ReportMetricRow[]): string {
    const failed = rows.filter((row) => row.status !== "PASS" && row.status !== "INFO");
    const prefix = failed.length
        ? `Checks not passed: ${failed.map((row) => `${row.label} (${row.status.replaceAll("_", " ")})`).join(", ")}. `
        : "All listed checks passed. ";
    return `${prefix}This covers the listed checks only, not overall lift feasibility.`;
}

export function buildMobileReport(input: MobileReportInput): ReportData {
    const checks: ReportMetricRow[] = [
        liftRow(input.lift),
        ...input.clearance.obstacles.map(obstacleRow),
        ...input.clearance.skippedBuildings.map((item): ReportMetricRow => ({
            label: item.label,
            value: "Skipped: height unknown.",
            status: "NOT_CHECKED",
            source: "Site drawing",
            sourceStatus: "UNKNOWN",
        })),
    ];

    if (input.sweep) {
        const sweepValue = input.sweep.worstDistanceM === null
            ? "no obstacle distance"
            : `${metres(input.sweep.worstDistanceM)} gap`;
        checks.push({
            label: "Swing sweep",
            value: `Worst point ${input.sweep.worstSlewDeg.toFixed(1)}°; ${sweepValue}.`,
            status: input.sweep.overallStatus,
            source: "Site drawing",
            sourceStatus: "INDICATIVE",
        });
    }
    checks.push(
        {
            label: "Outrigger pad loads",
            value: "Not assessed in this version. Check outrigger pad loads and ground bearing separately.",
            status: "NOT_CHECKED",
            source: "Not assessed",
            sourceStatus: "NOT_STATED",
        },
        {
            label: "Ground bearing",
            value: "Not assessed in this version. Check outrigger pad loads and ground bearing separately.",
            status: "NOT_CHECKED",
            source: "Not assessed",
            sourceStatus: "NOT_STATED",
        },
    );

    const allRows = [...liftRows(input), ...checks];
    const verdict = allRows.reduce<ReportStatus>(
        (status, row) => STATUS_SEVERITY[row.status] > STATUS_SEVERITY[status] ? row.status : status,
        "PASS",
    );
    const drawing = drawMobilePlan(input.scene, input.boom, input.sweep, input.liftInput);

    return {
        metadata: {
            product: "mobile-planner",
            title: "Mobile crane lift check",
            projectName: input.scene.name,
            author: input.author,
            date: input.date,
        },
        layout: "compact",
        verdict,
        verdictSummary: summarize(checks),
        planView: {
            svgContent: drawing.svg,
            caption: `Schematic plan, north up. ${drawing.key.map((name, index) => `${index + 1}: ${name}`).join("; ")}`,
        },
        sections: [
            { heading: "Lift", rows: liftRows(input) },
            { heading: "Checks", rows: checks },
        ],
        assumptions: [
            "Working radius is measured from the slew centre with no pivot offset.",
            "Capacity uses the published cell at that radius or the next larger published radius. Nothing is interpolated.",
            "Load and rigging are counted once. Rigging includes the hook block unless the chart deducts it.",
            `INDICATIVE boom pivot offset ${INDICATIVE_BOOM_PIVOT_OFFSET_M} m and pivot height ${INDICATIVE_BOOM_PIVOT_HEIGHT_M} m.`,
            "Only features in the site drawing are checked.",
        ],
        sources: [
            `${MOBILE_CRANE_CHART_SOURCE.document}, ${MOBILE_CRANE_CHART_SOURCE.publisher}, page ${MOBILE_CRANE_CHART_SOURCE.page}.`,
            "data/mobile/SOURCES.md: INDICATIVE pivot offset "
                + `${INDICATIVE_BOOM_PIVOT_OFFSET_M} m and pivot height ${INDICATIVE_BOOM_PIVOT_HEIGHT_M} m.`,
            `Site drawing: ${input.scene.name}.`,
        ],
    };
}
