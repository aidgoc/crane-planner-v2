import type { BoundaryArc2DM, BoundaryElement2DM, BoundaryLine2DM } from "../scene/sceneModel";
import { distance2DM, type Point2DM } from "../scene/units";

export type GeometryResult<T> =
    | { readonly ok: true; readonly value: T }
    | { readonly ok: false; readonly error: string };

export function computePolygonAreaM2(polygon: readonly Point2DM[]): number {
    const n = polygon.length;
    if (n < 3) return 0;

    let twiceArea = 0;
    for (let i = 0; i < n; i++) {
        const curr = polygon[i];
        const next = polygon[(i + 1) % n];
        if (!curr || !next) continue;
        twiceArea += curr.x * next.y - next.x * curr.y;
    }
    return Math.abs(twiceArea) / 2;
}

/**
 * Exact area of a W x D rectangle with one circular corner fillet of radius R:
 *   Area = (W * D) - (R^2 - 0.25 * pi * R^2)
 */
export function computeFilletedRectAreaM2(widthM: number, depthM: number, cornerRadiusM: number): number {
    if (!Number.isFinite(widthM) || !Number.isFinite(depthM) || !Number.isFinite(cornerRadiusM)) {
        throw new RangeError("Dimensions and corner radius must be finite.");
    }
    if (widthM <= 0 || depthM <= 0 || cornerRadiusM < 0) {
        throw new RangeError("Width and depth must be positive, and corner radius non-negative.");
    }
    return widthM * depthM - cornerRadiusM * cornerRadiusM * (1 - Math.PI / 4);
}

/**
 * Samples a DXF CCW arc into points (metres) from startAngleRad to endAngleRad.
 */
export function sampleArcPointsM(arc: BoundaryArc2DM, segments = 32): Point2DM[] {
    if (!Number.isInteger(segments) || segments < 2) {
        throw new RangeError(`segments must be an integer >= 2, got ${segments}.`);
    }
    const start = arc.startAngleRad;
    let end = arc.endAngleRad;
    if (end <= start) {
        end += 2 * Math.PI;
    }

    const pts: Point2DM[] = [];
    const step = (end - start) / segments;
    for (let i = 0; i <= segments; i++) {
        const angle = start + i * step;
        pts.push({
            x: arc.center.x + arc.radiusM * Math.cos(angle),
            y: arc.center.y + arc.radiusM * Math.sin(angle),
        });
    }
    return pts;
}

export function computeExtrudedVolumeM3(
    polygonM: readonly Point2DM[],
    heightM: number | null,
): GeometryResult<number> {
    if (polygonM.length < 3) {
        return { ok: false, error: "Footprint polygon requires at least 3 vertices." };
    }
    if (heightM === null || typeof heightM !== "number" || !Number.isFinite(heightM) || heightM <= 0) {
        return {
            ok: false,
            error: `Cannot compute extruded volume: heightM must be a finite positive number (got ${heightM}).`,
        };
    }

    const areaM2 = computePolygonAreaM2(polygonM);
    if (areaM2 <= 0) {
        return { ok: false, error: "Footprint polygon has zero area." };
    }

    return { ok: true, value: areaM2 * heightM };
}

export function pointInPolygon2D(pt: Point2DM, polygon: readonly Point2DM[]): boolean {
    if (polygon.length < 3) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const pi = polygon[i];
        const pj = polygon[j];
        if (!pi || !pj) continue;

        const intersects =
            pi.y > pt.y !== pj.y > pt.y &&
            pt.x < ((pj.x - pi.x) * (pt.y - pi.y)) / (pj.y - pi.y) + pi.x;
        if (intersects) inside = !inside;
    }
    return inside;
}

export function polygonCentroid2D(polygon: readonly Point2DM[]): Point2DM {
    if (polygon.length === 0) return { x: 0, y: 0 };
    let sx = 0;
    let sy = 0;
    for (const p of polygon) {
        sx += p.x;
        sy += p.y;
    }
    return { x: sx / polygon.length, y: sy / polygon.length };
}

