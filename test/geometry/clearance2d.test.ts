import { describe, expect, test } from "vitest";
import {
    annulusPolygonRelation,
    checkClearance,
    circlePolygonRelation,
    distancePointToPolygon,
    distancePointToPolygonRegion,
    distancePointToSegment,
    pointInPolygon,
    type Point2,
    type Polygon2,
} from "../../src/geometry/clearance2d";

/**
 * T6: 2D clearance geometry kernel.
 *
 * All lengths are metres. The school footprint and the power-line position come
 * from data/sample-site/sample-site.json, whose loads and clearances are
 * INDICATIVE synthetic values. The 46 m value used below is a generic test-only
 * input (no authoritative engineering or acceptance source is documented in this
 * repository); it is not a standard or engineering requirement. Other shapes
 * below are illustrative geometry for unit tests, not engineering values.
 */

const p = (x: number, y: number): Point2 => ({ x, y });

/** A 10 m by 10 m square with one corner at the origin. */
const square: Polygon2 = [p(0, 0), p(10, 0), p(10, 10), p(0, 10)];

/** Generic test-only clearance input (metres); not an engineering requirement. */
const TEST_REQUIRED_CLEARANCE_M = 46;

describe("point in polygon", () => {
    test("inside, outside and on an edge", () => {
        expect(pointInPolygon(p(5, 5), square)).toBe("inside");
        expect(pointInPolygon(p(15, 5), square)).toBe("outside");
        expect(pointInPolygon(p(-1, 5), square)).toBe("outside");
        expect(pointInPolygon(p(5, 0), square)).toBe("boundary");
        expect(pointInPolygon(p(10, 7), square)).toBe("boundary");
        expect(pointInPolygon(p(0, 0), square)).toBe("boundary");
        expect(pointInPolygon(p(10, 10), square)).toBe("boundary");
    });

    test("concave polygon: the notch is outside", () => {
        const lShape: Polygon2 = [
            p(0, 0),
            p(6, 0),
            p(6, 3),
            p(3, 3),
            p(3, 6),
            p(0, 6),
        ];
        expect(pointInPolygon(p(1, 1), lShape)).toBe("inside");
        expect(pointInPolygon(p(5, 1), lShape)).toBe("inside");
        expect(pointInPolygon(p(1, 5), lShape)).toBe("inside");
        expect(pointInPolygon(p(4, 4), lShape)).toBe("outside");
        expect(pointInPolygon(p(3, 4), lShape)).toBe("boundary");
        expect(pointInPolygon(p(4, 3), lShape)).toBe("boundary");
    });

    test("triangle: vertex and sloping edge", () => {
        const triangle: Polygon2 = [p(0, 0), p(10, 0), p(0, 10)];
        expect(pointInPolygon(p(2, 2), triangle)).toBe("inside");
        expect(pointInPolygon(p(8, 8), triangle)).toBe("outside");
        expect(pointInPolygon(p(5, 5), triangle)).toBe("boundary");
        expect(pointInPolygon(p(0, 10), triangle)).toBe("boundary");
    });

    test("repeated consecutive vertices are tolerated", () => {
        const repeated: Polygon2 = [p(0, 0), p(0, 0), p(10, 0), p(10, 10), p(0, 10)];
        expect(pointInPolygon(p(5, 5), repeated)).toBe("inside");
        expect(pointInPolygon(p(5, 0), repeated)).toBe("boundary");
    });

    test("degenerate zero-area polygon behaves as its boundary", () => {
        const line: Polygon2 = [p(0, 0), p(5, 0), p(10, 0)];
        expect(pointInPolygon(p(5, 0), line)).toBe("boundary");
        expect(pointInPolygon(p(5, 1), line)).toBe("outside");
        expect(pointInPolygon(p(20, 0), line)).toBe("outside");
    });
});

