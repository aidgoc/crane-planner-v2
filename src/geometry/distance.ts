/**
 * M5: minimum distance between a boom (finite cylinder) and a building (box).
 *
 * Units are metres. The kernel only uses Euclidean geometry, so it works in any
 * right-handed axis convention (the project uses X-East, Y-North, Z-Up).
 *
 * Model (see data/mobile/SOURCES.md):
 *  - Boom: a solid cylinder with flat ends. Its axis runs from `a` to `b` and its
 *    radius is a user-supplied parameter (e.g. 0.5 m in the acceptance tests).
 *    Flat ends matter: the hand-calculated M7 pose, D - sqrt(L^2 + r^2), is the
 *    distance to the rim of the end disc, not to a rounded tip.
 *  - Building / power-line wall: an axis-aligned box.
 *
 * Result: `distance` is the gap between the two solids (0 when they touch or
 * overlap) and `collides` is true when the gap is 0. Touching counts as a
 * collision.
 *
 * Method: GJK distance. Both shapes are convex, so the distance equals the
 * length of the shortest vector in the Minkowski difference (cylinder minus box).
 * GJK finds it by repeatedly asking each shape for its farthest point in a given
 * direction (the "support" point). The closest point of each small simplex is
 * found by testing every sub-simplex (vertex, edge, triangle, tetrahedron),
 * which is exact and easy to check by hand.
 *
 * No code is taken from earlier cycles, Chili3D or any CAD library.
 */

/** A point or vector, in metres. */
export interface Vec3 {
    readonly x: number;
    readonly y: number;
    readonly z: number;
}

/** Axis-aligned box, in metres. `min` must be <= `max` on every axis. */
export interface Box {
    readonly min: Vec3;
    readonly max: Vec3;
}

/** Solid cylinder with flat ends. The axis runs from `a` to `b`. */
export interface Cylinder {
    readonly a: Vec3;
    readonly b: Vec3;
    readonly radius: number;
}

export interface DistanceResult {
    /** Gap between the solids in metres. 0 when they touch or overlap. */
    readonly distance: number;
    /** True when the solids touch or overlap (distance is 0). */
    readonly collides: boolean;
}

/** Gaps at or below this value (1 nanometre) count as touching. */
const TOUCH_TOLERANCE_M = 1e-9;
/** GJK stops when the upper and lower bounds on the distance are this close. */
const CONVERGENCE_TOLERANCE_M = 1e-9;
const MAX_ITERATIONS = 200;
/** Tolerance on barycentric weights when testing "inside a simplex". */
const WEIGHT_TOLERANCE = 1e-12;

// ---------------------------------------------------------------------------
// Small vector helpers
// ---------------------------------------------------------------------------

function vec(x: number, y: number, z: number): Vec3 {
    return { x, y, z };
}

function add(p: Vec3, q: Vec3): Vec3 {
    return vec(p.x + q.x, p.y + q.y, p.z + q.z);
}

function sub(p: Vec3, q: Vec3): Vec3 {
    return vec(p.x - q.x, p.y - q.y, p.z - q.z);
}

function scale(p: Vec3, k: number): Vec3 {
    return vec(p.x * k, p.y * k, p.z * k);
}

function dot(p: Vec3, q: Vec3): number {
    return p.x * q.x + p.y * q.y + p.z * q.z;
}

function negate(p: Vec3): Vec3 {
    return vec(-p.x, -p.y, -p.z);
}

function at<T>(items: readonly T[], index: number): T {
    const item = items[index];
    if (item === undefined) {
        throw new Error("Internal error: index out of range.");
    }
    return item;
}

// ---------------------------------------------------------------------------
// Input validation
// ---------------------------------------------------------------------------

function assertFiniteVec(name: string, p: Vec3): void {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        throw new RangeError(`${name} must have finite coordinates.`);
    }
}

function assertValidBox(box: Box): void {
    assertFiniteVec("box.min", box.min);
    assertFiniteVec("box.max", box.max);
    if (box.min.x > box.max.x || box.min.y > box.max.y || box.min.z > box.max.z) {
        throw new RangeError("box.min must not be greater than box.max on any axis.");
    }
}

function assertValidCylinder(cylinder: Cylinder): void {
    assertFiniteVec("cylinder.a", cylinder.a);
    assertFiniteVec("cylinder.b", cylinder.b);
    if (!Number.isFinite(cylinder.radius) || cylinder.radius < 0) {
        throw new RangeError("cylinder.radius must be a finite number that is 0 or more.");
    }
    const axis = sub(cylinder.b, cylinder.a);
    if (dot(axis, axis) === 0) {
        throw new RangeError("cylinder.a and cylinder.b must not be the same point.");
    }
}

// ---------------------------------------------------------------------------
// Support functions: the point of a shape that is farthest along a direction
// ---------------------------------------------------------------------------

function supportBox(box: Box, direction: Vec3): Vec3 {
    return vec(
        direction.x >= 0 ? box.max.x : box.min.x,
        direction.y >= 0 ? box.max.y : box.min.y,
        direction.z >= 0 ? box.max.z : box.min.z,
    );
}