/** 0.1 mm endpoint matching tolerance when chaining DXF boundary entities into a closed loop. */
export const DEFAULT_BOUNDARY_GAP_TOLERANCE_M = 1e-4;

const BULGE_ZERO_EPSILON = 1e-9;

export function pointToSegmentDistance2DM(pt: Point2DM, a: Point2DM, b: Point2DM): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= BULGE_ZERO_EPSILON) {
        return distance2DM(pt, a);
    }
    const t = Math.max(0, Math.min(1, ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / lenSq));
    return Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy));
}

/**
 * Shortest distance (metres) from `pt` to any edge of an implicitly closed polygon.
 */
export function minPointToPolygonPerimeterDistanceM(pt: Point2DM, polygon: readonly Point2DM[]): number {
    if (polygon.length === 0) return Number.POSITIVE_INFINITY;
    let minDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < polygon.length; i++) {
        const a = polygon[i];
        const b = polygon[(i + 1) % polygon.length];
        if (!a || !b) continue;
        const d = pointToSegmentDistance2DM(pt, a, b);
        if (d < minDist) minDist = d;
    }
    return minDist;
}

/**
 * Decomposes an LWPOLYLINE (vertices in metres + optional DXF bulge factors) into
 * straight line segments and CCW circular arc elements for boundary chaining.
 */
export function decomposeLwpolylineToBoundarySegments(
    verticesM: readonly Point2DM[],
    bulges: readonly number[],
    isClosed: boolean,
): { lines: BoundaryLine2DM[]; arcs: BoundaryArc2DM[] } {
    if (verticesM.length < 2) {
        throw new Error("LWPOLYLINE boundary must contain at least 2 vertices.");
    }

    const lines: BoundaryLine2DM[] = [];
    const arcs: BoundaryArc2DM[] = [];
    const segmentCount = isClosed ? verticesM.length : verticesM.length - 1;

    for (let i = 0; i < segmentCount; i++) {
        const p1 = verticesM[i];
        const p2 = verticesM[(i + 1) % verticesM.length];
        if (!p1 || !p2) continue;

        const chordLen = distance2DM(p1, p2);
        if (chordLen <= BULGE_ZERO_EPSILON) continue;

        const bulge = bulges[i] ?? 0;
        if (Math.abs(bulge) <= BULGE_ZERO_EPSILON) {
            lines.push({ type: "line", start: p1, end: p2 });
            continue;
        }

        const absBulge = Math.abs(bulge);
        const radiusM = (chordLen * (1 + absBulge * absBulge)) / (4 * absBulge);
        const signedOffset = (chordLen * (1 - absBulge * absBulge)) / (4 * bulge);
        const midX = (p1.x + p2.x) / 2;
        const midY = (p1.y + p2.y) / 2;
        const leftUnitX = -(p2.y - p1.y) / chordLen;
        const leftUnitY = (p2.x - p1.x) / chordLen;
        const center: Point2DM = {
            x: midX + signedOffset * leftUnitX,
            y: midY + signedOffset * leftUnitY,
        };

        const a1 = Math.atan2(p1.y - center.y, p1.x - center.x);
        const a2 = Math.atan2(p2.y - center.y, p2.x - center.x);
        // BoundaryArc2DM sweeps CCW from startAngleRad to endAngleRad (matching DXF ARC).
        arcs.push({
            type: "arc",
            center,
            radiusM,
            startAngleRad: bulge > 0 ? a1 : a2,
            endAngleRad: bulge > 0 ? a2 : a1,
        });
    }

    return { lines, arcs };
}

