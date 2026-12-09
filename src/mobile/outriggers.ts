/**
 * M3: Mobile crane outrigger footprint geometry and rigid-plate pad reactions.
 *
 * Units:
 * - Distances, spreads (L, B), and eccentricities (ex, ey): metres (m).
 * - Total weight (W) and pad reactions (R_i): tonnes (t).
 *
 * Coordinate convention (B2 / architecture.md):
 * - World plan coordinates: X = East, Y = North, Z = Up.
 * - Local outrigger frame (before optional heading rotation):
 *   +x = Front (+L/2), -x = Rear (-L/2),
 *   +y = Left  (+B/2), -y = Right (-B/2).
 *
 * Sources (data/mobile/SOURCES.md):
 * - Total weight W, length spread L, width spread B, eccentricity (ex, ey) are
 *   user inputs / parameters (no invented crane dimensions).
 * - Rigid-plate equilibrium model:
 *     R_i = W / 4 + s_x * (W * ex) / (2 * L) + s_y * (W * ey) / (2 * B)
 *   where s_x, s_y in {+1, -1} are the pad quadrant signs.
 * - Analytical footprint: cx ± L/2, cy ± B/2 (rotated by heading if supplied).
 *
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

/** 2D point or vector in plan coordinates (metres). */
export interface Point2D {
    readonly x: number;
    readonly y: number;
}

/** Identifiers for the four outrigger pads. */
export type OutriggerPadId = "FL" | "FR" | "RL" | "RR";

/**
 * Indicative 3D visual proportions for outrigger pads and beams.
 * Marked INDICATIVE per data/mobile/SOURCES.md (not manufacturer structural specs).
 */
export interface IndicativeOutriggerVisualSpec {
    readonly status: "INDICATIVE";
    readonly padPlateThicknessM: number;
    readonly beamWidthM: number;
    readonly beamHeightM: number;
}

export const INDICATIVE_OUTRIGGER_VISUAL_DIMENSIONS: IndicativeOutriggerVisualSpec = {
    status: "INDICATIVE",
    padPlateThicknessM: 0.1,
    beamWidthM: 0.3,
    beamHeightM: 0.4,
};

/** Inputs required to compute the 4-pad outrigger footprint. */
export interface OutriggerFootprintInput {
    /** Crane outrigger centre in plan coordinates (m). */
    readonly center: Point2D;
    /** Longitudinal outrigger spread L between front and rear pads (m, > 0). */
    readonly lengthSpread: number;
    /** Transverse outrigger spread B between left and right pads (m, > 0). */
    readonly widthSpread: number;
    /**
     * Optional heading angle in radians (counter-clockwise from +X East).
     * Defaults to 0 (aligned with X/Y axes: cx ± L/2, cy ± B/2).
     */
    readonly headingRad?: number;
}

/** Single outrigger pad position and sign convention. */
export interface OutriggerPadPosition {
    readonly id: OutriggerPadId;
    /** Plan position in world coordinates (m). */
    readonly position: Point2D;
    /** Position in local outrigger frame centred at origin (m). */
    readonly localOffset: Point2D;
    /** Quadrant sign along local X (+1 Front, -1 Rear). */
    readonly signX: 1 | -1;
    /** Quadrant sign along local Y (+1 Left, -1 Right). */
    readonly signY: 1 | -1;
}

/** Computed outrigger footprint geometry. */
export interface OutriggerFootprint {
    readonly center: Point2D;
    readonly lengthSpread: number;
    readonly widthSpread: number;
    readonly headingRad: number;
    /** Pad records keyed by FL, FR, RL, RR. */
    readonly pads: Readonly<Record<OutriggerPadId, OutriggerPadPosition>>;
    /** Counter-clockwise bounding polygon through the four pad centres [FL, RL, RR, FR]. */
    readonly polygon: readonly [Point2D, Point2D, Point2D, Point2D];
    /** Axis-aligned bounding box of the four pad centres in world coordinates (m). */
    readonly bounds: {
        readonly minX: number;
        readonly maxX: number;
        readonly minY: number;
        readonly maxY: number;
    };
}

/** Inputs required for rigid-plate outrigger pad reaction statics. */
export interface PadReactionInput {
    /** Total vertical load W (crane + counterweight + suspended load) in tonnes (t, >= 0). */
    readonly totalWeight: number;
    /** Longitudinal outrigger spread L (m, > 0). */
    readonly lengthSpread: number;
    /** Transverse outrigger spread B (m, > 0). */
    readonly widthSpread: number;
    /** Longitudinal load eccentricity ex from outrigger centre (+x toward Front, m). */
    readonly eccentricityX: number;
    /** Transverse load eccentricity ey from outrigger centre (+y toward Left, m). */
    readonly eccentricityY: number;
}

/** Per-pad reaction results and static equilibrium summary. */
export interface PadReactionResult {
    /** Individual vertical pad reactions in tonnes (t). Negative indicates uplift. */
    readonly reactions: Readonly<Record<OutriggerPadId, number>>;
    /** Sum of all four pad reactions (equals totalWeight, t). */
    readonly totalReaction: number;
    /** Maximum single-pad reaction (t). */
    readonly maxReaction: number;
    /** Minimum single-pad reaction (t). */
    readonly minReaction: number;
    /** True when any pad reaction is negative (loss of contact / uplift). */
    readonly hasUplift: boolean;
    /** Applied overturning moment about local X axis: W * ey (t·m). */
    readonly momentX: number;
    /** Applied overturning moment about local Y axis: W * ex (t·m). */
    readonly momentY: number;
}