interface PreparedCylinder {
    readonly a: Vec3;
    readonly b: Vec3;
    readonly radius: number;
    /** Unit vector along the axis, from a to b. */
    readonly unitAxis: Vec3;
    /** Two unit vectors that are perpendicular to the axis and to each other. */
    readonly sideA: Vec3;
    readonly sideB: Vec3;
}

function cross(p: Vec3, q: Vec3): Vec3 {
    return vec(p.y * q.z - p.z * q.y, p.z * q.x - p.x * q.z, p.x * q.y - p.y * q.x);
}

function prepareCylinder(cylinder: Cylinder): PreparedCylinder {
    const axis = sub(cylinder.b, cylinder.a);
    const length = Math.sqrt(dot(axis, axis));
    const unitAxis = scale(axis, 1 / length);

    // Build the sideways frame once. Start from the world axis that is least
    // aligned with the boom so the cross product is well conditioned.
    const ax = Math.abs(unitAxis.x);
    const ay = Math.abs(unitAxis.y);
    const az = Math.abs(unitAxis.z);
    const helper = ax <= ay && ax <= az ? vec(1, 0, 0) : ay <= az ? vec(0, 1, 0) : vec(0, 0, 1);
    const first = cross(unitAxis, helper);
    const sideA = scale(first, 1 / Math.sqrt(dot(first, first)));
    const sideB = cross(unitAxis, sideA);

    return { a: cylinder.a, b: cylinder.b, radius: cylinder.radius, unitAxis, sideA, sideB };
}

function supportCylinder(cylinder: PreparedCylinder, direction: Vec3): Vec3 {
    // Along the axis, the farthest end is a or b. Across the axis, the farthest
    // point is on the rim of that end disc, in the direction of the sideways
    // part of `direction`.
    //
    // The sideways part is measured on the fixed frame (sideA, sideB). Subtracting
    // the axial part from `direction` instead would leave only rounding noise when
    // the direction is almost parallel to the axis (a boom pointing straight at a
    // corner), and the noise could point along the axis and put the "rim" point
    // outside the cylinder.
    const along = dot(direction, cylinder.unitAxis);
    const end = along >= 0 ? cylinder.b : cylinder.a;
    const u = dot(direction, cylinder.sideA);
    const w = dot(direction, cylinder.sideB);
    const sidewaysLength = Math.sqrt(u * u + w * w);
    if (sidewaysLength === 0 || cylinder.radius === 0) {
        return end;
    }
    const k = cylinder.radius / sidewaysLength;
    return add(end, add(scale(cylinder.sideA, u * k), scale(cylinder.sideB, w * k)));
}

// ---------------------------------------------------------------------------
// Closest point to the origin on a simplex (1 to 4 points)
// ---------------------------------------------------------------------------

/** Solves the square system `matrix * x = rhs`. Returns undefined if singular. */
function solveLinear(matrix: number[][], rhs: number[]): number[] | undefined {
    const n = rhs.length;
    const m = matrix.map((row, i) => [...row, at(rhs, i)]);
    for (let col = 0; col < n; col += 1) {
        let pivotRow = col;
        for (let row = col + 1; row < n; row += 1) {
            if (Math.abs(at(at(m, row), col)) > Math.abs(at(at(m, pivotRow), col))) {
                pivotRow = row;
            }
        }
        const pivotValue = at(at(m, pivotRow), col);
        if (Math.abs(pivotValue) < 1e-14) {
            return undefined;
        }
        const swap = at(m, col);
        m[col] = at(m, pivotRow);
        m[pivotRow] = swap;
        const pivot = at(m, col);
        for (let row = col + 1; row < n; row += 1) {
            const target = at(m, row);
            const factor = at(target, col) / at(pivot, col);
            for (let k = col; k <= n; k += 1) {
                target[k] = at(target, k) - factor * at(pivot, k);
            }
        }
    }
    const x: number[] = new Array<number>(n).fill(0);
    for (let row = n - 1; row >= 0; row -= 1) {
        const r = at(m, row);
        let sum = at(r, n);
        for (let k = row + 1; k < n; k += 1) {
            sum -= at(r, k) * at(x, k);
        }
        x[row] = sum / at(r, row);
    }
    return x;
}

interface ClosestResult {
    /** Closest point to the origin on the simplex. */
    readonly point: Vec3;
    /** The smallest set of simplex points that still contains `point`. */
    readonly kept: readonly Vec3[];
    /** True when the origin is inside the simplex (a tetrahedron). */
    readonly containsOrigin: boolean;
}

/**
 * Closest point to the origin on the convex hull of `points`.
 *
 * For every subset of the points, find the point of its affine hull closest to
 * the origin (weights that sum to 1). The subset is valid when all weights are
 * non-negative, meaning that point lies inside the sub-simplex. The answer is the
 * valid subset whose point is nearest to the origin.
 */
