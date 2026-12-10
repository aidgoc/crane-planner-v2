import { appToThree, threeToApp, type Vec3 } from "../utils/coordinates";

export type { Vec3 };

export const PLANNING_DISCLAIMER = "Planning aid, not a certified lift plan." as const;

export const WORLD_LENGTH_UNIT = "m" as const;

export type DxfLengthUnit = "unitless" | "in" | "ft" | "mm" | "cm" | "m";

export interface Point2DM {
    readonly x: number;
    readonly y: number;
}

export interface DxfUnitInfo {
    readonly code: number;
    readonly name: DxfLengthUnit;
    readonly toMetres: number;
}

export const DXF_UNIT_CODES: Readonly<Record<Exclude<DxfLengthUnit, "unitless">, number>> = {
    in: 1,
    ft: 2,
    mm: 4,
    cm: 5,
    m: 6,
};

/**
 * Supported DXF $INSUNITS codes.
 * When a DXF explicitly declares code 0 (unitless), coordinates are assumed to be in metres (scale 1.0)
 * and recorded as a warning; missing $INSUNITS headers are rejected unless a unitOverride is provided.
 */
const DXF_UNITS_TABLE: Readonly<Record<number, DxfUnitInfo>> = {
    0: { code: 0, name: "unitless", toMetres: 1.0 },
    1: { code: 1, name: "in", toMetres: 0.0254 },
    2: { code: 2, name: "ft", toMetres: 0.3048 },
    4: { code: 4, name: "mm", toMetres: 0.001 },
    5: { code: 5, name: "cm", toMetres: 0.01 },
    6: { code: 6, name: "m", toMetres: 1.0 },
};

export function resolveDxfUnits(insunitsCode: number | undefined): DxfUnitInfo {
    if (insunitsCode === undefined) {
        throw new RangeError(
            "Missing DXF $INSUNITS header. Supply an explicit unitOverride (e.g. 'm' or 'mm') instead of assuming metres.",
        );
    }
    const info = DXF_UNITS_TABLE[insunitsCode];
    if (!info) {
        throw new RangeError(`Unsupported DXF $INSUNITS code: ${insunitsCode}.`);
    }
    return info;
}

export function resolveUnitOverride(unit: Exclude<DxfLengthUnit, "unitless"> | number): DxfUnitInfo {
    if (typeof unit === "number") {
        return resolveDxfUnits(unit);
    }
    const code = DXF_UNIT_CODES[unit];
    if (code === undefined) {
        throw new RangeError(`Unsupported unitOverride: "${String(unit)}".`);
    }
    return resolveDxfUnits(code);
}

export function toMetres(value: number, insunitsCode: number | undefined): number {
    if (!Number.isFinite(value)) {
        throw new RangeError(`Coordinate value must be finite, got ${value}.`);
    }
    return value * resolveDxfUnits(insunitsCode).toMetres;
}

export function degToRad(deg: number): number {
    if (!Number.isFinite(deg)) {
        throw new RangeError(`Angle in degrees must be finite, got ${deg}.`);
    }
    return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
    if (!Number.isFinite(rad)) {
        throw new RangeError(`Angle in radians must be finite, got ${rad}.`);
    }
    return (rad * 180) / Math.PI;
}

export function distance2DM(a: Point2DM, b: Point2DM): number {
    return Math.hypot(b.x - a.x, b.y - a.y);
}

export function distance3DM(a: Vec3, b: Vec3): number {
    return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

export function formatMetres(valueM: number, decimals = 3): string {
    if (!Number.isFinite(valueM)) {
        throw new RangeError(`Length must be finite, got ${valueM}.`);
    }
    const clean = Math.abs(valueM) < 10 ** -(decimals + 1) ? 0 : valueM;
    return `${clean.toFixed(decimals)} m`;
}

/**
 * Converts a site-frame Z-Up point (metres) to Three.js Y-Up coordinates using B1's
 * `appToThree` transform, applying optional internal renderer scale.
 */
export function siteToRendererPoint(pt: Vec3, rendererScale = 1): Vec3 {
    if (!Number.isFinite(rendererScale) || rendererScale <= 0) {
        throw new RangeError(`rendererScale must be a positive finite number, got ${rendererScale}.`);
    }
    const three = appToThree(pt);
    return {
        x: three.x * rendererScale,
        y: three.y * rendererScale,
        z: three.z * rendererScale,
    };
}

/**
 * Inverse of `siteToRendererPoint`: recovers canonical site metres from renderer coordinates.
 */
export function rendererToSitePoint(vec: Vec3, rendererScale = 1): Vec3 {
    if (!Number.isFinite(rendererScale) || rendererScale <= 0) {
        throw new RangeError(`rendererScale must be a positive finite number, got ${rendererScale}.`);
    }
    return threeToApp({
        x: vec.x / rendererScale,
        y: vec.y / rendererScale,
        z: vec.z / rendererScale,
    });
}
