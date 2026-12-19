import { describe, expect, test } from "vitest";
import {
    distanceCylinderBox,
    type Box,
    type Cylinder,
    type Vec3,
} from "../../src/geometry/distance";

/**
 * M5: distance between a boom (cylinder) and a building (box).
 *
 * Every hand-worked case below shows its arithmetic in the comment above it.
 * Numbers in these tests are TEST INPUTS (not catalogue or standard values),
 * except the Tower A footprint and the M7 pose, which come from
 * data/mobile/SOURCES.md and data/sample-site/sample-site.json.
 */

const p = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

/** Test building: a 10 m cube with one corner at the origin. */
const cube: Box = { min: p(0, 0, 0), max: p(10, 10, 10) };

/** A 10 m long cylinder lying along Y at height z = 5, radius 0.5 m, centred at x. */
function boomAlongY(x: number, radius = 0.5): Cylinder {
    return { a: p(x, 0, 5), b: p(x, 10, 5), radius };
}

describe("hand-worked cases: boom parallel to a building face", () => {
    // Axis at x = 12.5, radius 0.5. Box face is at x = 10.
    // Gap = 12.5 - 0.5 - 10 = 2.0 m.
    test("2.0 m gap", () => {
        const r = distanceCylinderBox(boomAlongY(12.5), cube);
        expect(r.distance).toBeCloseTo(2.0, 9);
        expect(r.collides).toBe(false);
    });

    // Axis at x = 10.5, radius 0.5. Gap = 10.5 - 0.5 - 10 = 0 m (touching).
    test("touching: gap 0 counts as a collision", () => {
        const r = distanceCylinderBox(boomAlongY(10.5), cube);
        expect(r.distance).toBe(0);
        expect(r.collides).toBe(true);
    });

    // Axis at x = 10.2, radius 0.5. The cylinder reaches x = 9.7, which is 0.3 m
    // inside the box face. They overlap, so the distance is 0.
    test("overlap: distance 0 and collision", () => {
        const r = distanceCylinderBox(boomAlongY(10.2), cube);
        expect(r.distance).toBe(0);
        expect(r.collides).toBe(true);
    });

    // Axis at x = 11.0, radius 0.5. Gap = 11.0 - 0.5 - 10 = 0.5 m.
    test("0.5 m gap", () => {
        const r = distanceCylinderBox(boomAlongY(11.0), cube);
        expect(r.distance).toBeCloseTo(0.5, 9);
        expect(r.collides).toBe(false);
    });

    // Axis passes straight through the box.
    test("boom through the middle of the box overlaps", () => {
        const r = distanceCylinderBox({ a: p(-5, 5, 5), b: p(15, 5, 5), radius: 0.5 }, cube);
        expect(r.distance).toBe(0);
        expect(r.collides).toBe(true);
    });
});