function closestPointOnSimplex(points: readonly Vec3[]): ClosestResult {
    const count = points.length;
    let best: { point: Vec3; kept: Vec3[]; lengthSquared: number } | undefined;

    for (let mask = 1; mask < 1 << count; mask += 1) {
        const subset: Vec3[] = [];
        for (let i = 0; i < count; i += 1) {
            if ((mask & (1 << i)) !== 0) {
                subset.push(at(points, i));
            }
        }
        const k = subset.length;

        let weights: number[] | undefined;
        if (k === 1) {
            weights = [1];
        } else {
            // Minimise |sum(w_i * P_i)|^2 subject to sum(w_i) = 1 (Lagrange):
            //   [ G  1 ] [w ]   [0]
            //   [ 1ᵀ 0 ] [mu] = [1]     with G_ij = P_i . P_j
            const matrix: number[][] = [];
            for (let i = 0; i < k; i += 1) {
                const row: number[] = [];
                for (let j = 0; j < k; j += 1) {
                    row.push(dot(at(subset, i), at(subset, j)));
                }
                row.push(1);
                matrix.push(row);
            }
            matrix.push([...new Array<number>(k).fill(1), 0]);
            const rhs = [...new Array<number>(k).fill(0), 1];
            const solution = solveLinear(matrix, rhs);
            weights = solution === undefined ? undefined : solution.slice(0, k);
        }

        if (weights === undefined || weights.some((w) => w < -WEIGHT_TOLERANCE)) {
            continue;
        }

        let point = vec(0, 0, 0);
        for (let i = 0; i < k; i += 1) {
            point = add(point, scale(at(subset, i), at(weights, i)));
        }
        const lengthSquared = dot(point, point);
        if (best === undefined || lengthSquared < best.lengthSquared) {
            best = { point, kept: subset, lengthSquared };
        }
    }

    if (best === undefined) {
        // Numerical corner case: fall back to the vertex nearest the origin.
        let nearest = at(points, 0);
        for (const p of points) {
            if (dot(p, p) < dot(nearest, nearest)) {
                nearest = p;
            }
        }
        return { point: nearest, kept: [nearest], containsOrigin: false };
    }

    return {
        point: best.point,
        kept: best.kept,
        containsOrigin: best.kept.length === 4,
    };
}

// ---------------------------------------------------------------------------
// GJK distance between a cylinder and a box
// ---------------------------------------------------------------------------

/**
 * Minimum distance between a boom (cylinder) and a building (box).
 *
 * @throws RangeError for non-finite coordinates, a negative radius, a box whose
 *         min exceeds its max, or a cylinder whose two ends are the same point.
 */
export function distanceCylinderBox(cylinder: Cylinder, box: Box): DistanceResult {
    assertValidCylinder(cylinder);
    assertValidBox(box);

    const prepared = prepareCylinder(cylinder);

    // Support point of the Minkowski difference (cylinder minus box).
    const support = (direction: Vec3): Vec3 =>
        sub(supportCylinder(prepared, direction), supportBox(box, negate(direction)));

    const centreCylinder = scale(add(cylinder.a, cylinder.b), 0.5);
    const centreBox = scale(add(box.min, box.max), 0.5);
    let direction = sub(centreCylinder, centreBox);
    if (dot(direction, direction) === 0) {
        direction = vec(1, 0, 0);
    }

    let simplex: Vec3[] = [support(direction)];
    let closest: Vec3 = at(simplex, 0);
    let lowerBound = 0;

    for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
        const closestSquared = dot(closest, closest);
        const closestLength = Math.sqrt(closestSquared);
        if (closestLength <= TOUCH_TOLERANCE_M) {
            return { distance: 0, collides: true };
        }

        const next = support(negate(closest));

        // Every point p of the Minkowski difference satisfies p . closest >= next . closest,
        // so |p| >= (next . closest) / |closest|. That is a lower bound on the distance.
        lowerBound = Math.max(lowerBound, dot(next, closest) / closestLength);
        if (closestLength - lowerBound <= CONVERGENCE_TOLERANCE_M) {
            return finish(closestLength);
        }

        // A repeated support point means no further progress is possible.
        // This exit is only a safeguard against rounding. If `next` is (almost exactly) a point
        // of the simplex, then next . closest >= |closest|^2, because `closest` is the point of
        // the simplex nearest the origin. So lowerBound >= |closest| and the convergence check
        // above has already returned. `closestLength` here is therefore the exact distance up
        // to rounding error, not an overestimate. The iteration cap below is different: it
        // returns the lower bound, which can only under-report the gap (the safe side).
        if (simplex.some((p) => dot(sub(p, next), sub(p, next)) < 1e-24)) {
            return finish(closestLength);
        }

        const result = closestPointOnSimplex([...simplex, next]);
        if (result.containsOrigin) {
            return { distance: 0, collides: true };
        }
        simplex = [...result.kept];
        closest = result.point;
    }

    // Not converged: report the lower bound, which can only under-estimate the gap
    // (the safe side for a clearance check).
    return finish(lowerBound);
}

function finish(distance: number): DistanceResult {
    if (distance <= TOUCH_TOLERANCE_M) {
        return { distance: 0, collides: true };
    }
    return { distance, collides: false };
}
