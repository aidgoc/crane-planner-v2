/**
 * Internal immutability helpers for B3 document snapshots.
 * No code is copied from earlier cycles, Chili3D, or any external CAD base.
 */

export function deepFreeze<T>(value: T): T {
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (!Object.isFrozen(value)) {
        Object.freeze(value);
    }
    for (const prop of Object.values(value as Record<string, unknown>)) {
        deepFreeze(prop);
    }
    return value;
}

export function cloneAndFreeze<T>(value: T): T {
    if (value === null || typeof value !== "object") {
        return value;
    }
    return deepFreeze(structuredClone(value));
}
