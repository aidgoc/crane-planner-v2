import { checkClearance, circlePolygonRelation, pointInPolygon } from "../geometry/clearance2d";
import type { SiteScene } from "../scene/sceneModel";
import { evaluatePick } from "../tower/pick";
import type { PickEvaluationResult } from "../tower/pick";
import type { CatalogueNumber, CraneCatalogueEntry } from "../tower/types";

export type CheckStatus = "PASS" | "FAIL" | "REVIEW" | "NOT_CHECKED";

export interface PlanCheck {
    id: string;
    title: string;
    status: CheckStatus;
    message: string;
    actualM?: number;
    requiredM?: number;
    provenance?: string;
}

export interface TowerPlanInput {
    scene: SiteScene;
    crane: CraneCatalogueEntry;
    jibM: number;
    positionM: { x: number; y: number };
    loadT: number;
    radiusM: number;
    windKmh: number | null;
    powerLineClearanceM: number | null;
}

export interface TowerPlanResult {
    pick: PickEvaluationResult;
    checks: readonly PlanCheck[];
}

/** Numerical tolerance only (same value as the T6 kernel), so rounding cannot turn a touch into a pass. */
const TOUCH_TOLERANCE_M = 1e-9;

export const SLEW_RADIUS_NOTE = "INDICATIVE: slew radius uses the published jib length; jib-tip overhang beyond it is not included.";