function selectNorthEastCornerArcRadiusM(
    arcs: readonly BoundaryArc2DM[],
    closedPolygonM: readonly Point2DM[],
): number | null {
    if (arcs.length === 0 || closedPolygonM.length === 0) return null;

    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const pt of closedPolygonM) {
        if (pt.x < minX) minX = pt.x;
        if (pt.x > maxX) maxX = pt.x;
        if (pt.y < minY) minY = pt.y;
        if (pt.y > maxY) maxY = pt.y;
    }

    const midX = (minX + maxX) / 2;
    const midY = (minY + maxY) / 2;
    const neCorner: Point2DM = { x: maxX, y: maxY };

    let bestArc: BoundaryArc2DM | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const arc of arcs) {
        if (arc.center.x < midX || arc.center.y < midY) continue;
        const distToNe = distance2DM(arc.center, neCorner);
        if (distToNe < bestDist) {
            bestDist = distToNe;
            bestArc = arc;
        }
    }

    return bestArc ? bestArc.radiusM : null;
}

interface ChainCandidate {
    readonly element: BoundaryElement2DM;
    readonly forwardPts: readonly Point2DM[];
    used: boolean;
}

/**
 * Chains unordered boundary LINE and ARC entities end-to-end into a single closed loop.
 * Throws if empty, disconnected, or failing to close within `toleranceM`.
 */
export function chainBoundaryLoop(
    lines: readonly BoundaryLine2DM[],
    arcs: readonly BoundaryArc2DM[],
    toleranceM = DEFAULT_BOUNDARY_GAP_TOLERANCE_M,
): { elements: BoundaryElement2DM[]; closedPolygonM: Point2DM[]; neCornerArcRadiusM: number | null } {
    const candidates: ChainCandidate[] = [
        ...lines.map((line) => ({
            element: line as BoundaryElement2DM,
            forwardPts: [line.start, line.end] as const,
            used: false,
        })),
        ...arcs.map((arc) => ({
            element: arc as BoundaryElement2DM,
            forwardPts: sampleArcPointsM(arc, 32),
            used: false,
        })),
    ];

    const first = candidates[0];
    if (!first) {
        throw new Error("Boundary loop does not close: no boundary segments found.");
    }

    first.used = true;
    const orderedElements: BoundaryElement2DM[] = [first.element];
    const polygon: Point2DM[] = [...first.forwardPts];
    const startPt = polygon[0];
    if (!startPt) {
        throw new Error("Boundary loop does not close: empty boundary segment.");
    }

    for (let step = 1; step < candidates.length; step++) {
        const tail = polygon[polygon.length - 1];
        if (!tail) break;

        let matched: ChainCandidate | undefined;
        let reverseOrder = false;

        for (const candidate of candidates) {
            if (candidate.used) continue;
            const cStart = candidate.forwardPts[0];
            const cEnd = candidate.forwardPts[candidate.forwardPts.length - 1];
            if (!cStart || !cEnd) continue;

            if (distance2DM(tail, cStart) <= toleranceM) {
                matched = candidate;
                reverseOrder = false;
                break;
            }
            if (distance2DM(tail, cEnd) <= toleranceM) {
                matched = candidate;
                reverseOrder = true;
                break;
            }
        }

        if (!matched) {
            throw new Error(
                `Boundary loop does not close: disconnected segment at (${tail.x.toFixed(3)}, ${tail.y.toFixed(3)}).`,
            );
        }

        matched.used = true;
        orderedElements.push(matched.element);

        const pts = reverseOrder ? [...matched.forwardPts].reverse() : matched.forwardPts;
        for (let k = 1; k < pts.length; k++) {
            const pt = pts[k];
            if (pt) polygon.push(pt);
        }
    }

    const endPt = polygon[polygon.length - 1];
    if (!endPt) {
        throw new Error("Boundary loop does not close: no closing vertex.");
    }

    const closingGapM = distance2DM(endPt, startPt);
    if (closingGapM > toleranceM) {
        throw new Error(
            `Boundary loop does not close: gap of ${closingGapM.toFixed(4)} m between end and start.`,
        );
    }

    if (polygon.length > 3) {
        polygon.pop();
    }

    return {
        elements: orderedElements,
        closedPolygonM: polygon,
        neCornerArcRadiusM: selectNorthEastCornerArcRadiusM(arcs, polygon),
    };
}
