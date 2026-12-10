/**
 * T6: pure 2D clearance geometry kernel.
 *
 * All coordinates, distances and radii are in metres. The kernel works in the
 * project's plan convention: X = East, Y = North. It has no rendering, UI or
 * third-party dependencies and can be used by T7 (clearance rings) and T8
 * (oversail messages).
 *
 * Polygons are simple, implicitly closed loops of at least three points. The
 * first point is not repeated at the end. Consecutive duplicate points are
 * tolerated (zero-length edges); self-intersecting polygons are not supported.
 * Boundary checks use a 1 nanometre tolerance, matching the M5 distance kernel.
 *
 * A "point on an edge" is reported as `boundary`, not as inside or outside, so
 * callers do not have to guess. Touching a polygon counts as an intersection,
 * consistent with the M5 collision convention.
 *
 * No code is taken from earlier cycles, Chili3D, or any CAD library.
 */

/** A point in the plan, in metres. */
export interface Point2 {
    readonly x: number;
    readonly y: number;
}

/** A simple, implicitly closed polygon. The first point is not repeated. */
export type Polygon2 = readonly Point2[];

/** Where a point lies relative to a polygon. */
export type PointLocation = "inside" | "outside" | "boundary";

/** Result of the shortest distance from a point to a polygon boundary. */
export interface PointPolygonDistance {
    /** Shortest distance to the polygon boundary, in metres. Never negative. */
    readonly distance: number;
    /** Inside, outside, or exactly on the boundary (within tolerance). */
    readonly location: PointLocation;
    /** Nearest point on the polygon boundary, in metres. */
    readonly nearestPoint: Point2 | null;
}

/** Clearance and intersection of a circle or annulus with a polygon region. */
export interface AnnulusPolygonRelation {
    /**
     * True when the closed ring touches or overlaps the polygon region. A ring
     * touching the boundary counts as an intersection.
     */
    readonly intersects: boolean;
    /**
     * Shortest gap between the ring and the polygon region, in metres. Zero
     * when they touch or overlap.
     */
    readonly clearance: number;
    /**
     * Radial depth of the ring's outer circle inside the polygon region, in
     * metres. Zero when there is no intersection. For a circle this is the
     * familiar oversail depth.
     *
     * For an annulus with a non-zero inner radius this is an outer-circle
     * measure only, not a general annulus oversail. T8 should use
     * {@link circlePolygonRelation} for conventional mast/building oversail
     * checks; use {@link annulusPolygonRelation} when ring intersection or
     * clearance is what is needed.
     */
    readonly oversail: number;
}

/** A circle is an annulus whose inner radius is zero. */
export type CirclePolygonRelation = AnnulusPolygonRelation;

/** Result of comparing an actual clearance with a required clearance. */
export interface ClearanceCheck {
    readonly actual: number;
    readonly required: number;
    /**
     * Shortfall, in metres. Zero when the requirement is met within tolerance;
     * otherwise `required - actual`.
     */
    readonly violation: number;
    /** True exactly when `violation` is zero. */
    readonly passes: boolean;
}

/**
 * Distances at or below this value (1 nanometre) count as touching. This is an
 * absolute tolerance chosen for site-scale geometry (coordinates around 100 m),
 * where double precision is far finer than 1 nm. It is deliberately not
 * scale-aware: at very large coordinates or for sub-nanometre features the
 * classification may become unreliable. Keep it fixed until an architectural
 * requirement justifies making it configurable.
 */
const TOUCH_TOLERANCE_M = 1e-9;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

function assertFiniteNumber(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertFinitePoint(name: string, point: Point2): void {
    assertFiniteNumber(`${name}.x`, point.x);
    assertFiniteNumber(`${name}.y`, point.y);
}

function assertNonNegativeNumber(name: string, value: number): void {
    if (!Number.isFinite(value) || value < 0) {
        throw new RangeError(`${name} must be a finite number that is 0 or more.`);
    }
}

function assertValidPolygon(polygon: Polygon2): void {
    if (!Array.isArray(polygon) || polygon.length < 3) {
        throw new RangeError("polygon must contain at least three points.");
    }
    polygon.forEach((point, index) => assertFinitePoint(`polygon[${index}]`, point));
}

function at<T>(items: readonly T[], index: number): T {
    const item = items[index];
    if (item === undefined) {
        throw new Error("Internal error: index out of range.");
    }
    return item;
}

// ---------------------------------------------------------------------------
// Point-to-segment distance
// ---------------------------------------------------------------------------

function closestPointOnSegment(point: Point2, a: Point2, b: Point2): Point2 {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) {
        return { x: a.x, y: a.y };
    }
    const projection = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
    const t = Math.min(1, Math.max(0, projection));
    return { x: a.x + t * dx, y: a.y + t * dy };
}

