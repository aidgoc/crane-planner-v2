import { cloneAndFreeze } from "../document/utils";
import { type Cylinder, distanceCylinderBox } from "../geometry/distance";
import type { SiteScene } from "../scene/sceneModel";
import type { SceneStore } from "../scene/sceneStore";
import { degToRad, distance2DM, PLANNING_DISCLAIMER, type Point2DM } from "../scene/units";
import { lookupMobileCraneCapacity, type MobileCraneConfiguration } from "./capacity";
import { INDICATIVE_BOOM_PIVOT_OFFSET_M } from "./minDistance";
import { evaluateGroundBearing } from "./groundBearing";
import {
    calculatePadReactions,
    getOutriggerFootprint,
    type OutriggerFootprint,
    type PadReactionResult,
} from "./outriggers";
import { adaptSiteSceneToMobileObstacles, type MobileSiteObstacles } from "./siteObstacleAdapter";

/**
 * Pivot offset from crane slew centre along the boom direction (metres, ahead when positive),
 * per `data/mobile/SOURCES.md` and M6 `buildMobileBoomGeometry`.
 */

export type MobileCheckStatus = "PASS" | "FAIL" | "REVIEW" | "NOT_CHECKED";

export interface MobilePlacementInput {
    readonly craneCenterM: Point2DM;
    readonly headingRad: number;
    readonly lengthSpreadM: number;
    readonly widthSpreadM: number;
    readonly eccentricityXM: number;
    readonly eccentricityYM: number;
    readonly totalWeightT: number;
    readonly padAreaM2: number;
    readonly allowableBearingTM2: number | null;
    readonly boomLengthM: number;
    readonly boomElevationDeg: number;
    /** World-frame slew angle in degrees (0 deg = +X East, 90 deg = +Y North, CCW), independent of chassis heading. */
    readonly slewDeg: number;
    /** Boom cylinder radius parameter (metres), per `data/mobile/SOURCES.md`. */
    readonly boomRadiusM: number;
    /** Height of boom foot pivot above ground (metres); must be explicitly supplied by caller. */
    readonly boomPivotHeightM: number;
    /** Boom pivot offset along boom direction (metres, >= 0); defaults to `INDICATIVE_BOOM_PIVOT_OFFSET_M`. */
    readonly pivotOffsetM?: number;
    /** Optional suspended load (tonnes, >= 0) for automatic M1 load-chart lookup. */
    readonly loadT?: number;
    /** M1 chart configuration confirmed by the caller; omitted configuration leaves capacity unchecked. */
    readonly craneConfiguration?: MobileCraneConfiguration;
    /** Required horizontal clearance to buildings (metres); user/project parameter. */
    readonly buildingClearanceM: number;
    /** Optional user-supplied power-line clearance requirement (metres) when DXF omits it. */
    readonly powerLineClearanceM: number | null;
}

export interface BuildingClearanceSummary {
    readonly id: string;
    readonly label: string;
    readonly heightM: number | null;
    readonly distanceM: number | null;
    readonly collides: boolean;
    readonly status: MobileCheckStatus;
    readonly note: string;
}

export interface PowerLineClearanceSummary {
    readonly index: number;
    readonly xM: number;
    readonly horizontalDistanceM: number;
    readonly requiredClearanceM: number | null;
    readonly status: MobileCheckStatus;
    readonly note: string;
}

export interface ExternalCheckSummary {
    readonly status: MobileCheckStatus;
    readonly detail: string;
}

export interface MobilePlacementCalculators {
    readonly assessGroundBearing?: (input: MobilePlacementInput, reactions: PadReactionResult) => ExternalCheckSummary;
    readonly assessLiftCapacity?: (
        input: MobilePlacementInput,
        boomReachM: number,
    ) => ExternalCheckSummary;
}

export interface MobilePlacementSnapshot {
    readonly disclaimer: typeof PLANNING_DISCLAIMER;
    readonly siteName: string | null;
    readonly input: MobilePlacementInput;
    readonly boomCylinder: Cylinder;
    readonly boomTipXYM: Point2DM;
    readonly boomReachFromPivotM: number;
    readonly footprint: OutriggerFootprint;
    readonly padReactions: PadReactionResult;
    readonly buildingClearances: readonly BuildingClearanceSummary[];
    readonly powerLineClearances: readonly PowerLineClearanceSummary[];
    readonly groundBearing: ExternalCheckSummary;
    readonly liftCapacity: ExternalCheckSummary;
    readonly outriggerHazardStatus: MobileCheckStatus;
    readonly outriggerHazardNotes: readonly string[];
    readonly overallStatus: MobileCheckStatus;
}

