import { checkClearance, circlePolygonRelation, distancePointToPolygon, pointInPolygon } from "../geometry/clearance2d";
import type { SiteScene } from "../scene/sceneModel";
import { isIssue33Model, resolveJibM, slewGeometryJibM } from "../tower/modelRules";
import type { Reeving } from "../tower/modelRules";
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
    reeving?: Reeving;
}

export interface TowerPlanResult {
    pick: PickEvaluationResult;
    checks: readonly PlanCheck[];
    requestedJibM: number | null;
    effectiveJibM: number | null;
    reeving: Reeving | null;
}

/** Numerical tolerance only (same value as the T6 kernel), so rounding cannot turn a touch into a pass. */
const TOUCH_TOLERANCE_M = 1e-9;

export const MIN_TIE_IN_SPACING_M = 0.1;
export const MAX_TIE_IN_LEVELS = 100;
export const TIE_IN_LEVEL_RULE =
    "Tie-in levels are INDICATIVE candidates strictly above the freestanding height and strictly below the required hook height.";

export const SLEW_RADIUS_NOTE = "INDICATIVE: slew radius uses the greater of the requested jib length and the resolved published jib length; jib-tip overhang beyond it is not included.";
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

interface HeightUnderHookResolution {
    valueM: number | null;
    provenance: string;
    detail: string;
}

function formatSourcedProvenance(value: { readonly provenance: { readonly sourceId: string } }): string {
    return `sourced (${value.provenance.sourceId})`;
}

export function resolveHeightUnderHookM(crane: CraneCatalogueEntry, jibM: number): HeightUnderHookResolution {
    const resolution = resolveJibM(crane, jibM);
    if (!resolution.ok) {
        const requested = Number.isFinite(jibM) ? `requested ${jibM} m jib` : "requested jib";
        return {
            valueM: null,
            provenance: `not evaluated: no published jib resolved for the ${requested}`,
            detail: resolution.message,
        };
    }
    const effectiveJibM = resolution.effectiveJibM;
    const ranges = crane.heightUnderHookByJibM;
    if (ranges && ranges.length > 0) {
        const range = ranges.find((candidate) => effectiveJibM >= candidate.minJibM && effectiveJibM <= candidate.maxJibM);
        if (!range) {
            return {
                valueM: null,
                provenance: `not stated for a ${effectiveJibM} m jib`,
                detail: "The inspected source does not state a height under hook for this jib configuration.",
            };
        }
        const label = `${range.minJibM}-${range.maxJibM} m jibs`;
        return {
            valueM: range.heightUnderHookM.value,
            provenance: `${formatSourcedProvenance(range.heightUnderHookM)} (${label})`,
            detail: `${crane.modelName} height under hook for the installed jib is ${range.heightUnderHookM.value} m for ${label} (source: ${range.heightUnderHookM.provenance.sourceId}).`,
        };
    }
    const baseProvenance = formatProvenance(crane.heightUnderHookM);
    return {
        valueM: statedValue(crane.heightUnderHookM),
        provenance: baseProvenance,
        detail: "",
    };
}

function assertFiniteInteger(value: number, label: string): number {
    if (!Number.isSafeInteger(value)) {
        throw new RangeError(`Tie-in level calculation produced a non-finite or unsafe ${label}.`);
    }
    return value;
}