const PAD_SIGNS: ReadonlyArray<{
    readonly id: OutriggerPadId;
    readonly signX: 1 | -1;
    readonly signY: 1 | -1;
}> = [
    { id: "FL", signX: 1, signY: 1 },
    { id: "FR", signX: 1, signY: -1 },
    { id: "RL", signX: -1, signY: 1 },
    { id: "RR", signX: -1, signY: -1 },
];

function assertFiniteNumber(name: string, value: number): void {
    if (!Number.isFinite(value)) {
        throw new RangeError(`${name} must be a finite number.`);
    }
}

function assertPositiveNumber(name: string, value: number): void {
    assertFiniteNumber(name, value);
    if (value <= 0) {
        throw new RangeError(`${name} must be greater than 0.`);
    }
}

function assertNonNegativeNumber(name: string, value: number): void {
    assertFiniteNumber(name, value);
    if (value < 0) {
        throw new RangeError(`${name} must be 0 or greater.`);
    }
}

/**
 * Computes the four outrigger pad coordinates (FL, FR, RL, RR), their
 * counter-clockwise bounding polygon, and world axis-aligned bounds.
 *
 * @throws RangeError if centre coordinates or heading are non-finite, or if spreads are <= 0.
 */
export function getOutriggerFootprint(input: OutriggerFootprintInput): OutriggerFootprint {
    assertFiniteNumber("center.x", input.center.x);
    assertFiniteNumber("center.y", input.center.y);
    assertPositiveNumber("lengthSpread", input.lengthSpread);
    assertPositiveNumber("widthSpread", input.widthSpread);

    const headingRad = input.headingRad ?? 0;
    assertFiniteNumber("headingRad", headingRad);

    const halfL = input.lengthSpread / 2;
    const halfB = input.widthSpread / 2;
    const cosH = Math.cos(headingRad);
    const sinH = Math.sin(headingRad);

    const buildPad = (
        id: OutriggerPadId,
        signX: 1 | -1,
        signY: 1 | -1,
    ): OutriggerPadPosition => {
        const lx = signX * halfL;
        const ly = signY * halfB;
        const wx = input.center.x + lx * cosH - ly * sinH;
        const wy = input.center.y + lx * sinH + ly * cosH;
        return {
            id,
            position: { x: wx, y: wy },
            localOffset: { x: lx, y: ly },
            signX,
            signY,
        };
    };

    const fl = buildPad("FL", 1, 1);
    const fr = buildPad("FR", 1, -1);
    const rl = buildPad("RL", -1, 1);
    const rr = buildPad("RR", -1, -1);

    const xs = [fl.position.x, fr.position.x, rl.position.x, rr.position.x];
    const ys = [fl.position.y, fr.position.y, rl.position.y, rr.position.y];

    return {
        center: { x: input.center.x, y: input.center.y },
        lengthSpread: input.lengthSpread,
        widthSpread: input.widthSpread,
        headingRad,
        pads: { FL: fl, FR: fr, RL: rl, RR: rr },
        // Counter-clockwise perimeter order in local (+x right, +y up): FL -> RL -> RR -> FR
        polygon: [fl.position, rl.position, rr.position, fr.position],
        bounds: {
            minX: Math.min(...xs),
            maxX: Math.max(...xs),
            minY: Math.min(...ys),
            maxY: Math.max(...ys),
        },
    };
}

/**
 * Calculates vertical pad reactions for a 4-pad outrigger setup using rigid-plate statics:
 *   R_i = W/4 + s_x * (W * e_x) / (2 * L) + s_y * (W * e_y) / (2 * B)
 *
 * Satisfies:
 *   sum(R_i) = W
 *   sum(x_i * R_i) = W * e_x
 *   sum(y_i * R_i) = W * e_y
 *
 * @throws RangeError if inputs are non-finite, totalWeight < 0, or spreads <= 0.
 */
export function calculatePadReactions(input: PadReactionInput): PadReactionResult {
    assertNonNegativeNumber("totalWeight", input.totalWeight);
    assertPositiveNumber("lengthSpread", input.lengthSpread);
    assertPositiveNumber("widthSpread", input.widthSpread);
    assertFiniteNumber("eccentricityX", input.eccentricityX);
    assertFiniteNumber("eccentricityY", input.eccentricityY);

    const { totalWeight: w, lengthSpread: l, widthSpread: b, eccentricityX: ex, eccentricityY: ey } =
        input;

    const base = w / 4;
    const dxTerm = (w * ex) / (2 * l);
    const dyTerm = (w * ey) / (2 * b);

    const reactionsMap: Record<OutriggerPadId, number> = {
        FL: 0,
        FR: 0,
        RL: 0,
        RR: 0,
    };

    let minReaction = Number.POSITIVE_INFINITY;
    let maxReaction = Number.NEGATIVE_INFINITY;
    let totalReaction = 0;

    for (const pad of PAD_SIGNS) {
        const r = base + pad.signX * dxTerm + pad.signY * dyTerm;
        reactionsMap[pad.id] = r;
        totalReaction += r;
        if (r < minReaction) minReaction = r;
        if (r > maxReaction) maxReaction = r;
    }

    return {
        reactions: reactionsMap,
        totalReaction,
        maxReaction,
        minReaction,
        hasUplift: minReaction < 0,
        momentX: w * ey,
        momentY: w * ex,
    };
}