describe("point to line segment", () => {
    test("perpendicular foot and both endpoints", () => {
        // Segment on y = 0 from x = 2 to x = 6.
        // Vertical distance to (4, 3) is 3 m.
        expect(distancePointToSegment(p(4, 3), p(2, 0), p(6, 0))).toBeCloseTo(3, 9);
        // (0, 0) is nearest to the start point (2, 0): distance 2 m.
        expect(distancePointToSegment(p(0, 0), p(2, 0), p(6, 0))).toBeCloseTo(2, 9);
        // (8, 4) is nearest to the end point (6, 0):
        // sqrt((8 - 6)^2 + (4 - 0)^2) = sqrt(4 + 16) = sqrt(20) = 4.4721 m.
        expect(distancePointToSegment(p(8, 4), p(2, 0), p(6, 0))).toBeCloseTo(Math.sqrt(20), 9);
        expect(distancePointToSegment(p(8, 4), p(2, 0), p(6, 0))).toBeCloseTo(4.472, 3);
    });

    test("diagonal segment: hand-worked projection", () => {
        // Segment from (0, 0) to (6, 8), length 10. Point (0, 8).
        // Projection parameter t = (0*6 + 8*8) / 100 = 0.64.
        // Closest point = (3.84, 5.12).
        // Distance = sqrt((0 - 3.84)^2 + (8 - 5.12)^2)
        //          = sqrt(14.7456 + 8.2944) = sqrt(23.04) = 4.8 m.
        expect(distancePointToSegment(p(0, 8), p(0, 0), p(6, 8))).toBeCloseTo(4.8, 9);
    });

    test("zero-length segment is a single point", () => {
        // Distance from (0, 0) to (3, 4) is the 3-4-5 hypotenuse = 5 m.
        expect(distancePointToSegment(p(0, 0), p(3, 4), p(3, 4))).toBeCloseTo(5, 9);
    });

    test("a point on the segment has distance zero", () => {
        expect(distancePointToSegment(p(5, 0), p(2, 0), p(6, 0))).toBe(0);
    });
});

describe("point to polygon", () => {
    test("inside point is 5 m from every side of the square", () => {
        const result = distancePointToPolygon(p(5, 5), square);
        expect(result.location).toBe("inside");
        expect(result.distance).toBeCloseTo(5, 9);
        expect(distancePointToPolygonRegion(p(5, 5), square)).toBe(0);
    });

    test("outside point nearest a side", () => {
        const result = distancePointToPolygon(p(15, 5), square);
        expect(result.location).toBe("outside");
        expect(result.distance).toBeCloseTo(5, 9);
        expect(result.nearestPoint?.x).toBeCloseTo(10, 9);
        expect(result.nearestPoint?.y).toBeCloseTo(5, 9);
        expect(distancePointToPolygonRegion(p(15, 5), square)).toBeCloseTo(5, 9);
    });

    test("outside point nearest a corner", () => {
        // Nearest corner is (10, 10).
        // Distance = sqrt((12 - 10)^2 + (14 - 10)^2)
        //          = sqrt(4 + 16) = sqrt(20) = 4.4721 m.
        const result = distancePointToPolygon(p(12, 14), square);
        expect(result.location).toBe("outside");
        expect(result.distance).toBeCloseTo(Math.sqrt(20), 9);
        expect(result.nearestPoint?.x).toBeCloseTo(10, 9);
        expect(result.nearestPoint?.y).toBeCloseTo(10, 9);
    });

    test("point exactly on an edge", () => {
        const result = distancePointToPolygon(p(5, 0), square);
        expect(result.location).toBe("boundary");
        expect(result.distance).toBe(0);
        expect(distancePointToPolygonRegion(p(5, 0), square)).toBe(0);
    });
});