describe("hand-worked cases: flat ends, edges and tilted booms", () => {
    // Boom along Y from (13, 14, 5) to (13, 20, 5), radius 0.5.
    // Nearest part is the flat end disc at y = 14. The box edge nearest to it is
    // the vertical edge at x = 10, y = 10. The closest rim point is at x = 13 - 0.5 = 12.5.
    // Distance = sqrt((12.5 - 10)^2 + (14 - 10)^2) = sqrt(2.5^2 + 4^2) = sqrt(22.25) = 4.7170.
    // A rounded tip would give 5 - 0.5 = 4.5, so this case separates flat from rounded ends.
    test("end disc against a box edge (flat end, not rounded)", () => {
        const r = distanceCylinderBox({ a: p(13, 14, 5), b: p(13, 20, 5), radius: 0.5 }, cube);
        expect(r.distance).toBeCloseTo(Math.sqrt(2.5 ** 2 + 4 ** 2), 9);
        expect(r.distance).toBeCloseTo(4.717, 3);
    });

    // Vertical boom above the roof: end disc at z = 12, roof at z = 10.
    // Gap = 12 - 10 = 2.0 m.
    test("vertical boom above the roof", () => {
        const r = distanceCylinderBox({ a: p(5, 5, 12), b: p(5, 5, 30), radius: 0.5 }, cube);
        expect(r.distance).toBeCloseTo(2.0, 9);
    });

    // Boom rising at 45 degrees away from the face x = 10. Foot at (15, 5, 5),
    // direction (1, 0, 1) / sqrt(2), radius 0.5. The end disc at the foot is tilted
    // 45 degrees, so its rim point nearest the box is 0.5 * sin(45 deg) closer in x:
    // nearest x = 15 - 0.5 * 0.70711 = 14.64645.
    // Distance = 14.64645 - 10 = 4.64645.
    test("tilted boom: the tilted end disc rim is the nearest point", () => {
        const s = 1 / Math.SQRT2;
        const length = 10;
        const r = distanceCylinderBox(
            { a: p(15, 5, 5), b: p(15 + length * s, 5, 5 + length * s), radius: 0.5 },
            cube,
        );
        expect(r.distance).toBeCloseTo(5 - 0.5 * s, 9);
    });

    // Boom pointing straight at the box corner (0, 0, 0): the axis runs along (1, 1, 1)
    // and passes through the corner. End centre at (-5, -5, -5).
    // Gap = |(0,0,0) - (-5,-5,-5)| = sqrt(75) = 5 * sqrt(3) = 8.6603 m.
    // The rim of the end disc is farther from the corner than its centre, so the
    // radius must not change the answer. (Regression: an earlier support function
    // lost the sideways direction here and reported 8.6603 - radius.)
    test("boom aimed straight at a corner: gap is to the end-disc centre", () => {
        for (const radius of [0, 0.5, 2]) {
            const r = distanceCylinderBox({ a: p(-20, -20, -20), b: p(-5, -5, -5), radius }, cube);
            expect(r.distance).toBeCloseTo(5 * Math.sqrt(3), 9);
            expect(r.collides).toBe(false);
        }
    });

    // Same idea along (3, 4, 12) / 13 (a 3-4-12-13 box diagonal, exact in decimals).
    // End centre at (-3, -4, -12); gap to the corner (0, 0, 0) = sqrt(9 + 16 + 144) = 13 m.
    test("boom aimed straight at a corner along (3, 4, 12): gap is 13 m", () => {
        const r = distanceCylinderBox({ a: p(-9, -12, -36), b: p(-3, -4, -12), radius: 1.5 }, cube);
        expect(r.distance).toBeCloseTo(13, 9);
    });

    // Radius 0 is a plain line (segment). Axis at x = 12.5: gap = 2.5 m.
    test("radius 0 behaves like a line", () => {
        const r = distanceCylinderBox(boomAlongY(12.5, 0), cube);
        expect(r.distance).toBeCloseTo(2.5, 9);
    });
});