export type MobilePlacementListener = (snapshot: MobilePlacementSnapshot) => void;

export interface MobilePlacementStore {
    getState(): MobilePlacementSnapshot;
    updateInput(patch: Partial<MobilePlacementInput>): MobilePlacementSnapshot;
    subscribe(listener: MobilePlacementListener): () => void;
    dispose(): void;
}

function assertFiniteInput(input: MobilePlacementInput): void {
    const numericFields: readonly [string, number][] = [
        ["craneCenterM.x", input.craneCenterM.x],
        ["craneCenterM.y", input.craneCenterM.y],
        ["headingRad", input.headingRad],
        ["lengthSpreadM", input.lengthSpreadM],
        ["widthSpreadM", input.widthSpreadM],
        ["eccentricityXM", input.eccentricityXM],
        ["eccentricityYM", input.eccentricityYM],
        ["totalWeightT", input.totalWeightT],
        ["padAreaM2", input.padAreaM2],
        ["boomLengthM", input.boomLengthM],
        ["boomElevationDeg", input.boomElevationDeg],
        ["slewDeg", input.slewDeg],
        ["boomRadiusM", input.boomRadiusM],
        ["boomPivotHeightM", input.boomPivotHeightM],
        ["buildingClearanceM", input.buildingClearanceM],
    ];
    for (const [name, value] of numericFields) {
        if (!Number.isFinite(value)) {
            throw new RangeError(`${name} must be a finite number (got ${value}).`);
        }
    }
    if (input.boomLengthM <= 0) throw new RangeError("boomLengthM must be greater than 0.");
    if (input.boomRadiusM <= 0) throw new RangeError("boomRadiusM must be greater than 0.");
    if (input.boomPivotHeightM < 0) throw new RangeError("boomPivotHeightM must be 0 or greater.");
    if (input.padAreaM2 <= 0) throw new RangeError("padAreaM2 must be greater than 0.");
    if (input.totalWeightT < 0) throw new RangeError("totalWeightT must be 0 or greater.");
    if (input.lengthSpreadM <= 0) throw new RangeError("lengthSpreadM must be greater than 0.");
    if (input.widthSpreadM <= 0) throw new RangeError("widthSpreadM must be greater than 0.");
    if (
        input.pivotOffsetM !== undefined &&
        (!Number.isFinite(input.pivotOffsetM) || input.pivotOffsetM < 0)
    ) {
        throw new RangeError("pivotOffsetM must be a finite number that is 0 or greater.");
    }
    if (input.loadT !== undefined && (!Number.isFinite(input.loadT) || input.loadT < 0)) {
        throw new RangeError("loadT must be a finite number that is 0 or greater.");
    }
    if (input.boomElevationDeg < 0 || input.boomElevationDeg > 90) {
        throw new RangeError("boomElevationDeg must be between 0 and 90 degrees.");
    }
    if (input.buildingClearanceM < 0) throw new RangeError("buildingClearanceM must be 0 or greater.");
    if (
        input.allowableBearingTM2 !== null &&
        (!Number.isFinite(input.allowableBearingTM2) || input.allowableBearingTM2 <= 0)
    ) {
        throw new RangeError("allowableBearingTM2 must be null or greater than 0.");
    }
    if (
        input.powerLineClearanceM !== null &&
        (!Number.isFinite(input.powerLineClearanceM) || input.powerLineClearanceM <= 0)
    ) {
        throw new RangeError("powerLineClearanceM must be null or greater than 0.");
    }
}