describe("T6 acceptance cases", () => {
    // School footprint from data/sample-site/sample-site.json (nb_north):
    // x from 8 to 52, y from 78 to 96 (metres).
    const school: Polygon2 = [p(8, 78), p(52, 78), p(52, 96), p(8, 96)];

    test("mast at (30, 40), radius 40 m: school oversail 2.0 m", () => {
        // Nearest school edge is the south edge y = 78 over x in [8, 52].
        // Mast x = 30 lies on that edge's span, so distance = 78 - 40 = 38 m.
        // Oversail = radius - distance = 40 - 38 = 2.0 m.
        const relation = circlePolygonRelation(p(30, 40), 40, school);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(2.0, 9);
    });

    test("the same 40 m circle is 1 m clear when the radius is 37 m", () => {
        // Distance to the school is still 38 m.
        // Gap = 38 - 37 = 1 m, no intersection.
        const relation = circlePolygonRelation(p(30, 40), 37, school);
        expect(relation.intersects).toBe(false);
        expect(relation.clearance).toBeCloseTo(1.0, 9);
        expect(relation.oversail).toBe(0);
    });

    test("a 38 m circle just touches the school", () => {
        // Radius equals the 38 m distance, so the circle touches the edge.
        const relation = circlePolygonRelation(p(30, 40), 38, school);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(0, 9);
    });

    test("power-line clearance check: test input 46 m, actual 39 m, violation 7.0 m", () => {
        // The sample power line is the vertical line x = -9.
        // Take a segment of it from y = -20 to y = 72; the mast y = 40 lies
        // inside that span, so the distance is |30 - (-9)| = 39 m.
        const powerLineStart = p(-9, -20);
        const powerLineEnd = p(-9, 72);
        const actual = distancePointToSegment(p(30, 40), powerLineStart, powerLineEnd);
        expect(actual).toBeCloseTo(39, 9);

        // Violation = test input required - actual = 46 - 39 = 7.0 m.
        const check = checkClearance(actual, TEST_REQUIRED_CLEARANCE_M);
        expect(check.violation).toBeCloseTo(7.0, 9);
        expect(check.passes).toBe(false);
    });

    test("clearance exactly at the requirement passes", () => {
        const check = checkClearance(TEST_REQUIRED_CLEARANCE_M, TEST_REQUIRED_CLEARANCE_M);
        expect(check.violation).toBe(0);
        expect(check.passes).toBe(true);
    });

    test("clearance above the requirement passes", () => {
        const check = checkClearance(50, TEST_REQUIRED_CLEARANCE_M);
        expect(check.violation).toBe(0);
        expect(check.passes).toBe(true);
    });

    test("a shortfall within the 1 nm tolerance passes with zero violation", () => {
        // Required test input 46 m, actual 46 m - 0.5 nm. The shortfall is 0.5 nm,
        // below the 1 nm tolerance, so it is treated as meeting the requirement.
        const check = checkClearance(TEST_REQUIRED_CLEARANCE_M - 0.5e-9, TEST_REQUIRED_CLEARANCE_M);
        expect(check.violation).toBe(0);
        expect(check.passes).toBe(true);
    });

    test("a shortfall just beyond the tolerance fails and is reported", () => {
        // Required test input 46 m, actual 46 m - 2 nm. The 2 nm shortfall exceeds
        // the 1 nm tolerance and is reported as the violation.
        const check = checkClearance(TEST_REQUIRED_CLEARANCE_M - 2e-9, TEST_REQUIRED_CLEARANCE_M);
        expect(check.violation).toBeCloseTo(2e-9, 15);
        expect(check.passes).toBe(false);
    });
});

describe("circle versus polygon", () => {
    test("circle centred inside the square intersects it", () => {
        const relation = circlePolygonRelation(p(5, 5), 2, square);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(2, 9);
    });

    test("circle outside the square containing the whole square", () => {
        // Centre (15, 5) is 5 m from the square's east side x = 10.
        // A 20 m radius reaches 20 - 5 = 15 m into the square.
        const relation = circlePolygonRelation(p(15, 5), 20, square);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(15, 9);
    });

    test("separated circle reports the gap", () => {
        // Centre (30, 40), square as above: nearest point (10, 10).
        // Distance = sqrt(20^2 + 30^2) = sqrt(1300) = 36.0555 m.
        // Radius 5 leaves 31.0555 m clearance.
        const relation = circlePolygonRelation(p(30, 40), 5, square);
        expect(relation.intersects).toBe(false);
        expect(relation.clearance).toBeCloseTo(Math.sqrt(1300) - 5, 9);
        expect(relation.oversail).toBe(0);
    });

    test("zero-radius circle on an edge touches it", () => {
        const relation = circlePolygonRelation(p(5, 0), 0, square);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBe(0);
    });
});