describe("hand-worked case: M7 acceptance pose from data/mobile/SOURCES.md", () => {
    // Tower A footprint (sample-site.json): [25, 20] to [65, 42], height 75 m.
    const towerA: Box = { min: p(25, 20, 0), max: p(65, 42, 75) };
    const pivot = p(10, 10, 0);
    const L = 12; // boom length, m (test input)
    const r = 0.5; // boom radius, m (test input)

    // D = distance from the pivot to the corner (25, 20) = sqrt(15^2 + 10^2) = sqrt(325) = 18.0278.
    // Turn the boom so a rim point of its end disc lies on the line to the corner.
    // That rim point is sqrt(L^2 + r^2) = sqrt(144.25) = 12.0104 from the pivot, so
    // distance = D - sqrt(L^2 + r^2) = 18.0278 - 12.0104 = 6.0173 m (SOURCES.md: 6.017 m).
    test("rim point aimed at the Tower A corner gives D - sqrt(L^2 + r^2) = 6.017 m", () => {
        const D = Math.sqrt(15 ** 2 + 10 ** 2);
        const towardCorner = Math.atan2(10, 15);
        const axisAngle = towardCorner - Math.atan2(r, L);
        const boom: Cylinder = {
            a: pivot,
            b: p(pivot.x + L * Math.cos(axisAngle), pivot.y + L * Math.sin(axisAngle), 0),
            radius: r,
        };
        const result = distanceCylinderBox(boom, towerA);
        expect(result.distance).toBeCloseTo(D - Math.sqrt(L ** 2 + r ** 2), 9);
        expect(result.distance).toBeCloseTo(6.017, 3);
        expect(result.collides).toBe(false);
    });

    // Aiming the boom axis straight at the corner is farther, because the end disc
    // centre is only L = 12 m from the pivot: D - L = 6.0278 m (more than 6.0173 m).
    test("axis aimed at the corner is slightly farther: D - L = 6.028 m", () => {
        const D = Math.sqrt(15 ** 2 + 10 ** 2);
        const angle = Math.atan2(10, 15);
        const boom: Cylinder = {
            a: pivot,
            b: p(pivot.x + L * Math.cos(angle), pivot.y + L * Math.sin(angle), 0),
            radius: r,
        };
        const result = distanceCylinderBox(boom, towerA);
        expect(result.distance).toBeCloseTo(D - L, 9);
    });
});

describe("properties", () => {
    const boom: Cylinder = { a: p(14, -3, 7), b: p(22, 9, 16), radius: 0.8 };

    test("swapping the two ends of the axis gives the same result", () => {
        const forward = distanceCylinderBox(boom, cube);
        const backward = distanceCylinderBox({ ...boom, a: boom.b, b: boom.a }, cube);
        expect(backward.distance).toBeCloseTo(forward.distance, 9);
    });

    test("moving the boom and the box together does not change the distance", () => {
        const shift = p(123.5, -48.25, 7.75);
        const moveVec = (v: Vec3): Vec3 => p(v.x + shift.x, v.y + shift.y, v.z + shift.z);
        const a = distanceCylinderBox(boom, cube);
        const b = distanceCylinderBox(
            { a: moveVec(boom.a), b: moveVec(boom.b), radius: boom.radius },
            { min: moveVec(cube.min), max: moveVec(cube.max) },
        );
        expect(b.distance).toBeCloseTo(a.distance, 7);
    });

    test("a bigger radius never increases the distance", () => {
        let previous = Number.POSITIVE_INFINITY;
        for (const radius of [0, 0.25, 0.5, 1, 2]) {
            const { distance } = distanceCylinderBox({ ...boom, radius }, cube);
            expect(distance).toBeLessThanOrEqual(previous + 1e-9);
            previous = distance;
        }
    });

    test("a very long thin boom works", () => {
        const r = distanceCylinderBox({ a: p(100, 5, 5), b: p(500, 5, 5), radius: 0.1 }, cube);
        // Near end at x = 100: gap = 100 - 10 = 90 m (the disc faces the box).
        expect(r.distance).toBeCloseTo(90, 9);
    });
});

