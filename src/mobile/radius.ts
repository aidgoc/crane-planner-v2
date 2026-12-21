/** Plan point in metres, with X = East and Y = North. */
export interface PlanPoint {
    readonly x: number;
    readonly y: number;
}

function assertFinitePlanPoint(name: string, point: PlanPoint): void {
    if (
        typeof point !== "object" ||
        point === null ||
        !Number.isFinite(point.x) ||
        !Number.isFinite(point.y)
    ) {
        throw new RangeError(`${name} must have finite coordinates.`);
    }
}

/**
 * Calculates generic horizontal distance between two caller-supplied plan points.
 * It does not define or identify the crane pivot or hook datum, apply the legacy
 * 0.8 m pivot offset, or make crane-specific positioning assumptions.
 *
 * @returns The unrounded distance in metres.
 * @throws RangeError if either point is missing or has non-finite coordinates.
 */
export function calculateHorizontalDistance(from: PlanPoint, to: PlanPoint): number {
    assertFinitePlanPoint("from", from);
    assertFinitePlanPoint("to", to);

    return Math.hypot(to.x - from.x, to.y - from.y);
}