describe("annulus versus polygon", () => {
    test("ring in the inner hole clears the polygon by the hole gap", () => {
        // Square vertices are at distance sqrt(2^2 + 2^2) = sqrt(8) = 2.8284 m.
        // Inner radius 5 > 2.8284, so the square sits inside the hole.
        // Clearance = 5 - sqrt(8) = 2.1716 m.
        const smallSquare: Polygon2 = [p(-2, -2), p(2, -2), p(2, 2), p(-2, 2)];
        const relation = annulusPolygonRelation(p(0, 0), 5, 10, smallSquare);
        expect(relation.intersects).toBe(false);
        expect(relation.clearance).toBeCloseTo(5 - Math.sqrt(8), 9);
        expect(relation.oversail).toBe(0);
    });

    test("ring crossing the polygon intersects it", () => {
        // The square spans distances 2 to sqrt(8) = 2.8284 m from the centre.
        // The band [1, 3] overlaps that range.
        const smallSquare: Polygon2 = [p(-2, -2), p(2, -2), p(2, 2), p(-2, 2)];
        const relation = annulusPolygonRelation(p(0, 0), 1, 3, smallSquare);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
    });

    test("ring wholly inside a large polygon intersects it", () => {
        // The centre is inside the 200 m square, so the region reaches every
        // distance up to the farthest vertex, sqrt(100^2 + 100^2) = 141.4214 m.
        // Inner radius 40 is less than that, so the ring lies inside.
        const largeSquare: Polygon2 = [p(-100, -100), p(100, -100), p(100, 100), p(-100, 100)];
        const relation = annulusPolygonRelation(p(0, 0), 40, 60, largeSquare);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(60, 9);
    });

    test("ring beyond a large polygon is separated from it", () => {
        // Farthest polygon vertex is sqrt(100^2 + 100^2) = 141.4214 m away.
        // Inner radius 300 is beyond it, so the ring is outside.
        // Clearance = 300 - 141.4214 = 158.5786 m.
        const largeSquare: Polygon2 = [p(-100, -100), p(100, -100), p(100, 100), p(-100, 100)];
        const relation = annulusPolygonRelation(p(0, 0), 300, 400, largeSquare);
        expect(relation.intersects).toBe(false);
        expect(relation.clearance).toBeCloseTo(300 - Math.sqrt(100 ** 2 + 100 ** 2), 9);
        expect(relation.oversail).toBe(0);
    });

    test("ring outside the outer radius reports the radial gap", () => {
        // Square from x = 25 to 35, y = 0 to 10.
        // Nearest point to the origin is (25, 0), distance 25 m.
        // Outer radius 20 leaves 25 - 20 = 5 m clearance.
        const offsetSquare: Polygon2 = [p(25, 0), p(35, 0), p(35, 10), p(25, 10)];
        const relation = annulusPolygonRelation(p(0, 0), 10, 20, offsetSquare);
        expect(relation.intersects).toBe(false);
        expect(relation.clearance).toBeCloseTo(5, 9);
    });

    test("zero inner radius behaves as a filled circle", () => {
        // Separated case: centre (30, 40), nearest square corner (10, 10).
        // Distance = sqrt(20^2 + 30^2) = sqrt(1300) = 36.0555 m.
        // Radius 5 leaves sqrt(1300) - 5 = 31.0555 m clearance.
        const separated = annulusPolygonRelation(p(30, 40), 0, 5, square);
        expect(separated.intersects).toBe(false);
        expect(separated.clearance).toBeCloseTo(Math.sqrt(1300) - 5, 9);
        expect(separated.oversail).toBe(0);

        // Intersecting case: centre (15, 5) is 5 m from the east side x = 10.
        // Radius 20 reaches 20 - 5 = 15 m into the square.
        const intersecting = annulusPolygonRelation(p(15, 5), 0, 20, square);
        expect(intersecting.intersects).toBe(true);
        expect(intersecting.clearance).toBe(0);
        expect(intersecting.oversail).toBeCloseTo(15, 9);
    });
});

