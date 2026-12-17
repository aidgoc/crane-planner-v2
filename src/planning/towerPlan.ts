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
    tieInLevelsM?: readonly number[];
}

export interface TieInSpacingInput {
    valueM: number;
    provenance: string;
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
    heightClearanceM?: number | null;
    tieInSpacingM?: TieInSpacingInput | null;
}

export interface TowerPlanResult {
    pick: PickEvaluationResult;
    checks: readonly PlanCheck[];
}

/** Numerical tolerance only (same value as the T6 kernel), so rounding cannot turn a touch into a pass. */
const TOUCH_TOLERANCE_M = 1e-9;

export const SLEW_RADIUS_NOTE = "INDICATIVE: slew radius uses the published jib length; jib-tip overhang beyond it is not included.";
export const HEIGHT_DATUM_NOTE = "Heights are compared as reported values (m). A common vertical datum/base level is assumed; confirm site levels, foundations and crane base elevation separately.";

function finitePoint(point: { x: number; y: number }): boolean {
    return Number.isFinite(point.x) && Number.isFinite(point.y);
}

export function statedValue(value: CatalogueNumber): number | null {
    return "value" in value ? value.value : null;
}

export function formatProvenance(value: CatalogueNumber): string {
    if (!("value" in value)) return `not stated (${value.reason})`;
    if (value.provenance.kind === "source") return `sourced (${value.provenance.sourceId})`;
    return `INDICATIVE (${value.provenance.basis})`;
}

export function buildTieInLevels(requiredHookHeightM: number, spacingM: number): number[] {
    if (!Number.isFinite(requiredHookHeightM) || !Number.isFinite(spacingM) || spacingM <= 0) {
        throw new RangeError("Tie-in level calculation needs a finite required hook height and a finite spacing above 0 m.");
    }
    // HAND CHECK example: required 80 m, spacing 20 m => 20, 40, 60, 80.
    // These are evenly spaced levels from the base up to the required hook height only when a spacing rule is supplied.
    // They are not manufacturer tie-in positions and not a structural tie design.
    const count = Math.floor((requiredHookHeightM + TOUCH_TOLERANCE_M) / spacingM);
    const levels: number[] = [];
    for (let i = 1; i <= count; i += 1) {
        levels.push(Number((i * spacingM).toFixed(6)));
    }
    return levels;
}