function distancePointToSegmentUnchecked(point: Point2, a: Point2, b: Point2): number {
    const closest = closestPointOnSegment(point, a, b);
    return Math.hypot(point.x - closest.x, point.y - closest.y);
}

/**
 * Shortest distance from `point` to the closed segment `a`-`b`, in metres.
 *
 * A zero-length segment is treated as a single point.
 *
 * @throws RangeError for non-finite coordinates.
 */
export function distancePointToSegment(point: Point2, a: Point2, b: Point2): number {
    assertFinitePoint("point", point);
    assertFinitePoint("segment.a", a);
    assertFinitePoint("segment.b", b);
    return distancePointToSegmentUnchecked(point, a, b);
}

// ---------------------------------------------------------------------------
// Point in polygon
// ---------------------------------------------------------------------------

/**
 * Classify a point against a polygon.
 *
 * A point within 1 nanometre of an edge or vertex is `boundary`, even if a
 * ray-crossing count would otherwise call it inside or outside.
 *
 * @throws RangeError for non-finite coordinates or a polygon with fewer than
 *         three points.
 */
export function pointInPolygon(point: Point2, polygon: Polygon2): PointLocation {
    assertFinitePoint("point", point);
    assertValidPolygon(polygon);

    const count = polygon.length;

    // Boundary first: this makes points on vertices and edges unambiguous.
    for (let i = 0; i < count; i += 1) {
        const a = at(polygon, i);
        const b = at(polygon, (i + 1) % count);
        if (distancePointToSegmentUnchecked(point, a, b) <= TOUCH_TOLERANCE_M) {
            return "boundary";
        }
    }

    // Even-odd ray crossing to the east. Points exactly on the ray are already
    // handled by the boundary test above.
    let inside = false;
    for (let i = 0; i < count; i += 1) {
        const a = at(polygon, i);
        const b = at(polygon, (i + 1) % count);
        const crossesRay = a.y > point.y !== b.y > point.y;
        if (!crossesRay) {
            continue;
        }
        const xAtPointY = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);
        if (xAtPointY > point.x) {
            inside = !inside;
        }
    }

    return inside ? "inside" : "outside";
}

// ---------------------------------------------------------------------------
// Point to polygon
// ---------------------------------------------------------------------------

/**
 * Shortest distance from a point to a polygon boundary, in metres.
 *
 * The distance is to the boundary even when the point is inside the polygon.
 * Use {@link distancePointToPolygonRegion} when an inside point should report
 * zero clearance to the region.
 *
 * @throws RangeError for non-finite coordinates or a polygon with fewer than
 *         three points.
 */
export function distancePointToPolygon(point: Point2, polygon: Polygon2): PointPolygonDistance {
    const location = pointInPolygon(point, polygon);

    let distance = Number.POSITIVE_INFINITY;
    let nearestPoint: Point2 | null = null;
    const count = polygon.length;

    for (let i = 0; i < count; i += 1) {
        const a = at(polygon, i);
        const b = at(polygon, (i + 1) % count);
        const closest = closestPointOnSegment(point, a, b);
        const candidate = Math.hypot(point.x - closest.x, point.y - closest.y);
        if (candidate < distance) {
            distance = candidate;
            nearestPoint = closest;
        }
    }

    return { distance, location, nearestPoint };
}

/**
 * Shortest distance from a point to the filled polygon region, in metres.
 *
 * Returns zero when the point is inside the polygon or on its boundary.
 */
export function distancePointToPolygonRegion(point: Point2, polygon: Polygon2): number {
    const result = distancePointToPolygon(point, polygon);
    return result.location === "outside" ? result.distance : 0;
}

// ---------------------------------------------------------------------------
// Circle and annulus versus polygon
// ---------------------------------------------------------------------------

interface SegmentAnnulusResult {
    readonly distance: number;
    readonly intersects: boolean;
}

/**
 * Distance from a segment to an annulus.
 *
 * The distance from the centre to points along the segment covers the whole
 * interval [dMin, dMax], because the distance is continuous and dMin/dMax occur
 * at the clamped projection and at an endpoint respectively. If that interval
 * meets [inner, outer], the segment touches the ring; otherwise the gap is to
 * whichever radial side is nearer.
 */
function distanceSegmentToAnnulus(
    a: Point2,
    b: Point2,
    centre: Point2,
    innerRadius: number,
    outerRadius: number,
): SegmentAnnulusResult {
    const closest = closestPointOnSegment(centre, a, b);
    const dMin = Math.hypot(centre.x - closest.x, centre.y - closest.y);
    const dA = Math.hypot(centre.x - a.x, centre.y - a.y);
    const dB = Math.hypot(centre.x - b.x, centre.y - b.y);
    const dMax = Math.max(dA, dB);

    if (dMax < innerRadius - TOUCH_TOLERANCE_M) {
        return { distance: Math.max(0, innerRadius - dMax), intersects: false };
    }
    if (dMin > outerRadius + TOUCH_TOLERANCE_M) {
        return { distance: dMin - outerRadius, intersects: false };
    }
    return { distance: 0, intersects: true };
}