function buildBoomGeometry(input: MobilePlacementInput): {
    readonly cylinder: Cylinder;
    readonly tipXYM: Point2DM;
    readonly reachFromPivotM: number;
} {
    const slewRad = degToRad(input.slewDeg);
    const elevRad = degToRad(input.boomElevationDeg);
    const pivotOffset = input.pivotOffsetM ?? INDICATIVE_BOOM_PIVOT_OFFSET_M;

    const dirX = Math.cos(slewRad);
    const dirY = Math.sin(slewRad);

    const baseX = input.craneCenterM.x + pivotOffset * dirX;
    const baseY = input.craneCenterM.y + pivotOffset * dirY;
    const baseZ = input.boomPivotHeightM;

    const horizontalRunM = input.boomLengthM * Math.cos(elevRad);
    const verticalRiseM = input.boomLengthM * Math.sin(elevRad);

    const tipX = baseX + horizontalRunM * dirX;
    const tipY = baseY + horizontalRunM * dirY;
    const tipZ = baseZ + verticalRiseM;

    return {
        cylinder: {
            a: { x: baseX, y: baseY, z: baseZ },
            b: { x: tipX, y: tipY, z: tipZ },
            radius: input.boomRadiusM,
        },
        tipXYM: { x: tipX, y: tipY },
        reachFromPivotM: pivotOffset + horizontalRunM,
    };
}

function pointToRotatedRectDistanceM(
    point: Point2DM,
    rectCenter: Point2DM,
    headingRad: number,
    halfLengthM: number,
    halfWidthM: number,
): number {
    const dx = point.x - rectCenter.x;
    const dy = point.y - rectCenter.y;
    const cosH = Math.cos(headingRad);
    const sinH = Math.sin(headingRad);
    const localX = dx * cosH + dy * sinH;
    const localY = -dx * sinH + dy * cosH;
    const clampedX = Math.max(-halfLengthM, Math.min(halfLengthM, localX));
    const clampedY = Math.max(-halfWidthM, Math.min(halfWidthM, localY));
    return Math.hypot(localX - clampedX, localY - clampedY);
}

function assessOutriggerSiteHazards(
    input: MobilePlacementInput,
    footprint: OutriggerFootprint,
    obstacles: MobileSiteObstacles | null,
): { readonly status: MobileCheckStatus; readonly notes: readonly string[] } {
    if (!obstacles) {
        return { status: "NOT_CHECKED", notes: ["No active site loaded in SceneStore."] };
    }

    const notes: string[] = [];
    let hasFailure = false;
    const halfLengthM = input.lengthSpreadM / 2;
    const halfWidthM = input.widthSpreadM / 2;

    for (const zone of obstacles.noGoZones) {
        const overlappingPads = Object.values(footprint.pads).filter(
            (pad) => distance2DM(pad.position, zone.centerM) <= zone.radiusM,
        );
        if (overlappingPads.length > 0) {
            hasFailure = true;
            for (const pad of overlappingPads) {
                notes.push(`Outrigger pad ${pad.id} falls inside no-go zone "${zone.label}".`);
            }
        } else if (
            pointToRotatedRectDistanceM(
                zone.centerM,
                footprint.center,
                input.headingRad,
                halfLengthM,
                halfWidthM,
            ) <= zone.radiusM
        ) {
            hasFailure = true;
            notes.push(`Outrigger footprint overlaps no-go zone "${zone.label}".`);
        }
    }

    if (obstacles.road) {
        const yMinBand = Math.min(obstacles.road.yFromM, obstacles.road.yToM);
        const yMaxBand = Math.max(obstacles.road.yFromM, obstacles.road.yToM);
        const pads = Object.values(footprint.pads);
        const overlappingPads = pads.filter(
            (pad) => pad.position.y >= yMinBand && pad.position.y <= yMaxBand,
        );
        if (overlappingPads.length > 0) {
            hasFailure = true;
            for (const pad of overlappingPads) {
                notes.push(`Outrigger pad ${pad.id} lies inside road corridor (${obstacles.road.note}).`);
            }
        } else {
            const padYs = pads.map((pad) => pad.position.y);
            const footprintMinY = Math.min(...padYs, footprint.center.y);
            const footprintMaxY = Math.max(...padYs, footprint.center.y);
            if (footprintMaxY >= yMinBand && footprintMinY <= yMaxBand) {
                hasFailure = true;
                notes.push(`Outrigger footprint overlaps road corridor (${obstacles.road.note}).`);
            }
        }
    }

    if (notes.length === 0) {
        notes.push("All outrigger pads are clear of site no-go zones and road corridor.");
    }

    return {
        status: hasFailure ? "FAIL" : "PASS",
        notes,
    };
}