export function buildTieInLevels(
    requiredHookHeightM: number,
    spacingM: number,
    freestandingHeightM: number,
): number[] {
    if (!Number.isFinite(requiredHookHeightM) || requiredHookHeightM <= 0) {
        throw new RangeError("Tie-in level calculation needs a finite required hook height above 0 m.");
    }
    if (!Number.isFinite(freestandingHeightM) || freestandingHeightM < 0) {
        throw new RangeError("Tie-in level calculation needs a finite freestanding height of at least 0 m.");
    }
    if (!Number.isFinite(spacingM) || spacingM < MIN_TIE_IN_SPACING_M) {
        throw new RangeError(
            `Tie-in spacing must be at least ${MIN_TIE_IN_SPACING_M} m. ` +
                "This is a software safety limit to prevent excessive calculation, not an engineering limit or a manufacturer tie-in spacing rule.",
        );
    }

    const firstLevel = assertFiniteInteger(Math.floor((freestandingHeightM + TOUCH_TOLERANCE_M) / spacingM) + 1, "start index");
    const lastLevel = assertFiniteInteger(Math.ceil((requiredHookHeightM - TOUCH_TOLERANCE_M) / spacingM) - 1, "end index");
    const count = assertFiniteInteger(Math.max(0, lastLevel - firstLevel + 1), "level count");
    if (count > MAX_TIE_IN_LEVELS) {
        throw new RangeError(
            `Tie-in spacing would generate ${count} levels, above the ${MAX_TIE_IN_LEVELS}-level software safety limit. ` +
                "Use a larger spacing; this limit is not an engineering requirement.",
        );
    }

    const levels: number[] = [];
    for (let index = firstLevel; index <= lastLevel; index += 1) {
        const level = Number((index * spacingM).toFixed(6));
        if (level > freestandingHeightM + TOUCH_TOLERANCE_M && level < requiredHookHeightM - TOUCH_TOLERANCE_M) {
            levels.push(level);
        }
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
    if (tieInSpacing !== null && tieInSpacing.valueM < MIN_TIE_IN_SPACING_M) {
        throw new RangeError(
            `tieInSpacingM must be at least ${MIN_TIE_IN_SPACING_M} m. ` +
                "This is a software safety limit, not an engineering limit or a manufacturer tie-in rule.",
        );
    }

    const { scene, crane, positionM: mast } = input;
    const jibResolution = resolveJibM(crane, input.jibM);
    const requestedJibM = jibResolution.requestedJibM;
    const effectiveJibM = jibResolution.ok ? jibResolution.effectiveJibM : null;
    const slewJibM = jibResolution.ok ? slewGeometryJibM(jibResolution) : null;
    const pickConfiguration = input.reeving === undefined
        ? { jibM: input.jibM }
        : { jibM: input.jibM, reeving: input.reeving };
    const pick = evaluatePick(crane, { radiusM: input.radiusM, loadT: input.loadT, windKmh: input.windKmh }, pickConfiguration);
    const chartHasJib = effectiveJibM !== null && crane.loadChart.some((row) => row.jibM.value === effectiveJibM);
    const slewAvailable = crane.craneType === "trolley-jib" && chartHasJib;
    const counterJibRadius = statedValue(crane.dimensions.counterJibRadiusM);
    const slewRadiusM = Math.max(slewJibM ?? 0, counterJibRadius ?? 0);
    const unavailableReason = crane.craneType !== "trolley-jib"
        ? "Slew-dependent check not performed: crane is not a trolley-jib."
        : !jibResolution.ok && isIssue33Model(crane)
            ? `Slew-dependent check not performed: ${jibResolution.message}`
            : "Slew-dependent check not performed: jib length is not a published load-chart jib value.";
    const checks: PlanCheck[] = [];

    const plotLocation = pointInPolygon(mast, scene.boundary.closedPolygonM);
    checks.push({ id: "mast-in-plot", title: "Mast inside plot", status: plotLocation === "outside" ? "REVIEW" : "PASS", message: plotLocation === "outside" ? "Mast is outside the plot boundary." : "Mast is inside or on the plot boundary." });

    const mastBuilding = Object.values(scene.buildings).find((building) => pointInPolygon(mast, building.polygonM) !== "outside");
    checks.push({ id: "mast-footprint", title: "Mast clear of building footprints", status: mastBuilding ? "REVIEW" : "PASS", message: mastBuilding ? `Mast is inside or on building ${mastBuilding.label}.` : "Mast is outside all building footprints." });

    const boundary = { id: "oversail:boundary", title: "Oversail: plot boundary" };
    if (!slewAvailable) {
        checks.push({ ...boundary, status: "NOT_CHECKED", message: unavailableReason });
    } else if (plotLocation === "outside") {
        checks.push({ ...boundary, status: "REVIEW", message: "Mast is outside the plot, so the jib works over land outside it." });
    } else {
        const spareM = distancePointToPolygon(mast, scene.boundary.closedPolygonM).distance - slewRadiusM;
        checks.push(spareM < -TOUCH_TOLERANCE_M
            ? { ...boundary, status: "REVIEW", message: `Jib oversails the plot boundary by ${(-spareM).toFixed(2)} m; check permission for the land outside.`, actualM: -spareM }
            : { ...boundary, status: "PASS", message: `Jib stays inside the plot with ${Math.max(0, spareM).toFixed(2)} m to spare.`, actualM: Math.max(0, spareM) });
    }

    for (const building of Object.values(scene.buildings).filter((item) => item.kind === "neighbour")) {
        if (!slewAvailable) {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "NOT_CHECKED", message: unavailableReason });
            continue;
        }
        const relation = circlePolygonRelation(mast, slewRadiusM, building.polygonM);
        if (!relation.intersects) {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "PASS", message: `Slew circle clears ${building.label} by ${relation.clearance.toFixed(2)} m.`, actualM: relation.clearance });
        } else if (building.oversailRule === "no_oversail") {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "FAIL", message: `Jib oversails ${building.label} by ${relation.oversail.toFixed(2)} m; no oversail permitted.`, actualM: relation.oversail });
        } else if (building.oversailRule === "oversail_by_permission") {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "REVIEW", message: `Jib oversails ${building.label} by ${relation.oversail.toFixed(2)} m; permission needed.`, actualM: relation.oversail });
        } else {
            checks.push({ id: `oversail:${building.id}`, title: `Oversail: ${building.label}`, status: "REVIEW", message: `Jib oversails ${building.label} by ${relation.oversail.toFixed(2)} m; no oversail rule is recorded.`, actualM: relation.oversail });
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
            const clearance = Math.max(0, distance - slewRadiusM);
            const reaches = clearance <= TOUCH_TOLERANCE_M;
            checks.push({ id: "road", title: "Road clearance", status: reaches ? "REVIEW" : "PASS", message: reaches ? "Jib can pass over the road; keep loads off the carriageway." : `Slew circle clears the road by ${clearance.toFixed(2)} m.`, actualM: clearance });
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

    const heightUnderHook = effectiveJibM === null
        ? {
              valueM: null,
              provenance: `not evaluated: no published jib resolved for the ${Number.isFinite(input.jibM) ? `requested ${input.jibM} m` : "requested"} jib`,
              detail: jibResolution.ok ? "" : jibResolution.message,
          }
        : resolveHeightUnderHookM(crane, effectiveJibM);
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
            ? ` Building heights are unknown within the slew circle: ${unknownHeightBuildings.map((building) => building.label).join(", ")}.`
            : "";
        checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: heightUnderHook.valueM ?? undefined, message: `No known building height within the slew circle to check hook height against.${unknownDetail} ${HEIGHT_DATUM_NOTE}` });
    } else {
        const unknownDetail = unknownHeightBuildings.length > 0
            ? ` Unknown building heights within the slew circle (${unknownHeightBuildings.map((building) => building.label).join(", ")}) may increase the governing requirement.`
            : "";
        const definiteFailDetail = unknownHeightBuildings.length > 0 ? " Unknown heights cannot remove this definite failure." : "";
        const requiredHookHeightM = heightClearanceM === null ? null : governingBuilding.heightM + heightClearanceM;
        const clearanceProvenance = "INDICATIVE user-provided clearance";
        const checkProvenance = heightClearanceM === null
            ? `height under hook ${heightUnderHook.provenance}; freestanding height ${formatProvenance(crane.freestandingHeightM)}`
            : `${clearanceProvenance}; height under hook ${heightUnderHook.provenance}; freestanding height ${formatProvenance(crane.freestandingHeightM)}`;
        const requiredText = requiredHookHeightM === null
            ? "Required hook height = building height + clearance (clearance is not provided)."
            : `Required hook height = ${governingBuilding.heightM} m + ${heightClearanceM} m clearance = ${requiredHookHeightM} m (${clearanceProvenance}).`;
        const base = `Governing building is ${governingBuilding.label} (${governingBuilding.heightM} m). ${requiredText} ${heightUnderHook.detail ? `${heightUnderHook.detail} ` : ""}Crane height under hook: ${heightUnderHook.valueM === null ? "not stated" : `${heightUnderHook.valueM} m`} (${heightUnderHook.provenance}). Freestanding height: ${freestandingHeightM === null ? "not stated" : `${freestandingHeightM} m`} (${formatProvenance(crane.freestandingHeightM)}). ${HEIGHT_DATUM_NOTE}`;
        const hookBelowBuilding = heightUnderHook.valueM !== null && heightUnderHook.valueM + TOUCH_TOLERANCE_M < governingBuilding.heightM;
        const hookBelowRequired = requiredHookHeightM !== null && heightUnderHook.valueM !== null && heightUnderHook.valueM + TOUCH_TOLERANCE_M < requiredHookHeightM;

        if (heightUnderHook.valueM === null) {
            const msg = heightClearanceM === null
                ? `${base} Clearance is not provided and height under hook is not stated for this jib, so hook-height pass/fail cannot be confirmed.${unknownDetail}`
                : `${base} Height-under-hook is not stated for this jib, so hook-height pass/fail cannot be confirmed.${unknownDetail}`;
            checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: undefined, requiredM: requiredHookHeightM ?? undefined, provenance: checkProvenance, message: msg });
        } else if (hookBelowBuilding) {
            const reqMsg = requiredHookHeightM === null
                ? " Hook height is below the governing building height; clearance is not needed to determine this failure."
                : " Hook height is below the required hook height.";
            checks.push({ id: "height-clearance", title: "Height clearance", status: "FAIL", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM ?? governingBuilding.heightM, provenance: checkProvenance, message: `${base}${reqMsg}${unknownDetail}${definiteFailDetail}` });
        } else if (heightClearanceM === null) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: heightUnderHook.valueM, requiredM: undefined, provenance: checkProvenance, message: `${base} Hook height is not below the governing building height, but clearance is not provided; add a sourced or INDICATIVE clearance to complete this check.${unknownDetail}` });
        } else if (requiredHookHeightM !== null && hookBelowRequired) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "FAIL", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, message: `${base} Hook height is below the required hook height.${unknownDetail}${definiteFailDetail}` });
        } else if (requiredHookHeightM !== null && unknownHeightBuildings.length > 0) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, message: `${base} Hook height clears the known building, but height is unknown within the slew circle: ${unknownHeightBuildings.map((building) => building.label).join(", ")}. This check cannot pass or be reviewed until those heights are known.` });
        } else if (requiredHookHeightM !== null && freestandingHeightM === null) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, message: `${base} Hook height meets the requirement, but freestanding height is not stated; tie-in requirement cannot be confirmed.${unknownDetail}` });
        } else if (requiredHookHeightM !== null && freestandingHeightM !== null && freestandingHeightM + TOUCH_TOLERANCE_M < requiredHookHeightM) {
            const spacing = tieInSpacing;
            if (spacing === null) {
                checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, message: `${base} Freestanding height is below required hook height: tie-in required. Tie-in level list not calculated because no tie-in spacing rule was provided (must be sourced or INDICATIVE).${unknownDetail}` });
            } else {
                const tieInLevelsM = buildTieInLevels(requiredHookHeightM, spacing.valueM, freestandingHeightM);
                checks.push({ id: "height-clearance", title: "Height clearance", status: "REVIEW", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, tieInLevelsM, message: `${base} Freestanding height is below required hook height: tie-in required. ${TIE_IN_LEVEL_RULE} Indicative tie-in levels every ${spacing.valueM} m (${spacing.provenance}, not manufacturer positions): ${tieInLevelsM.length > 0 ? tieInLevelsM.map((level) => `${level} m`).join(", ") : "none strictly between the two heights"}.${unknownDetail}` });
            }
        } else if (requiredHookHeightM !== null) {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "PASS", actualM: heightUnderHook.valueM, requiredM: requiredHookHeightM, provenance: checkProvenance, message: `${base} Freestanding height meets the required hook height; tie-in not required by this check.${unknownDetail}` });
        } else {
            checks.push({ id: "height-clearance", title: "Height clearance", status: "NOT_CHECKED", actualM: heightUnderHook.valueM, requiredM: undefined, provenance: checkProvenance, message: `${base} Hook height is not below the governing building height, but clearance is not provided; add a sourced or INDICATIVE clearance to complete this check.${unknownDetail}` });
        }
    }

    return {
        pick,
        checks,
        requestedJibM,
        effectiveJibM,
        reeving: pick.reeving,
    };
}