function finitePoint(point: { x: number; y: number }): boolean {
    return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function statedValue(value: CatalogueNumber): number | null {
    return "value" in value ? value.value : null;
}

export function evaluateTowerPlan(input: TowerPlanInput): TowerPlanResult {
    if (!finitePoint(input.positionM)) {
        throw new RangeError("positionM coordinates must be finite numbers.");
    }
    if (input.powerLineClearanceM !== null && (!Number.isFinite(input.powerLineClearanceM) || input.powerLineClearanceM <= 0)) {
        throw new RangeError("powerLineClearanceM must be null or a finite number greater than zero.");
    }

    const { scene, crane, positionM: mast } = input;
    const pick = evaluatePick(crane, { radiusM: input.radiusM, loadT: input.loadT, windKmh: input.windKmh }, { jibM: input.jibM });
    const chartHasJib = crane.loadChart.some((row) => row.jibM.value === input.jibM);
    const slewAvailable = crane.craneType === "trolley-jib" && chartHasJib;
    const counterJibRadius = statedValue(crane.dimensions.counterJibRadiusM);
    const slewRadiusM = Math.max(input.jibM, counterJibRadius ?? 0);
    const unavailableReason = crane.craneType !== "trolley-jib"
        ? "Slew-dependent check not performed: crane is not a trolley-jib."
        : "Slew-dependent check not performed: jib length is not a published load-chart jib value.";
    const checks: PlanCheck[] = [];

    const plotLocation = pointInPolygon(mast, scene.boundary.closedPolygonM);
    checks.push({ id: "mast-in-plot", title: "Mast inside plot", status: plotLocation === "outside" ? "REVIEW" : "PASS", message: plotLocation === "outside" ? "Mast is outside the plot boundary." : "Mast is inside or on the plot boundary." });

    const mastBuilding = Object.values(scene.buildings).find((building) => pointInPolygon(mast, building.polygonM) !== "outside");
    checks.push({ id: "mast-footprint", title: "Mast clear of building footprints", status: mastBuilding ? "REVIEW" : "PASS", message: mastBuilding ? `Mast is inside or on building ${mastBuilding.label}.` : "Mast is outside all building footprints." });

    for (const building of Object.values(scene.buildings).filter((item) => item.kind === "neighbour")) {
        if (!slewAvailable) {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "NOT_CHECKED", message: unavailableReason });
            continue;
        }
        const relation = circlePolygonRelation(mast, slewRadiusM, building.polygonM);
        if (!relation.intersects) {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "PASS", message: `Slew circle clears ${building.label} by ${relation.clearance.toFixed(2)} m.`, actualM: relation.clearance });
        } else if (building.oversailRule === "no_oversail") {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "FAIL", message: `Slew circle overlaps ${building.label} by ${relation.oversail.toFixed(2)} m; no oversail is allowed.`, actualM: relation.oversail });
        } else if (building.oversailRule === "oversail_by_permission") {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "REVIEW", message: `Slew circle overlaps ${building.label}; permission is needed.`, actualM: relation.oversail });
        } else {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "REVIEW", message: `Slew circle overlaps ${building.label}; no oversail rule is recorded.`, actualM: relation.oversail });
        }
    }

    scene.powerLines.forEach((line, index) => {
        if (!slewAvailable) {
            checks.push({ id: `power-line:${index}`, title: `Power line ${index + 1}`, status: "NOT_CHECKED", message: unavailableReason });
            return;
        }
        const required = line.clearanceM ?? input.powerLineClearanceM;
        if (required === null) {
            checks.push({ id: `power-line:${index}`, title: `Power line ${index + 1}`, status: "NOT_CHECKED", message: "No clearance distance given." });
            return;
        }
        // The site model gives the line only an x position, so it is treated as unbounded north-south (conservative).
        const actual = Math.max(0, Math.abs(mast.x - line.xM) - slewRadiusM);
        const result = checkClearance(actual, required);
        checks.push({ id: `power-line:${index}`, title: `Power line ${index + 1}`, status: result.passes ? "PASS" : "FAIL", message: `Horizontal clearance is ${actual.toFixed(2)} m; ${required} m is required (INDICATIVE). Confirm the required distance with the electricity authority.`, actualM: actual, requiredM: required, provenance: line.clearanceM === null ? "INDICATIVE user-provided clearance" : line.provenance });
    });

    if (scene.road) {
        if (!slewAvailable) {
            checks.push({ id: "road", title: "Road clearance", status: "NOT_CHECKED", message: unavailableReason });
        } else {
            const distance = mast.y < scene.road.yFromM ? scene.road.yFromM - mast.y : mast.y > scene.road.yToM ? mast.y - scene.road.yToM : 0;
            const reaches = distance - slewRadiusM <= TOUCH_TOLERANCE_M;
            checks.push({ id: "road", title: "Road clearance", status: reaches ? "REVIEW" : "PASS", message: reaches ? "Jib can pass over the road; keep loads off the carriageway." : "Slew circle does not reach the road." });
        }
    }

    for (const zone of scene.noGoZones) {
        if (!slewAvailable) {
            checks.push({ id: `no-go:${zone.id}`, title: `No-go zone: ${zone.label}`, status: "NOT_CHECKED", message: unavailableReason });
            continue;
        }
        const distance = Math.hypot(mast.x - zone.centerM.x, mast.y - zone.centerM.y);
        const clearance = Math.max(0, distance - slewRadiusM - zone.radiusM);
        const reaches = clearance <= TOUCH_TOLERANCE_M;
        checks.push({ id: `no-go:${zone.id}`, title: `No-go zone: ${zone.label}`, status: reaches ? "REVIEW" : "PASS", message: reaches ? `Slew circle reaches ${zone.label}.` : `Slew circle clears ${zone.label} by ${clearance.toFixed(2)} m.`, actualM: clearance });
    }

    const heightUnderHookM = statedValue(crane.heightUnderHookM);
    const tallBuildings = slewAvailable
        ? Object.values(scene.buildings).filter((building) => building.heightM !== null && heightUnderHookM !== null && building.heightM > heightUnderHookM && circlePolygonRelation(mast, slewRadiusM, building.polygonM).intersects)
        : [];
    const heightDetail = tallBuildings.length > 0
        ? ` Buildings within the slew circle exceed the crane height under hook (${heightUnderHookM} m): ${tallBuildings.map((building) => `${building.label} (${building.heightM} m)`).join(", ")}.`
        : "";
    checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", message: `Hook and jib height against buildings is not checked yet.${heightDetail}` });

    return { pick, checks };
}
