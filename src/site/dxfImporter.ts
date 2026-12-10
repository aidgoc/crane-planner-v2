import DxfParser, {
    type IArcEntity,
    type ICircleEntity,
    type IEntity,
    type ILineEntity,
    type ILwpolylineEntity,
    type ITextEntity,
} from "dxf-parser";

type LwVertex = ILwpolylineEntity["vertices"][number];
import type {
    BoundaryArc2DM,
    BoundaryLine2DM,
    BuildingKind,
    BuildingModel,
    NoGoZoneModel,
    OversailRule,
    PowerLineHazardModel,
    RoadCorridorModel,
    SiteScene,
    SupplyZoneModel,
} from "../scene/sceneModel";
import {
    distance2DM,
    type DxfLengthUnit,
    PLANNING_DISCLAIMER,
    type Point2DM,
    resolveDxfUnits,
    resolveUnitOverride,
    WORLD_LENGTH_UNIT,
} from "../scene/units";
import {
    chainBoundaryLoop,
    computePolygonAreaM2,
    decomposeLwpolylineToBoundarySegments,
    minPointToPolygonPerimeterDistanceM,
    pointInPolygon2D,
} from "./geometry";

export interface ParseDxfSiteOptions {
    readonly name?: string;
    readonly buildingHeightsM?: Readonly<Record<string, number>>;
    readonly unitOverride?: Exclude<DxfLengthUnit, "unitless"> | number;
    readonly citation?: string;
}

/** Tolerance (0.1 mm) for checking horizontal ROAD or vertical POWER_LINE DXF segments. */
const AXIS_ALIGNMENT_TOLERANCE_M = 1e-4;

/** Maximum distance (metres) from a footprint perimeter to match an external TEXT label. */
const MAX_LABEL_MATCH_DISTANCE_M = 25;

/** Search margin (metres) outside a NO_GO circle radius for matching its nearby TEXT label. */
const NO_GO_LABEL_SEARCH_MARGIN_M = 10;

/** Horizontal alignment tolerance (metres) when associating poles with a vertical power line. */
const POWER_LINE_POLE_MATCH_TOLERANCE_M = 2;

const FEATURE_LAYERS = new Set(["BUILDING_PROPOSED", "TEMP_WORKS", "NEIGHBOUR", "SUPPLY_ZONE"]);

const IGNORED_ANNOTATION_PATTERNS = [
    /^P\d+>?$/i,
    /^\d+(?:\.\d+)?\s*m$/i,
    /^N$/i,
    /^GATE$/i,
    /^SITE BOUNDARY\b/i,
    /^SAMPLE SITE\b/i,
    /\bDP ROAD\b/i,
    /\bOVERHEAD LINE\b/i,
    /^NO-GO:/i,
];

function isLineEntity(entity: IEntity): entity is ILineEntity {
    return entity.type === "LINE";
}

function isArcEntity(entity: IEntity): entity is IArcEntity {
    return entity.type === "ARC";
}

function isLwpolylineEntity(entity: IEntity): entity is ILwpolylineEntity {
    return entity.type === "LWPOLYLINE";
}

function isCircleEntity(entity: IEntity): entity is ICircleEntity {
    return entity.type === "CIRCLE";
}

function isTextEntity(entity: IEntity): entity is ITextEntity {
    return entity.type === "TEXT";
}

function normalizeId(label: string, fallbackIndex: number): string {
    const upper = label.toUpperCase();
    if (upper.startsWith("TOWER A")) return "tower_a";
    if (upper.startsWith("TOWER B")) return "tower_b";
    if (upper.startsWith("PODIUM")) return "podium";
    if (upper.startsWith("SITE OFFICE")) return "site_office";
    if (upper.includes("NEIGHBOUR") && upper.includes("RESIDENTIAL")) return "nb_east";
    if (upper.includes("NEIGHBOUR") && upper.includes("SCHOOL")) return "nb_north";
    if (upper.includes("REBAR")) return "rebar_yard";
    if (upper.includes("FORMWORK")) return "formwork";
    if (upper.includes("PUMP")) return "pump";

    const slug = label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 32);
    return slug || `feature_${fallbackIndex}`;
}