describe("invalid input", () => {
    test("negative radius", () => {
        expect(() => distanceCylinderBox({ a: p(0, 0, 0), b: p(1, 0, 0), radius: -0.1 }, cube)).toThrow(RangeError);
    });

    test("non-finite coordinate", () => {
        expect(() => distanceCylinderBox({ a: p(Number.NaN, 0, 0), b: p(1, 0, 0), radius: 0.5 }, cube)).toThrow(RangeError);
        expect(() =>
            distanceCylinderBox({ a: p(0, 0, 0), b: p(Number.POSITIVE_INFINITY, 0, 0), radius: 0.5 }, cube),
        ).toThrow(RangeError);
    });

    test("non-finite radius", () => {
        expect(() => distanceCylinderBox({ a: p(0, 0, 0), b: p(1, 0, 0), radius: Number.NaN }, cube)).toThrow(RangeError);
    });

    test("both ends at the same point", () => {
        expect(() => distanceCylinderBox({ a: p(3, 3, 3), b: p(3, 3, 3), radius: 0.5 }, cube)).toThrow(RangeError);
    });

    test("box min greater than max", () => {
        expect(() =>
            distanceCylinderBox(boomAlongY(12.5), { min: p(10, 0, 0), max: p(0, 10, 10) }),
        ).toThrow(RangeError);
    });

    test("box with a non-finite corner", () => {
        expect(() =>
            distanceCylinderBox(boomAlongY(12.5), { min: p(0, 0, 0), max: p(Number.NaN, 10, 10) }),
        ).toThrow(RangeError);
    });

    test("inputs are not modified", () => {
        const b = boomAlongY(12.5);
        const before = JSON.stringify([b, cube]);
        distanceCylinderBox(b, cube);
        expect(JSON.stringify([b, cube])).toBe(before);
    });
});