describe("degenerate, repeated and winding-order polygons", () => {
    test("all-identical polygon vertices behave as a single point", () => {
        const pointPolygon: Polygon2 = [p(2, 3), p(2, 3), p(2, 3)];

        expect(pointInPolygon(p(2, 3), pointPolygon)).toBe("boundary");
        expect(pointInPolygon(p(5, 5), pointPolygon)).toBe("outside");

        // Distance from (5, 5) to (2, 3) is sqrt(3^2 + 2^2) = sqrt(13).
        const distance = distancePointToPolygon(p(5, 5), pointPolygon);
        expect(distance.location).toBe("outside");
        expect(distance.distance).toBeCloseTo(Math.sqrt(13), 9);

        // Radius 3 is 3 m, so it does not reach the point at sqrt(13) = 3.6055 m.
        // Radius 4 reaches it and oversails by 4 - sqrt(13) = 0.3944 m.
        const separated = circlePolygonRelation(p(5, 5), 3, pointPolygon);
        expect(separated.intersects).toBe(false);
        expect(separated.clearance).toBeCloseTo(Math.sqrt(13) - 3, 9);

        const intersecting = circlePolygonRelation(p(5, 5), 4, pointPolygon);
        expect(intersecting.intersects).toBe(true);
        expect(intersecting.oversail).toBeCloseTo(4 - Math.sqrt(13), 9);

        // The degenerate polygon is exactly at the annulus centre, which is in
        // the hole, so the ring is 2 m away from it.
        const hole = annulusPolygonRelation(p(2, 3), 2, 5, pointPolygon);
        expect(hole.intersects).toBe(false);
        expect(hole.clearance).toBeCloseTo(2, 9);
    });

    test("collinear polygon through the distance and circle/annulus APIs", () => {
        const collinear: Polygon2 = [p(0, 0), p(5, 0), p(10, 0)];

        const outside = distancePointToPolygon(p(5, 2), collinear);
        expect(outside.location).toBe("outside");
        expect(outside.distance).toBeCloseTo(2, 9);
        expect(distancePointToPolygonRegion(p(5, 2), collinear)).toBeCloseTo(2, 9);

        const onLine = distancePointToPolygon(p(5, 0), collinear);
        expect(onLine.location).toBe("boundary");
        expect(onLine.distance).toBe(0);

        // Centre (5, 2) is 2 m from the line segment.
        const separated = circlePolygonRelation(p(5, 2), 1, collinear);
        expect(separated.intersects).toBe(false);
        expect(separated.clearance).toBeCloseTo(1, 9);

        const touching = circlePolygonRelation(p(5, 2), 2, collinear);
        expect(touching.intersects).toBe(true);
        expect(touching.oversail).toBeCloseTo(0, 9);

        // Radius 3 reaches 1 m past the line.
        const crossing = circlePolygonRelation(p(5, 2), 3, collinear);
        expect(crossing.intersects).toBe(true);
        expect(crossing.oversail).toBeCloseTo(1, 9);

        // The segment passes through the annulus centre and spans distances
        // 0 to 5 m, so it crosses the band [1, 2].
        const crossingBand = annulusPolygonRelation(p(5, 0), 1, 2, collinear);
        expect(crossingBand.intersects).toBe(true);
        expect(crossingBand.clearance).toBe(0);

        // Every segment point is within 5 m of the centre. Inner radius 6 is
        // therefore outside the segment, leaving 6 - 5 = 1 m clearance.
        const outsideBand = annulusPolygonRelation(p(5, 0), 6, 8, collinear);
        expect(outsideBand.intersects).toBe(false);
        expect(outsideBand.clearance).toBeCloseTo(1, 9);
    });

    test("duplicate-heavy polygon behaves like its distinct vertices", () => {
        const duplicated: Polygon2 = [
            p(0, 0),
            p(0, 0),
            p(10, 0),
            p(10, 0),
            p(10, 10),
            p(10, 10),
            p(0, 10),
            p(0, 10),
            p(0, 0),
        ];

        expect(pointInPolygon(p(5, 5), duplicated)).toBe("inside");
        expect(pointInPolygon(p(5, 0), duplicated)).toBe("boundary");
        expect(pointInPolygon(p(15, 5), duplicated)).toBe("outside");
        expect(distancePointToPolygon(p(15, 5), duplicated).distance).toBeCloseTo(5, 9);

        const circle = circlePolygonRelation(p(15, 5), 20, duplicated);
        expect(circle.intersects).toBe(true);
        expect(circle.oversail).toBeCloseTo(15, 9);

        const annulus = annulusPolygonRelation(p(5, 5), 0, 2, duplicated);
        expect(annulus.intersects).toBe(true);
        expect(annulus.clearance).toBe(0);
        expect(annulus.oversail).toBeCloseTo(2, 9);
    });

    test("polygon entirely inside a non-zero-width annulus band", () => {
        // Square from x = 6 to 8, y = -1 to 1.
        // Its nearest point to the origin is (6, 0), distance 6 m; its farthest
        // vertex is (8, 1), distance sqrt(65) = 8.0623 m. Both lie in [5, 10],
        // so the whole polygon is inside the band.
        // Outer-circle oversail = 10 - 6 = 4 m.
        const bandSquare: Polygon2 = [p(6, -1), p(8, -1), p(8, 1), p(6, 1)];
        const relation = annulusPolygonRelation(p(0, 0), 5, 10, bandSquare);
        expect(relation.intersects).toBe(true);
        expect(relation.clearance).toBe(0);
        expect(relation.oversail).toBeCloseTo(4, 9);
    });

    test("zero-width annulus behaves as a circle of that radius", () => {
        // Square radial range is 4 to sqrt(37) = 6.0828 m, so it crosses the
        // zero-width ring at radius 5.
        const crossingPolygon: Polygon2 = [p(4, -1), p(6, -1), p(6, 1), p(4, 1)];
        const crossing = annulusPolygonRelation(p(0, 0), 5, 5, crossingPolygon);
        expect(crossing.intersects).toBe(true);
        expect(crossing.clearance).toBe(0);

        // Square radial range is 1 to sqrt(10) = 3.1623 m, all inside the hole.
        // Clearance to the ring is 5 - sqrt(10) = 1.8377 m.
        const holePolygon: Polygon2 = [p(1, -1), p(3, -1), p(3, 1), p(1, 1)];
        const insideHole = annulusPolygonRelation(p(0, 0), 5, 5, holePolygon);
        expect(insideHole.intersects).toBe(false);
        expect(insideHole.clearance).toBeCloseTo(5 - Math.sqrt(10), 9);
    });

    test("clockwise and counter-clockwise polygon order give the same geometry", () => {
        const counterClockwise: Polygon2 = [p(0, 0), p(10, 0), p(10, 10), p(0, 10)];
        const clockwise: Polygon2 = [p(0, 0), p(0, 10), p(10, 10), p(10, 0)];

        for (const polygon of [counterClockwise, clockwise]) {
            expect(pointInPolygon(p(5, 5), polygon)).toBe("inside");
            expect(pointInPolygon(p(15, 5), polygon)).toBe("outside");
            expect(pointInPolygon(p(5, 0), polygon)).toBe("boundary");
            expect(distancePointToPolygon(p(15, 5), polygon).distance).toBeCloseTo(5, 9);

            const circle = circlePolygonRelation(p(15, 5), 20, polygon);
            expect(circle.intersects).toBe(true);
            expect(circle.oversail).toBeCloseTo(15, 9);

            const annulus = annulusPolygonRelation(p(5, 5), 1, 2, polygon);
            expect(annulus.intersects).toBe(true);
            expect(annulus.clearance).toBe(0);
        }
    });

    test("outside point aligned horizontally with a polygon vertex", () => {
        // The ray y = 0 passes through the bottom vertices (0, 0) and (10, 0).
        expect(pointInPolygon(p(15, 0), square)).toBe("outside");
        expect(distancePointToPolygon(p(15, 0), square).distance).toBeCloseTo(5, 9);
        expect(pointInPolygon(p(-5, 0), square)).toBe("outside");
        // The ray y = 10 passes through the top vertices.
        expect(pointInPolygon(p(15, 10), square)).toBe("outside");
    });
});

