/**
 * Internal immutability and equality helpers for B3 document snapshots.
 *
 * Kept local to `src/document/` to avoid modifying B2 (`src/scene/sceneStore.ts`)
 * while other PRs integrate against it.
 *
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

/**
 * Clones a value, rejects non-plain built-in objects (`Date`, `Map`, `Set`, etc.),
 * normalizes `-0` to `+0` (matching JSON round-trip semantics), preserves own
 * enumerable keys including `"__proto__"` via `Object.defineProperty`, and strips
 * `undefined` object properties.
 */
function normalizeClone<T>(value: T): T {
    if (typeof value === "number") {
        return (Object.is(value, -0) ? 0 : value) as T;
    }
    if (value === null || typeof value !== "object") {
        return value;
    }
    if (Array.isArray(value)) {
        return value.map((item) => normalizeClone(item)) as unknown as T;
    }
    const proto = Object.getPrototypeOf(value) as object | null;
    if (proto !== Object.prototype && proto !== null) {
        throw new RangeError(
            "Snapshots only support plain objects, arrays, and primitives (Date, Map, Set, etc. are not supported).",
        );
    }
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        const prop = descriptor?.value;
        if (prop !== undefined) {
            Object.defineProperty(out, key, {
                value: normalizeClone(prop),
                enumerable: true,
                writable: true,
                configurable: true,
            });
        }
    }
    return out as T;
}

export function cloneAndFreeze<T>(value: T): T {
    // Use structuredClone first so non-cloneable inputs (functions, symbols, etc.) fail deterministically.
    const cloned = structuredClone(value);
    return deepFreeze(normalizeClone(cloned));
}

export function deepEqual(a: unknown, b: unknown): boolean {
    if (Object.is(a, b)) {
        return true;
    }
    if (typeof a === "number" && typeof b === "number") {
        return a === b;
    }
    if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
        return false;
    }
    if (Array.isArray(a) || Array.isArray(b)) {
        if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
            return false;
        }
        return a.every((item, index) => deepEqual(item, b[index]));
    }
    const keysA = Object.keys(a as Record<string, unknown>);
    const keysB = Object.keys(b as Record<string, unknown>);
    if (keysA.length !== keysB.length) {
        return false;
    }
    return keysA.every((key) => {
        if (!Object.hasOwn(b as object, key)) {
            return false;
        }
        const valA = Object.getOwnPropertyDescriptor(a, key)?.value;
        const valB = Object.getOwnPropertyDescriptor(b, key)?.value;
        return deepEqual(valA, valB);
    });
}