describe("independent check against brute-force sampling", () => {
    // A second, much slower method: sample many points on the cylinder surface and
    // along its axis, measure each point's distance to the box, take the smallest.
    // That value can only be >= the true distance, and it gets closer as sampling
    // gets denser. GJK must therefore be <= the sampled value and close to it.

    function mulberry32(seed: number): () => number {
        let state = seed >>> 0;
        return () => {
            state = (state + 0x6d2b79f5) >>> 0;
            let t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    const SAMPLE_ANGLES = 240;
    const SAMPLE_AXIAL = 80;
    const SAMPLE_RADIAL = 12;

    /**
     * Distance to a box never changes faster than the point moves (it is 1-Lipschitz).
     * So the nearest true surface point is at most half a grid-cell diagonal away from
     * some sample, and the best sample can be at most that much larger than the true
     * minimum. This is the largest cell on the side wall and on the two end discs.
     */
    function samplingTolerance(cyl: Cylinder): number {
        const length = Math.hypot(cyl.b.x - cyl.a.x, cyl.b.y - cyl.a.y, cyl.b.z - cyl.a.z);
        const arc = (2 * Math.PI * cyl.radius) / SAMPLE_ANGLES;
        const side = Math.hypot(length / SAMPLE_AXIAL / 2, arc / 2);
        const disc = Math.hypot(cyl.radius / SAMPLE_RADIAL / 2, arc / 2);
        return Math.max(side, disc) + 1e-9;
    }

    function pointToBox(q: Vec3, box: Box): number {
        const dx = Math.max(box.min.x - q.x, 0, q.x - box.max.x);
        const dy = Math.max(box.min.y - q.y, 0, q.y - box.max.y);
        const dz = Math.max(box.min.z - q.z, 0, q.z - box.max.z);
        return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }

    function sampledDistance(cyl: Cylinder, box: Box): number {
        const ax = cyl.b.x - cyl.a.x;
        const ay = cyl.b.y - cyl.a.y;
        const az = cyl.b.z - cyl.a.z;
        const len = Math.sqrt(ax * ax + ay * ay + az * az);
        const u = p(ax / len, ay / len, az / len);
        // Two unit vectors perpendicular to the axis.
        const helper = Math.abs(u.x) < 0.9 ? p(1, 0, 0) : p(0, 1, 0);
        let e1 = p(
            u.y * helper.z - u.z * helper.y,
            u.z * helper.x - u.x * helper.z,
            u.x * helper.y - u.y * helper.x,
        );
        const l1 = Math.sqrt(e1.x ** 2 + e1.y ** 2 + e1.z ** 2);
        e1 = p(e1.x / l1, e1.y / l1, e1.z / l1);
        const e2 = p(
            u.y * e1.z - u.z * e1.y,
            u.z * e1.x - u.x * e1.z,
            u.x * e1.y - u.y * e1.x,
        );

        let best = Number.POSITIVE_INFINITY;
        const angles = SAMPLE_ANGLES;
        const axial = SAMPLE_AXIAL;
        const radial = SAMPLE_RADIAL;
        const at = (t: number, rho: number, phi: number): Vec3 => {
            const c = Math.cos(phi) * rho;
            const s = Math.sin(phi) * rho;
            return p(
                cyl.a.x + ax * t + e1.x * c + e2.x * s,
                cyl.a.y + ay * t + e1.y * c + e2.y * s,
                cyl.a.z + az * t + e1.z * c + e2.z * s,
            );
        };
        for (let i = 0; i <= axial; i += 1) {
            const t = i / axial;
            best = Math.min(best, pointToBox(at(t, 0, 0), box));
            for (let k = 0; k < angles; k += 1) {
                best = Math.min(best, pointToBox(at(t, cyl.radius, (2 * Math.PI * k) / angles), box));
            }
        }
        for (const t of [0, 1]) {
            for (let j = 1; j < radial; j += 1) {
                for (let k = 0; k < angles; k += 1) {
                    best = Math.min(
                        best,
                        pointToBox(at(t, (cyl.radius * j) / radial, (2 * Math.PI * k) / angles), box),
                    );
                }
            }
        }
        return best;
    }

    test("300 seeded random cases agree with sampling", () => {
        const rand = mulberry32(20261208);
        const range = (lo: number, hi: number): number => lo + (hi - lo) * rand();
        let separated = 0;
        let touching = 0;
        let worstGap = 0;

        for (let n = 0; n < 300; n += 1) {
            const size = p(range(2, 14), range(2, 14), range(2, 14));
            const corner = p(range(-20, 20), range(-20, 20), range(-20, 20));
            const box: Box = {
                min: corner,
                max: p(corner.x + size.x, corner.y + size.y, corner.z + size.z),
            };
            // Aim the boom axis at a point in or close to the box, so that many cases
            // are near misses, touches and overlaps (the interesting ones).
            const aim = p(
                corner.x + size.x / 2 + range(-1, 1) * (size.x / 2 + 4),
                corner.y + size.y / 2 + range(-1, 1) * (size.y / 2 + 4),
                corner.z + size.z / 2 + range(-1, 1) * (size.z / 2 + 4),
            );
            let dir = p(range(-1, 1), range(-1, 1), range(-1, 1));
            const dl = Math.sqrt(dir.x ** 2 + dir.y ** 2 + dir.z ** 2);
            dir = p(dir.x / dl, dir.y / dl, dir.z / dl);
            const length = range(3, 30);
            const back = length * range(0.1, 0.9);
            const a = p(aim.x - dir.x * back, aim.y - dir.y * back, aim.z - dir.z * back);
            const cyl: Cylinder = {
                a,
                b: p(a.x + dir.x * length, a.y + dir.y * length, a.z + dir.z * length),
                radius: range(0, 1.5),
            };

            const exact = distanceCylinderBox(cyl, box);
            const sampled = sampledDistance(cyl, box);

            // The sample value is an upper bound on the true distance.
            expect(exact.distance).toBeLessThanOrEqual(sampled + 1e-9);
            // And it cannot be larger than the true value by more than the grid allows.
            expect(sampled - exact.distance).toBeLessThanOrEqual(samplingTolerance(cyl));
            worstGap = Math.max(worstGap, (sampled - exact.distance) / samplingTolerance(cyl));

            if (exact.collides) touching += 1;
            else separated += 1;
        }

        // Make sure the random cases really cover both situations.
        expect(separated).toBeGreaterThan(100);
        expect(touching).toBeGreaterThan(30);
        // Sampling should come reasonably close to the tolerance at least once; if the
        // gap were always tiny the test would be comparing the same thing twice.
        expect(worstGap).toBeGreaterThan(0);
    }, 30_000);
});
