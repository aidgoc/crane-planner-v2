export type ReportProduct = "mobile-planner" | "tower-planner";

export type ReportStatus =
    | "PASS"
    | "FAIL"
    | "REVIEW"
    | "WARN"
    | "INFO"
    | "OUT_OF_RANGE"
    | "INVALID"
    | "UNSUPPORTED"
    | "NOT_CHECKED"
    | "INCOMPLETE";

export type ReportSourceStatus = "SOURCED" | "INDICATIVE" | "LEGACY" | "NOT_STATED" | "UNKNOWN" | "USER_INPUT";

export interface ReportMetadata {
    readonly product: ReportProduct;
    readonly title: string;
    readonly projectName: string;
    readonly siteLocation?: string;
    readonly author: string;
    /** Calendar date formatted strictly as YYYY-MM-DD. */
    readonly date: string;
}

export interface ReportMetricRow {
    readonly label: string;
    readonly value: number | string | null | undefined;
    readonly unit?: string;
    readonly status: ReportStatus;
    readonly source: string;
    readonly sourceStatus: ReportSourceStatus;
    readonly note?: string;
}

export interface ReportSection {
    readonly heading: string;
    readonly summary?: string;
    readonly rows: readonly ReportMetricRow[];
}

export interface ReportPlanView {
    readonly caption?: string;
    readonly imageDataUrl?: string;
    readonly svgContent?: string;
}

/**
 * PROVISIONAL shared S7 report payload contract until final T10 & B5 sign-off.
 */
export interface ReportData {
    readonly metadata: ReportMetadata;
    /** "compact" sets smaller type and puts the plan beside the first section, to fit one A4 page. */
    readonly layout?: "compact";
    readonly verdict: ReportStatus;
    readonly verdictSummary: string;
    readonly planView?: ReportPlanView;
    readonly sections: readonly ReportSection[];
    readonly assumptions: readonly string[];
    readonly sources: readonly string[];
}