function combineOverallStatus(statuses: readonly MobileCheckStatus[]): MobileCheckStatus {
    if (statuses.includes("FAIL")) return "FAIL";
    if (statuses.includes("REVIEW")) return "REVIEW";
    if (statuses.includes("NOT_CHECKED")) return "NOT_CHECKED";
    return "PASS";
}

export function evaluateMobilePlacement(
    input: MobilePlacementInput,
    scene: SiteScene | null,
    calculators: MobilePlacementCalculators = {},
): MobilePlacementSnapshot {
    assertFiniteInput(input);

    const footprint = getOutriggerFootprint({
        center: input.craneCenterM,
        lengthSpread: input.lengthSpreadM,
        widthSpread: input.widthSpreadM,
        headingRad: input.headingRad,
    });

    const padReactions = calculatePadReactions({
        totalWeight: input.totalWeightT,
        lengthSpread: input.lengthSpreadM,
        widthSpread: input.widthSpreadM,
        eccentricityX: input.eccentricityXM,
        eccentricityY: input.eccentricityYM,
    });

    const boom = buildBoomGeometry(input);
    const obstacles = adaptSiteSceneToMobileObstacles(scene);
    const outriggerHazard = assessOutriggerSiteHazards(input, footprint, obstacles);

    const buildingClearances: BuildingClearanceSummary[] = obstacles
        ? obstacles.buildings.map((b) => {
              if (!b.boundingBoxM) {
                  return {
                      id: b.id,
                      label: b.label,
                      heightM: b.heightM,
                      distanceM: null,
                      collides: false,
                      status: "NOT_CHECKED",
                      note: "Building height is unknown (null); excluded from 3D boom clearance.",
                  };
              }
              const res = distanceCylinderBox(boom.cylinder, b.boundingBoxM);
              const passes = !res.collides && res.distance >= input.buildingClearanceM;
              return {
                  id: b.id,
                  label: b.label,
                  heightM: b.heightM,
                  distanceM: res.distance,
                  collides: res.collides,
                  status: passes ? "PASS" : "FAIL",
                  note: res.collides
                      ? `Boom collides with ${b.label}.`
                      : `${res.distance.toFixed(2)} m gap (limit ${input.buildingClearanceM} m).`,
              };
          })
        : [];

    const powerLineClearances: PowerLineClearanceSummary[] = obstacles
        ? obstacles.powerLines.map((line, index) => {
              const distFromBase = Math.abs(boom.cylinder.a.x - line.xM) - input.boomRadiusM;
              const distFromTip = Math.abs(boom.tipXYM.x - line.xM) - input.boomRadiusM;
              const crossesLine =
                  (boom.cylinder.a.x <= line.xM && boom.tipXYM.x >= line.xM) ||
                  (boom.cylinder.a.x >= line.xM && boom.tipXYM.x <= line.xM);
              const horizontalDistanceM = crossesLine ? 0 : Math.max(0, Math.min(distFromBase, distFromTip));
              const required = line.clearanceM ?? input.powerLineClearanceM;

              if (required === null) {
                  return {
                      index,
                      xM: line.xM,
                      horizontalDistanceM,
                      requiredClearanceM: null,
                      status: "NOT_CHECKED",
                      note: "Power-line clearance threshold not supplied.",
                  };
              }

              const passes = horizontalDistanceM >= required;
              return {
                  index,
                  xM: line.xM,
                  horizontalDistanceM,
                  requiredClearanceM: required,
                  status: passes ? "PASS" : "FAIL",
                  note: `${horizontalDistanceM.toFixed(2)} m horizontal gap vs ${required} m required (INDICATIVE).`,
              };
          })
        : [];

    const groundBearing: ExternalCheckSummary = calculators.assessGroundBearing
        ? calculators.assessGroundBearing(input, padReactions)
        : input.allowableBearingTM2 !== null
          ? (() => {
                const gb = evaluateGroundBearing({
                    reactions: padReactions.reactions,
                    padAreaM2: input.padAreaM2,
                    allowableBearingTM2: input.allowableBearingTM2,
                });
                return {
                    status: gb.verdict,
                    detail:
                        gb.verdict === "PASS"
                            ? `Max bearing ${gb.maxPressureTM2.toFixed(2)} t/m^2 <= ${gb.allowableBearingTM2} t/m^2.`
                            : gb.reasons.join(" "),
                };
            })()
          : padReactions.hasUplift
            ? { status: "FAIL", detail: "Negative pad reaction detected (uplift / tipping)." }
            : {
                  status: "NOT_CHECKED",
                  detail: "Allowable soil bearing capacity not supplied.",
              };

    const liftCapacity: ExternalCheckSummary = calculators.assessLiftCapacity
        ? calculators.assessLiftCapacity(input, boom.reachFromPivotM)
        : input.loadT !== undefined && input.craneConfiguration !== undefined
          ? (() => {
                const lookup = lookupMobileCraneCapacity({
                    boomLengthM: input.boomLengthM,
                    radiusM: boom.reachFromPivotM,
                    configuration: input.craneConfiguration,
                });
                if (lookup.status !== "available") {
                    return {
                        status: "NOT_CHECKED",
                        detail: lookup.message,
                    };
                }
                const passes = input.loadT <= lookup.capacityT;
                return {
                    status: passes ? "PASS" : "FAIL",
                    detail: `${input.loadT.toFixed(2)} t vs ${lookup.capacityT.toFixed(2)} t chart capacity at ${boom.reachFromPivotM.toFixed(2)} m.`,
                };
            })()
          : input.loadT !== undefined
            ? {
                  status: "NOT_CHECKED",
                  detail: "Crane configuration not confirmed against the M1 chart.",
              }
            : {
                  status: "NOT_CHECKED",
                  detail: "Suspended load not supplied for M1 chart capacity lookup.",
              };

    const allStatuses: MobileCheckStatus[] = [
        outriggerHazard.status,
        ...buildingClearances.map((c) => c.status),
        ...powerLineClearances.map((p) => p.status),
        groundBearing.status,
        liftCapacity.status,
    ];

    return cloneAndFreeze({
        disclaimer: PLANNING_DISCLAIMER,
        siteName: scene ? scene.name : null,
        input: { ...input, craneCenterM: { ...input.craneCenterM } },
        boomCylinder: boom.cylinder,
        boomTipXYM: boom.tipXYM,
        boomReachFromPivotM: boom.reachFromPivotM,
        footprint,
        padReactions,
        buildingClearances,
        powerLineClearances,
        groundBearing,
        liftCapacity,
        outriggerHazardStatus: outriggerHazard.status,
        outriggerHazardNotes: outriggerHazard.notes,
        overallStatus: combineOverallStatus(allStatuses),
    });
}