export function evaluateTowerPlan(input: TowerPlanInput): TowerPlanResult {
    if (!finitePoint(input.positionM)) {
        throw new RangeError("positionM coordinates must be finite numbers.");
    }
    if (input.powerLineClearanceM !== null && (!Number.isFinite(input.powerLineClearanceM) || input.powerLineClearanceM <= 0)) {
        throw new RangeError("powerLineClearanceM must be null or a finite number greater than zero.");
    }
    const heightClearanceM = input.heightClearanceM ?? null;
    if (heightClearanceM !== null && (!Number.isFinite(heightClearanceM) || heightClearanceM <= 0)) {
        throw new RangeError("heightClearanceM must be null or a finite number greater than zero.");
    }
    const tieInSpacing = input.tieInSpacingM ?? null;
    if (tieInSpacing !== null && (!Number.isFinite(tieInSpacing.valueM) || tieInSpacing.valueM <= 0 || tieInSpacing.provenance.trim() === "")) {
        throw new RangeError("tieInSpacingM must be null or have a finite value above 0 m and a provenance label.");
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
    const freestandingHeightM = statedValue(crane.freestandingHeightM);
    const interferingBuildings = slewAvailable
        ? Object.values(scene.buildings).filter((building) => circlePolygonRelation(mast, slewRadiusM, building.polygonM).intersects)
        : [];
    const knownBuildingHeights = interferingBuildings
        .filter((building): building is typeof building & { heightM: number } => building.heightM !== null && Number.isFinite(building.heightM))
        .map((building) => ({ label: building.label, heightM: building.heightM }));
    const unknownHeightBuildings = interferingBuildings.filter((building) => building.heightM === null || !Number.isFinite(building.heightM));
    const governingBuilding = knownBuildingHeights.reduce<typeof knownBuildingHeights[number] | null>((max, building) => (max === null || building.heightM > max.heightM ? building : max), null);

    if (!slewAvailable) {
        checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", message: unavailableReason });
    } else if (governingBuilding === null) {
        const unknownDetail = unknownHeightBuildings.length > 0
            ? ` Building height is unknown within the slew circle: ${unknownHeightBuildings.map((building) => building.label).join(", ")}.`
            : "";
        checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", message: `No known building height within the slew circle to check hook height against.${unknownDetail} ${HEIGHT_DATUM_NOTE}` });
    } else if (unknownHeightBuildings.length > 0) {
        checks.push({
            id: "height-clearance",
            title: "Height clearance",
            status: "NOT_CHECKED",
            actualM: heightUnderHookM ?? undefined,
            message: `Building height is unknown within the slew circle: ${unknownHeightBuildings.map((building) => building.label).join(", ")}. Height check cannot pass until those heights are known. ${HEIGHT_DATUM_NOTE}`,
        });
    } else if (heightClearanceM === null) {
        checks.push({
            id: "height-clearance",
            title: "Height clearance",
            status: "NOT_CHECKED",
            actualM: heightUnderHookM ?? undefined,
            message: `Required hook height uses building height + clearance. Governing building is ${governingBuilding.label} (${governingBuilding.heightM} m). Clearance is not provided; add a sourced or INDICATIVE clearance to complete this check.`,
        });
    } else {
        // HAND CHECK (sample acceptance): Tower A 75 m + 5 m INDICATIVE clearance = 80 m required hook height.
        const requiredHookHeightM = governingBuilding.heightM + heightClearanceM;
        const clearanceProvenance = "INDICATIVE user-provided clearance";
        const base = `Governing building is ${governingBuilding.label} (${governingBuilding.heightM} m). Required hook height = ${governingBuilding.heightM} m + ${heightClearanceM} m clearance = ${requiredHookHeightM} m (${clearanceProvenance}). Crane height under hook: ${heightUnderHookM === null ? "not stated" : `${heightUnderHookM} m`} (${formatProvenance(crane.heightUnderHookM)}). Freestanding height: ${freestandingHeightM === null ? "not stated" : `${freestandingHeightM} m`} (${formatProvenance(crane.freestandingHeightM)}). ${HEIGHT_DATUM_NOTE}`;
        const unknownDetail = "";

        if (heightUnderHookM === null) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: undefined, requiredM: requiredHookHeightM, provenance: clearanceProvenance, message: `${base} Height-under-hook is not stated, so hook-height pass/fail cannot be confirmed.${unknownDetail}` });
        } else if (heightUnderHookM + TOUCH_TOLERANCE_M < requiredHookHeightM) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "FAIL", actualM: heightUnderHookM, requiredM: requiredHookHeightM, provenance: clearanceProvenance, message: `${base} Hook height is below the required hook height.${unknownDetail}` });
        } else if (freestandingHeightM === null) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHookM, requiredM: requiredHookHeightM, provenance: clearanceProvenance, message: `${base} Hook height meets the requirement, but freestanding height is not stated; tie-in requirement cannot be confirmed.${unknownDetail}` });
        } else if (freestandingHeightM + TOUCH_TOLERANCE_M < requiredHookHeightM) {
            const spacing = tieInSpacing;
            if (spacing === null) {
                checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHookM, requiredM: requiredHookHeightM, provenance: clearanceProvenance, message: `${base} Freestanding height is below required hook height: tie-in required. Tie-in level list not calculated because no tie-in spacing rule was provided (must be sourced or INDICATIVE).${unknownDetail}` });
            } else {
                const tieInLevelsM = buildTieInLevels(requiredHookHeightM, spacing.valueM);
                checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHookM, requiredM: requiredHookHeightM, provenance: clearanceProvenance, tieInLevelsM, message: `${base} Freestanding height is below required hook height: tie-in required. Indicative tie-in levels every ${spacing.valueM} m from crane base up to required hook height (${spacing.provenance}, not manufacturer positions): ${tieInLevelsM.length > 0 ? tieInLevelsM.map((level) => `${level} m`).join(", ") : "none below required height"}.${unknownDetail}` });
            }
        } else {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "PASS", actualM: heightUnderHookM, requiredM: requiredHookHeightM, provenance: clearanceProvenance, message: `${base} Freestanding height meets the required hook height; tie-in not required by this check.${unknownDetail}` });
        }
    }

    return { pick, checks };
}
