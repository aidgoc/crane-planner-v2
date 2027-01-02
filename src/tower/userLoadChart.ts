/**
 * Validation and CSV parsing for user-supplied crane load charts.
 *
 * A user-supplied chart is a single-jib radius/capacity table entered or
 * imported by the user. It is not sourced from a manufacturer document and
 * carries `USER_INPUT` provenance.
 *
 * No external CSV dependency is used; the parser handles the restricted
 * two-column `radiusM,capacityT` format only.
 */
import type { UserSuppliedCrane, UserLoadChartRow } from "./types";

export interface ChartValidationError {
    readonly path: string;
    readonly message: string;
}

export type ChartValidationResult =
    | { readonly ok: true; readonly chart: UserSuppliedCrane }
    | { readonly ok: false; readonly errors: readonly ChartValidationError[] };

/**
 * Parsed CSV load-chart points before structural validation.
 */
export interface CsvLoadChartResult {
    readonly ok: true;
    readonly points: readonly { readonly radiusM: number; readonly capacityT: number }[];
}

export interface CsvLoadChartError {
    readonly ok: false;
    readonly error: string;
}

export type CsvLoadChartParseResult = CsvLoadChartResult | CsvLoadChartError;

/**
 * Validates a user-supplied crane and its single load-chart row.
 *
 * Rules:
 *  - id, name, modelId must be non-empty strings
 *  - jibM must be a finite number greater than zero
 *  - minRadiusM must be a finite number greater than zero
 *  - at least one data point is required
 *  - each radius must be finite
 *  - radii must be strictly increasing
 *  - each capacity must be finite and greater than zero
 *  - capacity must not increase as radius increases
 */
export function validateUserSuppliedCrane(
    input: {
        readonly id: string;
        readonly name: string;
        readonly modelId: string;
        readonly jibM: number | null;
        readonly minRadiusM: number | null;
        readonly points: readonly { readonly radiusM: number | null; readonly capacityT: number | null }[];
    },
): ChartValidationResult {
    const errors: ChartValidationError[] = [];

    if (!input.id || input.id.trim().length === 0) {
        errors.push({ path: "id", message: "must be a non-empty string." });
    }

    if (!input.name || input.name.trim().length === 0) {
        errors.push({ path: "name", message: "must be a non-empty string." });
    }

    if (!input.modelId || input.modelId.trim().length === 0) {
        errors.push({ path: "modelId", message: "must be a non-empty string." });
    }

    if (
        input.jibM === null ||
        !Number.isFinite(input.jibM) ||
        input.jibM <= 0
    ) {
        errors.push({
            path: "jibM",
            message: "must be a finite number greater than zero.",
        });
    }

    if (
        input.minRadiusM === null ||
        !Number.isFinite(input.minRadiusM) ||
        input.minRadiusM <= 0
    ) {
        errors.push({
            path: "minRadiusM",
            message: "must be a finite number greater than zero.",
        });
    }

    if (input.points.length === 0) {
        errors.push({
            path: "points",
            message: "must contain at least one data point.",
        });
        return { ok: false, errors };
    }

    let previousRadius: number | null = null;
    let previousCapacity: number | null = null;

    for (let i = 0; i < input.points.length; i += 1) {
        const point = input.points[i];
        if (point === undefined) {
            continue;
        }
        const base = `points[${i}]`;

        if (point.radiusM === null || !Number.isFinite(point.radiusM)) {
            errors.push({
                path: `${base}.radiusM`,
                message: "must be a finite number.",
            });
            continue;
        }

        if (point.radiusM <= 0) {
            errors.push({
                path: `${base}.radiusM`,
                message: "must be a finite number greater than zero.",
            });
            continue;
        }

        if (input.minRadiusM !== null && point.radiusM < input.minRadiusM) {
            errors.push({
                path: `${base}.radiusM`,
                message: `must be at least the minimum radius of ${input.minRadiusM} m.`,
            });
            continue;
        }

        if (previousRadius !== null && point.radiusM <= previousRadius) {
            errors.push({
                path: `${base}.radiusM`,
                message: "must be strictly greater than the previous radius.",
            });
        }
        previousRadius = point.radiusM;

        if (point.capacityT === null || !Number.isFinite(point.capacityT)) {
            errors.push({
                path: `${base}.capacityT`,
                message: "must be a finite number.",
            });
            continue;
        }

        if (point.capacityT <= 0) {
            errors.push({
                path: `${base}.capacityT`,
                message: "must be greater than zero.",
            });
        }

        if (previousCapacity !== null && point.capacityT > previousCapacity) {
            errors.push({
                path: `${base}.capacityT`,
                message: "must not increase as the radius increases.",
            });
        }
        previousCapacity = point.capacityT;
    }

    if (errors.length > 0) {
        return { ok: false, errors };
    }

    const row: UserLoadChartRow = {
        jibM: input.jibM!,
        minRadiusM: input.minRadiusM!,
        points: input.points.map((point) => ({
            radiusM: point.radiusM!,
            capacityT: point.capacityT!,
        })),
    };

    const chart: UserSuppliedCrane = {
        id: input.id.trim(),
        name: input.name.trim(),
        modelId: input.modelId.trim(),
        craneType: "trolley-jib",
        loadChart: [row],
    };

    return { ok: true, chart };
}

/**
 * Parses a CSV load-chart file with the exact header `radiusM,capacityT`.
 *
 * Rejects missing/incorrect headers, additional columns, malformed rows,
 * empty values, non-numeric values, and non-finite values.
 */
export function parseCsvLoadChart(text: string): CsvLoadChartParseResult {
    const lines = text.split(/\r?\n/).map((line) => line.trim());

    const nonEmptyLines = lines.filter((line) => line.length > 0);

    if (nonEmptyLines.length === 0) {
        return { ok: false, error: "CSV file is empty." };
    }

    const header = nonEmptyLines[0]!.split(",").map((column) => column.trim());

    if (
        header.length !== 2 ||
        header[0] !== "radiusM" ||
        header[1] !== "capacityT"
    ) {
        return {
            ok: false,
            error:
                'Invalid CSV header. Expected exactly "radiusM,capacityT".',
        };
    }

    const points: { radiusM: number; capacityT: number }[] = [];

    for (let i = 1; i < nonEmptyLines.length; i += 1) {
        const lineNumber = i + 1;
        const columns = nonEmptyLines[i]!.split(",");

        if (columns.length !== 2) {
            return {
                ok: false,
                error: `Row ${lineNumber}: expected 2 columns, found ${columns.length}.`,
            };
        }

        const radiusStr = columns[0]!.trim();
        const capacityStr = columns[1]!.trim();

        if (radiusStr.length === 0 || capacityStr.length === 0) {
            return {
                ok: false,
                error: `Row ${lineNumber}: empty value found.`,
            };
        }

        const radiusM = Number(radiusStr);
        const capacityT = Number(capacityStr);

        if (!Number.isFinite(radiusM)) {
            return {
                ok: false,
                error: `Row ${lineNumber}: radius "${radiusStr}" is not a finite number.`,
            };
        }

        if (!Number.isFinite(capacityT)) {
            return {
                ok: false,
                error: `Row ${lineNumber}: capacity "${capacityStr}" is not a finite number.`,
            };
        }

        points.push({ radiusM, capacityT });
    }

    if (points.length === 0) {
        return { ok: false, error: "CSV contains no data rows." };
    }

    return { ok: true, points };
}