/**
 * Reactive store for Mobile Crane Placement (`M8`).
 * Subscribes to B2 `SceneStore` and recomputes immediately whenever site data or placement inputs change.
 */
export function createMobilePlacementStore(
    sceneStore: SceneStore,
    initialInput: MobilePlacementInput,
    calculators: MobilePlacementCalculators = {},
): MobilePlacementStore {
    let currentInput = {
        ...initialInput,
        craneCenterM: { ...initialInput.craneCenterM },
    };
    let state = evaluateMobilePlacement(currentInput, sceneStore.getScene(), calculators);
    let disposed = false;
    const listeners = new Set<MobilePlacementListener>();

    const notifyListeners = (): void => {
        for (const listener of [...listeners]) {
            listener(state);
        }
    };

    const recomputeAndNotify = (): void => {
        if (disposed) return;
        state = evaluateMobilePlacement(currentInput, sceneStore.getScene(), calculators);
        notifyListeners();
    };

    const unsubscribeScene = sceneStore.subscribe(() => {
        recomputeAndNotify();
    });

    return {
        getState: () => state,

        updateInput: (patch: Partial<MobilePlacementInput>) => {
            if (disposed) {
                throw new Error("Cannot update disposed MobilePlacementStore.");
            }
            const candidateInput: MobilePlacementInput = {
                ...currentInput,
                ...patch,
                craneCenterM: patch.craneCenterM
                    ? { ...patch.craneCenterM }
                    : { ...currentInput.craneCenterM },
            };
            // Validate and compute before committing so rejected patches never poison subsequent scene updates.
            const nextState = evaluateMobilePlacement(candidateInput, sceneStore.getScene(), calculators);
            currentInput = candidateInput;
            state = nextState;
            notifyListeners();
            return state;
        },

        subscribe: (listener: MobilePlacementListener) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },

        dispose: () => {
            disposed = true;
            unsubscribeScene();
            listeners.clear();
        },
    };
}