/**
 * Clearance and intersection of a closed annulus with a polygon region.
 *
 * The annulus contains points whose distance from `centre` is between
 * `innerRadius` and `outerRadius`, both inclusive. Use `innerRadius = 0` for a
 * filled circle, or call {@link circlePolygonRelation}.
 *
 * The `oversail` result uses the outer circle and keeps the semantics described
 * on {@link AnnulusPolygonRelation}. For conventional mast/building oversail
 * reporting, T8 should call {@link circlePolygonRelation} instead.
 *
 * @throws RangeError for non-finite values, negative radii, an inner radius
 *         greater than the outer radius, or a polygon with fewer than three
 *         points.
 */
export function annulusPolygonRelation(
    centre: Point2,
    innerRadius: number,
    outerRadius: number,
    polygon: Polygon2,
): AnnulusPolygonRelation {
    assertFinitePoint("centre", centre);
    assertNonNegativeNumber("innerRadius", innerRadius);
    assertNonNegativeNumber("outerRadius", outerRadius);
    if (innerRadius > outerRadius) {
        throw new RangeError("innerRadius must not be greater than outerRadius.");
    }

    const centreDistance = distancePointToPolygon(centre, polygon);
    const centreToRegion = centreDistance.location === "outside" ? centreDistance.distance : 0;
    const oversail = (): number => Math.max(0, outerRadius - centreToRegion);

    // When the centre is inside, the polygon region reaches every distance from
    // 0 out to its farthest vertex. The ring therefore overlaps unless its
    // inner radius is beyond that farthest vertex. This also catches a ring
    // lying wholly inside the polygon, where no edge crosses the ring.
    if (centreDistance.location === "inside") {
        let farthestVertex = 0;
        for (const vertex of polygon) {
            farthestVertex = Math.max(farthestVertex, Math.hypot(centre.x - vertex.x, centre.y - vertex.y));
        }
        if (innerRadius <= farthestVertex + TOUCH_TOLERANCE_M) {
            return { intersects: true, clearance: 0, oversail: oversail() };
        }
        return {
            intersects: false,
            clearance: Math.max(0, innerRadius - farthestVertex),
            oversail: 0,
        };
    }

    // A zero inner radius includes the centre itself, so a centre on the
    // boundary is already a touch.
    if (centreDistance.location === "boundary" && innerRadius <= TOUCH_TOLERANCE_M) {
        return { intersects: true, clearance: 0, oversail: oversail() };
    }

    let clearance = Number.POSITIVE_INFINITY;
    const count = polygon.length;

    for (let i = 0; i < count; i += 1) {
        const a = at(polygon, i);
        const b = at(polygon, (i + 1) % count);
        const segment = distanceSegmentToAnnulus(a, b, centre, innerRadius, outerRadius);
        if (segment.intersects) {
            return { intersects: true, clearance: 0, oversail: oversail() };
        }
        clearance = Math.min(clearance, segment.distance);
    }

    return { intersects: false, clearance, oversail: 0 };
}

/**
 * Clearance and intersection of a closed circle with a polygon region.
 *
 * This is an annulus with zero inner radius. The `oversail` value is the depth
 * by which the circle reaches into the polygon, so a mast at distance `d` from
 * a building with radius `r > d` oversails it by `r - d`.
 *
 * @throws RangeError for a non-finite centre or radius, a negative radius, or
 *         a polygon with fewer than three points.
 */
export function circlePolygonRelation(
    centre: Point2,
    radius: number,
    polygon: Polygon2,
): CirclePolygonRelation {
    return annulusPolygonRelation(centre, 0, radius, polygon);
}

// ---------------------------------------------------------------------------
// Clearance verdict
// ---------------------------------------------------------------------------

/**
 * Compare an actual clearance with a required clearance, in metres.
 *
 * This is plain arithmetic, not an engineering rule. The caller supplies the
 * required value and its source. Negative clearances are rejected because a
 * distance cannot be negative. Exactly meeting the requirement passes. A
 * shortfall of up to 1 nanometre is treated as meeting the requirement, and the
 * reported `violation` is then zero so `passes` and `violation` cannot
 * contradict each other; larger shortfalls are reported exactly.
 *
 * @throws RangeError for non-finite or negative values.
 */
export function checkClearance(actual: number, required: number): ClearanceCheck {
    assertNonNegativeNumber("actual", actual);
    assertNonNegativeNumber("required", required);
    const shortfall = Math.max(0, required - actual);
    const violation = shortfall <= TOUCH_TOLERANCE_M ? 0 : shortfall;
    return {
        actual,
        required,
        violation,
        passes: violation === 0,
    };
}
