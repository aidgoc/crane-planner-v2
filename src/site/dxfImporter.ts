import DxfParser, {
    type IArcEntity,
    type ICircleEntity,
    type IEntity,
    type ILineEntity,
    type ILwpolylineEntity,
    type ITextEntity,
} from "dxf-parser";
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
    PLANNING_DISCLAIMER,
    type Point2DM,
    resolveDxfUnits,
    toMetres,
    WORLD_LENGTH_UNIT,
} from "../scene/units";
import {
    chainBoundaryLoop,
    computePolygonAreaM2,
    pointInPolygon2D,
    polygonCentroid2D,
} from "./geometry";

export interface ParseDxfSiteOptions {
    readonly name?: string;
    readonly buildingHeightsM?: Readonly<Record<string, number>>;
    readonly citation?: string;
}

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

function extractHeightFromLabelM(label: string): number | null {
    const match = label.match(/(\d+(?:\.\d+)?)\s*m\b/i);
    if (!match?.[1]) return null;
    const parsed = Number.parseFloat(match[1]);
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

function pointToPolygonBoundingDistM(pt: Point2DM, polygon: readonly Point2DM[]): number {
    let minDist = distance2DM(pt, polygonCentroid2D(polygon));
    for (const v of polygon) {
        const d = distance2DM(pt, v);
        if (d < minDist) minDist = d;
    }
    return minDist;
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

export function importSiteFromDxf(dxfText: string, options: ParseDxfSiteOptions = {}): SiteScene {
    if (typeof dxfText !== "string" || dxfText.trim().length === 0) {
        throw new Error("DXF content is empty.");
    }

    validateOverrides(options.buildingHeightsM);

    const parsed = new DxfParser().parseSync(dxfText);
    if (!parsed || !Array.isArray(parsed.entities) || parsed.entities.length === 0) {
        throw new Error("Invalid DXF file: no entities found.");
    }

    const rawInsunits = parsed.header?.$INSUNITS;
    const insunitsCode = typeof rawInsunits === "number" ? rawInsunits : 0;
    resolveDxfUnits(insunitsCode);

    const boundaryLines: BoundaryLine2DM[] = [];
    const boundaryArcs: BoundaryArc2DM[] = [];
    const roadYValues: number[] = [];
    const powerLineXs: number[] = [];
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

        if (layer === "SITE_BOUNDARY" && isLineEntity(entity)) {
            const p0 = entity.vertices[0];
            const p1 = entity.vertices[1];
            if (p0 && p1) {
                boundaryLines.push({
                    type: "line",
                    start: { x: toMetres(p0.x, insunitsCode), y: toMetres(p0.y, insunitsCode) },
                    end: { x: toMetres(p1.x, insunitsCode), y: toMetres(p1.y, insunitsCode) },
                });
            }
            continue;
        }

        if (layer === "SITE_BOUNDARY" && isArcEntity(entity)) {
            boundaryArcs.push({
                type: "arc",
                center: {
                    x: toMetres(entity.center.x, insunitsCode),
                    y: toMetres(entity.center.y, insunitsCode),
                },
                radiusM: toMetres(entity.radius, insunitsCode),
                startAngleRad: entity.startAngle,
                endAngleRad: entity.endAngle,
            });
            continue;
        }

        if (FEATURE_LAYERS.has(layer) && isLwpolylineEntity(entity) && entity.shape && entity.vertices.length >= 3) {
            const polygonM = entity.vertices.map((v) => ({
                x: toMetres(v.x, insunitsCode),
                y: toMetres(v.y, insunitsCode),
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
                    x: toMetres(entity.center.x, insunitsCode),
                    y: toMetres(entity.center.y, insunitsCode),
                },
                radiusM: toMetres(entity.radius, insunitsCode),
            });
            continue;
        }

        if (layer === "ROAD" && isLineEntity(entity)) {
            const p0 = entity.vertices[0];
            const p1 = entity.vertices[1];
            if (p0 && p1) {
                const y0 = toMetres(p0.y, insunitsCode);
                const y1 = toMetres(p1.y, insunitsCode);
                if (Math.abs(y0 - y1) < 1e-4) {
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
                    const x0 = toMetres(p0.x, insunitsCode);
                    const x1 = toMetres(p1.x, insunitsCode);
                    if (Math.abs(x0 - x1) < 1e-4) {
                        powerLineXs.push(x0);
                    }
                }
            } else if (isCircleEntity(entity)) {
                powerLinePoles.push({
                    x: toMetres(entity.center.x, insunitsCode),
                    y: toMetres(entity.center.y, insunitsCode),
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
                    x: toMetres(entity.startPoint.x, insunitsCode),
                    y: toMetres(entity.startPoint.y, insunitsCode),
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
            const d = pointToPolygonBoundingDistM(t.positionM, poly.polygonM);
            if (d < bestDist) {
                bestDist = d;
                bestText = t;
            }
        }
        if (bestText && bestDist <= 25) {
            bestText.used = true;
            matchedLabels[polyIdx] = bestText.text;
        }
    }

    const buildings: Record<string, BuildingModel> = {};
    const supplyZones: Record<string, SupplyZoneModel> = {};

    rawPolygons.forEach((poly, idx) => {
        const label = matchedLabels[idx] ?? `${poly.layer}_${idx + 1}`;
        const id = normalizeId(label, idx + 1);

        if (poly.layer === "SUPPLY_ZONE") {
            supplyZones[id] = { id, layer: poly.layer, label, polygonM: poly.polygonM };
            return;
        }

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
            citation,
            ...(kind === "neighbour" ? { oversailRule: inferOversailRule(label) } : {}),
        };
    });

    const noGoZones: NoGoZoneModel[] = rawNoGoZones.map((zone) => {
        const labelMatch = allTexts.find(
            (t) => /^NO-GO:/i.test(t.text) && distance2DM(t.positionM, zone.centerM) <= zone.radiusM + 10,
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

    const powerLineX = powerLineXs[0];
    const powerLineText = allTexts.find((t) => /\bOVERHEAD LINE\b/i.test(t.text))?.text;
    const powerLine: PowerLineHazardModel | null =
        powerLineX !== undefined
            ? {
                  layer: "POWER_LINE",
                  xM: powerLineX,
                  poleCentersM: powerLinePoles,
                  voltageKv: powerLineText ? parseVoltageFromText(powerLineText) : null,
                  clearanceM: null,
                  provenance: "INDICATIVE",
                  citation,
              }
            : null;

    return {
        schemaVersion: "2.0",
        name: options.name ?? "Imported DXF Site",
        disclaimer: PLANNING_DISCLAIMER,
        units: WORLD_LENGTH_UNIT,
        insunitsCode,
        origin: "DXF world origin (metres: +X east, +Y north, +Z up)",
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
        powerLine,
    };
}