describe("invalid input", () => {
    test("polygon with fewer than three points", () => {
        expect(() => pointInPolygon(p(0, 0), [p(0, 0), p(1, 1)])).toThrow(RangeError);
        expect(() => distancePointToPolygon(p(0, 0), [p(0, 0), p(1, 1)])).toThrow(RangeError);
        expect(() => circlePolygonRelation(p(0, 0), 1, [p(0, 0), p(1, 1)])).toThrow(RangeError);
    });

    test("non-finite point coordinate", () => {
        expect(() => pointInPolygon(p(Number.NaN, 0), square)).toThrow(RangeError);
        expect(() => distancePointToSegment(p(0, 0), p(Number.POSITIVE_INFINITY, 0), p(1, 0))).toThrow(
            RangeError,
        );
        expect(() => distancePointToPolygon(p(0, 0), [p(0, 0), p(1, 0), p(0, Number.NaN)])).toThrow(
            RangeError,
        );
    });

    test("negative or non-finite circle radius", () => {
        expect(() => circlePolygonRelation(p(5, 5), -1, square)).toThrow(RangeError);
        expect(() => circlePolygonRelation(p(5, 5), Number.NaN, square)).toThrow(RangeError);
    });

    test("invalid annulus radii", () => {
        expect(() => annulusPolygonRelation(p(0, 0), -1, 10, square)).toThrow(RangeError);
        expect(() => annulusPolygonRelation(p(0, 0), 10, -1, square)).toThrow(RangeError);
        expect(() => annulusPolygonRelation(p(0, 0), 10, 5, square)).toThrow(RangeError);
        expect(() => annulusPolygonRelation(p(0, 0), 5, Number.POSITIVE_INFINITY, square)).toThrow(
            RangeError,
        );
    });

    test("non-finite clearance values", () => {
        expect(() => checkClearance(Number.NaN, TEST_REQUIRED_CLEARANCE_M)).toThrow(RangeError);
        expect(() => checkClearance(39, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    });

    test("negative clearance values are rejected", () => {
        expect(() => checkClearance(-1, TEST_REQUIRED_CLEARANCE_M)).toThrow(RangeError);
        expect(() => checkClearance(39, -1)).toThrow(RangeError);
    });
});