function allocateUniqueId(
    baseId: string,
    existing: Readonly<Record<string, unknown>>,
    kind: string,
    label: string,
    warnings: string[],
): string {
    if (!Object.hasOwn(existing, baseId)) {
        return baseId;
    }
    let suffix = 2;
    while (Object.hasOwn(existing, `${baseId}_${suffix}`)) {
        suffix++;
    }
    const uniqueId = `${baseId}_${suffix}`;
    warnings.push(`Duplicate ${kind} id "${baseId}" (label "${label}") stored as "${uniqueId}".`);
    return uniqueId;
}

/**
 * Extracts building height only from explicit height annotations (e.g. "H = 24 m" or a
 * standalone trailing height such as "TOWER A  G+24  75.0 m" / "SCHOOL  12.0 m  (NO OVERSAIL)"),
 * avoiding plan dimensions like "22 m x 10 m" or "15 m WIDE".
 */
export function extractHeightFromLabelM(label: string): number | null {
    const explicitMatch = label.match(/\b(?:height|ht|h)\s*[:=]?\s*(\d+(?:\.\d+)?)\s*m\b/i);
    if (explicitMatch?.[1]) {
        const parsed = Number.parseFloat(explicitMatch[1]);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }

    const trailingMatch = label.match(/(?:^|\s)(\d+(?:\.\d+)?)\s*m(?:\s*\([^)]*\))*\s*$/i);
    if (!trailingMatch?.[1] || trailingMatch.index === undefined) {
        return null;
    }

    const prefix = label.slice(0, trailingMatch.index);
    if (/(?:\b(?:x|by)|[×*])\s*$/i.test(prefix)) {
        return null;
    }

    const parsed = Number.parseFloat(trailingMatch[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseVoltageFromText(text: string): number | null {
    const match = text.match(/(\d+(?:\.\d+)?)\s*kV\b/i);
    if (!match?.[1]) return null;
    const parsed = Number.parseFloat(match[1]);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function inferOversailRule(label: string): OversailRule {
    return label.toUpperCase().includes("NO OVERSAIL") ? "no_oversail" : "oversail_by_permission";
}

function validateOverrides(overrides: Readonly<Record<string, number>> | undefined): void {
    if (!overrides) return;
    for (const [id, height] of Object.entries(overrides)) {
        if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) {
            throw new RangeError(
                `Invalid height override for "${id}": ${height}. Expected a finite positive number in metres.`,
            );
        }
    }
}

function scaleCoord(value: number, scaleToMetres: number): number {
    if (!Number.isFinite(value)) {
        throw new RangeError(`Coordinate value must be finite, got ${value}.`);
    }
    return value * scaleToMetres;
}

/**
 * Clean-room S1 DXF importer backed by the MIT `dxf-parser` package.
 * All spatial outputs are converted to canonical metres in the B2 Scene Model.
 */
export function importSiteFromDxf(dxfText: string, options: ParseDxfSiteOptions = {}): SiteScene {
    if (typeof dxfText !== "string" || dxfText.trim().length === 0) {
        throw new Error("DXF content is empty.");
    }

    validateOverrides(options.buildingHeightsM);

    const parsed = new DxfParser().parseSync(dxfText);
    if (!parsed || !Array.isArray(parsed.entities) || parsed.entities.length === 0) {
        throw new Error("Invalid DXF file: no entities found.");
    }

    const warnings: string[] = [];
    const rawInsunits = parsed.header?.$INSUNITS;
    const hasHeaderInsunits = typeof rawInsunits === "number" && Number.isInteger(rawInsunits);
    const insunitsCode: number | null = hasHeaderInsunits ? rawInsunits : null;

    const unitInfo =
        options.unitOverride !== undefined
            ? resolveUnitOverride(options.unitOverride)
            : resolveDxfUnits(insunitsCode ?? undefined);

    if (options.unitOverride !== undefined) {
        if (insunitsCode === null) {
            warnings.push(
                `DXF $INSUNITS header missing; converted coordinates using explicit unitOverride (${unitInfo.name}).`,
            );
        } else if (insunitsCode !== unitInfo.code) {
            warnings.push(
                `DXF $INSUNITS (${insunitsCode}) overridden by explicit unitOverride (${unitInfo.name}).`,
            );
        }
    } else if (insunitsCode === 0) {
        warnings.push(
            "DXF $INSUNITS is 0 (unitless); interpreting drawing coordinates as metres (m) with 1:1 scale.",
        );
    }

    const scale = unitInfo.toMetres;
    const boundaryLines: BoundaryLine2DM[] = [];
    const boundaryArcs: BoundaryArc2DM[] = [];
    const roadYValues: number[] = [];

    interface RawPowerLineSegment {
        readonly xM: number;
        readonly yMinM: number;
        readonly yMaxM: number;
    }
    const powerLineSegments: RawPowerLineSegment[] = [];
    const powerLinePoles: Point2DM[] = [];

    interface MutableNoGoZone {
        id: string;
        label: string;
        centerM: Point2DM;
        radiusM: number;
    }
    const rawNoGoZones: MutableNoGoZone[] = [];

    interface RawPolygon {
        readonly layer: string;
        readonly polygonM: Point2DM[];
        readonly areaM2: number;
    }
    const rawPolygons: RawPolygon[] = [];

    interface RawText {
        readonly layer: string;
        readonly text: string;
        readonly positionM: Point2DM;
        used: boolean;
    }
    const featureTexts: RawText[] = [];
    const allTexts: RawText[] = [];

    const citation = options.citation ?? "Imported DXF geometry (INDICATIVE unless externally cited)";

    for (const entity of parsed.entities) {
        const layer = entity.layer ?? "";

        if (layer === "SITE_BOUNDARY") {
            if (isLineEntity(entity)) {
                const p0 = entity.vertices[0];
                const p1 = entity.vertices[1];
                if (p0 && p1) {
                    boundaryLines.push({
                        type: "line",
                        start: { x: scaleCoord(p0.x, scale), y: scaleCoord(p0.y, scale) },
                        end: { x: scaleCoord(p1.x, scale), y: scaleCoord(p1.y, scale) },
                    });
                }
                continue;
            }
            if (isArcEntity(entity)) {
                boundaryArcs.push({
                    type: "arc",
                    center: {
                        x: scaleCoord(entity.center.x, scale),
                        y: scaleCoord(entity.center.y, scale),
                    },
                    radiusM: scaleCoord(entity.radius, scale),
                    startAngleRad: entity.startAngle,
                    endAngleRad: entity.endAngle,
                });
                continue;
            }
            if (isLwpolylineEntity(entity)) {
                const vertsM = entity.vertices.map((v: LwVertex) => ({
                    x: scaleCoord(v.x, scale),
                    y: scaleCoord(v.y, scale),
                }));
                const bulges = entity.vertices.map((v: LwVertex) => v.bulge ?? 0);
                const decomposed = decomposeLwpolylineToBoundarySegments(vertsM, bulges, Boolean(entity.shape));
                boundaryLines.push(...decomposed.lines);
                boundaryArcs.push(...decomposed.arcs);
                continue;
            }
            throw new Error(
                `Unsupported entity type "${entity.type}" on layer SITE_BOUNDARY. Supported boundary entities are LINE, ARC, and LWPOLYLINE.`,
            );
        }

        if (FEATURE_LAYERS.has(layer) && isLwpolylineEntity(entity) && entity.shape && entity.vertices.length >= 3) {
            const polygonM = entity.vertices.map((v: LwVertex) => ({
                x: scaleCoord(v.x, scale),
                y: scaleCoord(v.y, scale),
            }));
            rawPolygons.push({
                layer,
                polygonM,
                areaM2: computePolygonAreaM2(polygonM),
            });
            continue;
        }

        if (layer === "NO_GO" && isCircleEntity(entity)) {
            rawNoGoZones.push({
                id: `no_go_${rawNoGoZones.length + 1}`,
                label: "No-go exclusion zone",
                centerM: {
                    x: scaleCoord(entity.center.x, scale),
                    y: scaleCoord(entity.center.y, scale),
                },
                radiusM: scaleCoord(entity.radius, scale),
            });
            continue;
        }

        if (layer === "ROAD" && isLineEntity(entity)) {
            const p0 = entity.vertices[0];
            const p1 = entity.vertices[1];
            if (p0 && p1) {
                const y0 = scaleCoord(p0.y, scale);
                const y1 = scaleCoord(p1.y, scale);
                if (Math.abs(y0 - y1) < AXIS_ALIGNMENT_TOLERANCE_M) {
                    roadYValues.push(y0);
                }
            }
            continue;
        }

        if (layer === "POWER_LINE") {
            if (isLineEntity(entity)) {
                const p0 = entity.vertices[0];
                const p1 = entity.vertices[1];
                if (p0 && p1) {
                    const x0 = scaleCoord(p0.x, scale);
                    const x1 = scaleCoord(p1.x, scale);
                    const y0 = scaleCoord(p0.y, scale);
                    const y1 = scaleCoord(p1.y, scale);
                    if (Math.abs(x0 - x1) < AXIS_ALIGNMENT_TOLERANCE_M) {
                        powerLineSegments.push({
                            xM: x0,
                            yMinM: Math.min(y0, y1),
                            yMaxM: Math.max(y0, y1),
                        });
                    } else {
                        warnings.push(
                            `Non-vertical POWER_LINE segment from (${x0.toFixed(2)}, ${y0.toFixed(2)}) to (${x1.toFixed(2)}, ${y1.toFixed(2)}) ignored.`,
                        );
                    }
                }
            } else if (isCircleEntity(entity)) {
                powerLinePoles.push({
                    x: scaleCoord(entity.center.x, scale),
                    y: scaleCoord(entity.center.y, scale),
                });
            }
            continue;
        }

        if (isTextEntity(entity) && typeof entity.text === "string") {
            const text = entity.text.trim();
            const entry: RawText = {
                layer,
                text,
                positionM: {
                    x: scaleCoord(entity.startPoint.x, scale),
                    y: scaleCoord(entity.startPoint.y, scale),
                },
                used: false,
            };
            allTexts.push(entry);

            const isIgnored = IGNORED_ANNOTATION_PATTERNS.some((re) => re.test(text));
            if (!isIgnored && (layer === "ANNOTATION" || FEATURE_LAYERS.has(layer))) {
                featureTexts.push(entry);
            }
        }
    }

    const chained = chainBoundaryLoop(boundaryLines, boundaryArcs);
    const boundaryXs = chained.closedPolygonM.map((p) => p.x);
    const boundaryYs = chained.closedPolygonM.map((p) => p.y);
    const widthM = Math.max(...boundaryXs) - Math.min(...boundaryXs);
    const depthM = Math.max(...boundaryYs) - Math.min(...boundaryYs);
    const areaM2 = computePolygonAreaM2(chained.closedPolygonM);

    // Pair smallest enclosing polygons first so nested footprints (e.g. Tower A inside Podium)
    // do not steal each other's labels regardless of DXF entity order.
    const sortedPolygonIndices = rawPolygons
        .map((poly, idx) => ({ idx, areaM2: poly.areaM2 }))
        .sort((a, b) => a.areaM2 - b.areaM2)
        .map((item) => item.idx);

    const matchedLabels = new Array<string | undefined>(rawPolygons.length);

    for (const polyIdx of sortedPolygonIndices) {
        const poly = rawPolygons[polyIdx];
        if (!poly) continue;
        const insideCandidate = featureTexts.find((t) => !t.used && pointInPolygon2D(t.positionM, poly.polygonM));
        if (insideCandidate) {
            insideCandidate.used = true;
            matchedLabels[polyIdx] = insideCandidate.text;
        }
    }

    for (const polyIdx of sortedPolygonIndices) {
        if (matchedLabels[polyIdx] !== undefined) continue;
        const poly = rawPolygons[polyIdx];
        if (!poly) continue;

        let bestText: RawText | undefined;
        let bestDist = Number.POSITIVE_INFINITY;
        for (const t of featureTexts) {
            if (t.used) continue;
            const d = minPointToPolygonPerimeterDistanceM(t.positionM, poly.polygonM);
            if (d < bestDist) {
                bestDist = d;
                bestText = t;
            }
        }
        if (bestText && bestDist <= MAX_LABEL_MATCH_DISTANCE_M) {
            bestText.used = true;
            matchedLabels[polyIdx] = bestText.text;
        }
    }

    const buildings: Record<string, BuildingModel> = {};
    const supplyZones: Record<string, SupplyZoneModel> = {};

    rawPolygons.forEach((poly, idx) => {
        const label = matchedLabels[idx] ?? `${poly.layer}_${idx + 1}`;
        const baseId = normalizeId(label, idx + 1);

        if (poly.layer === "SUPPLY_ZONE") {
            const id = allocateUniqueId(baseId, supplyZones, "supply zone", label, warnings);
            supplyZones[id] = { id, layer: poly.layer, label, polygonM: poly.polygonM };
            return;
        }

        const id = allocateUniqueId(baseId, buildings, "building", label, warnings);
        const override = options.buildingHeightsM?.[id];
        const labelHeight = extractHeightFromLabelM(label);
        const heightM = override ?? labelHeight ?? null;
        const heightSource =
            override !== undefined ? "override" : labelHeight !== null ? "dxf_label" : "unknown";
        const kind: BuildingKind =
            poly.layer === "NEIGHBOUR"
                ? "neighbour"
                : poly.layer === "TEMP_WORKS"
                  ? "temp_works"
                  : "proposed";

        buildings[id] = {
            id,
            layer: poly.layer,
            label,
            kind,
            polygonM: poly.polygonM,
            heightM,
            heightSource,
            provenance: heightM === null ? "UNKNOWN" : "INDICATIVE",
            citation:
                heightM === null
                    ? "Height unknown — not stated in DXF label or buildingHeightsM override"
                    : citation,
            ...(kind === "neighbour" ? { oversailRule: inferOversailRule(label) } : {}),
        };
    });

    const noGoZones: NoGoZoneModel[] = rawNoGoZones.map((zone) => {
        const labelMatch = allTexts.find(
            (t) =>
                /^NO-GO:/i.test(t.text) &&
                distance2DM(t.positionM, zone.centerM) <= zone.radiusM + NO_GO_LABEL_SEARCH_MARGIN_M,
        );
        const resolvedLabel = labelMatch ? labelMatch.text : zone.label;
        const resolvedId = resolvedLabel.toUpperCase().includes("HERITAGE WELL") ? "well" : zone.id;
        return {
            id: resolvedId,
            label: resolvedLabel,
            centerM: zone.centerM,
            radiusM: zone.radiusM,
            provenance: "INDICATIVE",
            citation,
        };
    });

    const road: RoadCorridorModel | null =
        roadYValues.length >= 2
            ? {
                  layer: "ROAD",
                  yFromM: Math.min(...roadYValues),
                  yToM: Math.max(...roadYValues),
                  note:
                      allTexts.find((t) => /\bDP ROAD\b/i.test(t.text))?.text ??
                      "Public road — keep crane outriggers and loads clear",
              }
            : null;

    const powerLineTexts = allTexts.filter((t) => /\bOVERHEAD LINE\b/i.test(t.text));
    const powerLines: PowerLineHazardModel[] = powerLineSegments.map((seg) => {
        const matchedPoles = powerLinePoles.filter(
            (pole) => Math.abs(pole.x - seg.xM) <= POWER_LINE_POLE_MATCH_TOLERANCE_M,
        );
        let closestText: RawText | undefined;
        let closestDist = Number.POSITIVE_INFINITY;
        for (const textEntry of powerLineTexts) {
            const dist = Math.abs(textEntry.positionM.x - seg.xM);
            if (dist < closestDist) {
                closestDist = dist;
                closestText = textEntry;
            }
        }
        return {
            layer: "POWER_LINE",
            xM: seg.xM,
            poleCentersM: matchedPoles,
            voltageKv: closestText ? parseVoltageFromText(closestText.text) : null,
            clearanceM: null,
            provenance: "INDICATIVE",
            citation,
        };
    });

    return {
        schemaVersion: "2.0",
        name: options.name ?? "Imported DXF Site",
        disclaimer: PLANNING_DISCLAIMER,
        units: WORLD_LENGTH_UNIT,
        insunitsCode,
        origin: "DXF world origin (metres: +X east, +Y north, +Z up)",
        warnings,
        boundary: {
            layer: "SITE_BOUNDARY",
            widthM,
            depthM,
            neCornerArcRadiusM: chained.neCornerArcRadiusM,
            elements: chained.elements,
            closedPolygonM: chained.closedPolygonM,
            areaM2,
        },
        buildings,
        supplyZones,
        noGoZones,
        road,
        powerLines,
    };
}
