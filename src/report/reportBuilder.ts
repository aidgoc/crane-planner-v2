import { PLANNING_DISCLAIMER } from "../scene/units";
import type {
    ReportData,
    ReportMetricRow,
    ReportProduct,
    ReportSourceStatus,
    ReportStatus,
} from "./types";

const PRODUCT_LABELS: Readonly<Record<ReportProduct, string>> = {
    "mobile-planner": "DGOC Mobile Crane Planner",
    "tower-planner": "DGOC Tower Crane Planner",
};

/** Reuses the existing DGOC brand-mark emblem from `src/app/app-shell.ts` (static, offline-safe). */
const DGOC_BRAND_LOGO_SVG = `<svg class="report-logo" viewBox="0 0 32 32" width="32" height="32" role="img" aria-label="DGOC logo"><rect x="0.75" y="0.75" width="30.5" height="30.5" rx="6" fill="#172436" stroke="#d89c38" stroke-width="1.5"/><path d="M5 27h22M10 27V8m0 0h17M10 8l5-4m-5 4 5 4m12-4v5m-2 0h4m-2 0v7m-2 0h4m-2 0v4" fill="none" stroke="#f3f6fa" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><circle cx="25" cy="21" r="2" fill="#d89c38"/></svg>`;

const VALID_STATUSES = new Set<ReportStatus>([
    "PASS",
    "FAIL",
    "REVIEW",
    "WARN",
    "INFO",
    "OUT_OF_RANGE",
    "INVALID",
    "UNSUPPORTED",
    "NOT_CHECKED",
    "INCOMPLETE",
]);

export const STATUS_SEVERITY: Readonly<Record<ReportStatus, number>> = {
    PASS: 0,
    INFO: 0,
    NOT_CHECKED: 1,
    INCOMPLETE: 1,
    REVIEW: 2,
    WARN: 2,
    OUT_OF_RANGE: 3,
    UNSUPPORTED: 3,
    FAIL: 4,
    INVALID: 4,
};

const VALID_SOURCE_STATUSES = new Set<ReportSourceStatus>([
    "SOURCED",
    "INDICATIVE",
    "LEGACY",
    "NOT_STATED",
    "UNKNOWN",
]);

function assertNonBlank(value: string | undefined, field: string): string {
    if (typeof value !== "string" || value.trim().length === 0) {
        throw new RangeError(`Report metadata "${field}" must not be blank.`);
    }
    return value.trim();
}

function assertIsoCalendarDate(dateStr: string): string {
    const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match?.[1] || !match[2] || !match[3]) {
        throw new RangeError(`Report date must use YYYY-MM-DD format, got "${dateStr}".`);
    }
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const day = Number.parseInt(match[3], 10);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== day
    ) {
        throw new RangeError(`Report date "${dateStr}" is not a valid calendar date.`);
    }
    return dateStr.trim();
}

function escapeHtml(raw: string): string {
    return raw
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");
}

function formatMetricValue(row: ReportMetricRow): string {
    const val = row.value;
    const isMissing =
        val === null ||
        val === undefined ||
        (typeof val === "number" && !Number.isFinite(val)) ||
        (typeof val === "string" && val.trim().length === 0);

    if (row.status === "PASS" && isMissing) {
        throw new RangeError(`Metric "${row.label}" marked PASS must provide a usable value.`);
    }
    if (isMissing) {
        return "—";
    }
    const text = typeof val === "number" ? String(val) : escapeHtml(val.trim());
    return row.unit ? `${text} ${escapeHtml(row.unit)}` : text;
}

function renderPlanGraphic(data: ReportData): string {
    const plan = data.planView;
    if (!plan) return "";

    let imgSrc: string | undefined;
    if (plan.imageDataUrl !== undefined) {
        if (!/^data:image\/[a-z0-9.+-]+;/i.test(plan.imageDataUrl)) {
            throw new RangeError("planView.imageDataUrl must be a valid data:image/... URL.");
        }
        imgSrc = plan.imageDataUrl;
    } else if (plan.svgContent !== undefined) {
        const trimmed = plan.svgContent.trim();
        if (!/^<svg[\s>]/i.test(trimmed)) {
            throw new RangeError("planView.svgContent must begin with an <svg> root element.");
        }
        imgSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(trimmed)}`;
    }

    if (!imgSrc) return "";
    const caption = plan.caption ? `<figcaption>${escapeHtml(plan.caption)}</figcaption>` : "";
    return `<figure class="plan-figure"><img src="${escapeHtml(imgSrc)}" alt="Crane plan graphic" />${caption}</figure>`;
}

function validateReportData(data: ReportData): void {
    const { metadata } = data;
    if (!Object.hasOwn(PRODUCT_LABELS, metadata.product)) {
        throw new RangeError(`Unsupported report product: "${String(metadata.product)}".`);
    }
    assertNonBlank(metadata.title, "title");
    assertNonBlank(metadata.projectName, "projectName");
    assertNonBlank(metadata.author, "author");
    assertIsoCalendarDate(metadata.date);

    if (!VALID_STATUSES.has(data.verdict)) {
        throw new RangeError(`Invalid report verdict: "${String(data.verdict)}".`);
    }

    let totalRows = 0;
    let worstRowStatus: ReportStatus | null = null;
    let worstSeverity = -1;

    for (const section of data.sections) {
        for (const row of section.rows) {
            totalRows += 1;
            if (!VALID_STATUSES.has(row.status)) {
                throw new RangeError(`Invalid row status on "${row.label}": "${String(row.status)}".`);
            }
            if (!VALID_SOURCE_STATUSES.has(row.sourceStatus)) {
                throw new RangeError(
                    `Invalid source status on "${row.label}": "${String(row.sourceStatus)}".`,
                );
            }
            const severity = STATUS_SEVERITY[row.status];
            if (severity > worstSeverity) {
                worstSeverity = severity;
                worstRowStatus = row.status;
            }
        }
    }

    if (totalRows === 0) {
        throw new RangeError("Report must contain at least one metric row.");
    }
    if (worstRowStatus !== null && STATUS_SEVERITY[data.verdict] < worstSeverity) {
        throw new RangeError(
            `Report verdict "${data.verdict}" cannot be more optimistic than worst metric row ("${worstRowStatus}").`,
        );
    }
}

const statusLabel = (status: ReportStatus): string => status.replaceAll("_", " ");

function statusClass(status: ReportStatus): string {
    if (status === "PASS") return "status-pass";
    if (status === "FAIL" || status === "INVALID") return "status-fail";
    if (status === "REVIEW" || status === "WARN" || status === "OUT_OF_RANGE") return "status-warn";
    return "status-muted";
}

/**
 * Generates a self-contained A4 print-ready HTML planning report (`S7`).
 * Always displays the mandatory planning-aid disclaimer in both banner and footer.
 */
export function generateReportHtml(data: ReportData): string {
    validateReportData(data);

    const productLabel = PRODUCT_LABELS[data.metadata.product];
    const siteLine = data.metadata.siteLocation
        ? `<div><strong>Site:</strong> ${escapeHtml(data.metadata.siteLocation)}</div>`
        : "";
    const planHtml = renderPlanGraphic(data);

    const sectionsHtml = data.sections
        .map((section) => {
            const rowsHtml = section.rows
                .map((row) => {
                    const valueText = formatMetricValue(row);
                    const noteHtml = row.note ? `<div class="row-note">${escapeHtml(row.note)}</div>` : "";
                    return `<tr class="${statusClass(row.status)}">
                        <td>${escapeHtml(row.label)}${noteHtml}</td>
                        <td class="num">${valueText}</td>
                        <td><span class="badge ${statusClass(row.status)}">${escapeHtml(statusLabel(row.status))}</span></td>
                        <td>${escapeHtml(row.source)} <span class="prov">[${escapeHtml(row.sourceStatus)}]</span></td>
                    </tr>`;
                })
                .join("");

            const summaryHtml = section.summary ? `<p class="section-summary">${escapeHtml(section.summary)}</p>` : "";
            return `<section class="report-section">
                <h2>${escapeHtml(section.heading)}</h2>
                ${summaryHtml}
                <table>
                    <thead><tr><th>Metric</th><th>Value</th><th>Status</th><th>Source / Provenance</th></tr></thead>
                    <tbody>${rowsHtml}</tbody>
                </table>
            </section>`;
        })
        .join("");

    const listBlock = (title: string, items: readonly string[]): string => {
        if (items.length === 0) return "";
        const li = items.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
        return `<section class="report-section"><h2>${escapeHtml(title)}</h2><ul>${li}</ul></section>`;
    };

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(data.metadata.title)} - ${escapeHtml(data.metadata.projectName)}</title>
<style>
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: "Segoe UI", system-ui, sans-serif; color: #1f2937; margin: 0; padding: 20px; background: #fff; font-size: 12px; line-height: 1.45; }
  .disclaimer-bar { background: #fef3c7; border: 1.5px solid #d97706; color: #78350f; font-weight: 700; padding: 8px 12px; margin-bottom: 14px; text-align: center; }
  .report-header { display: flex; justify-content: space-between; gap: 16px; border-bottom: 2px solid #1e293b; padding-bottom: 10px; margin-bottom: 14px; }
  .report-brand { display: flex; align-items: flex-start; gap: 10px; }
  .report-logo { flex: 0 0 auto; display: block; margin-top: 2px; }
  .report-header h1 { margin: 2px 0 4px; font-size: 18px; }
  .meta-grid { display: grid; gap: 2px; text-align: right; font-size: 11px; }
  .verdict-box { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 1px solid #cbd5e1; border-radius: 4px; margin-bottom: 14px; }
  .badge { display: inline-block; padding: 2px 7px; border-radius: 3px; font-weight: 700; font-size: 10px; border: 1px solid currentColor; }
  .status-pass { color: #065f46; background: #ecfdf5; }
  .status-fail { color: #991b1b; background: #fef2f2; }
  .status-warn { color: #92400e; background: #fffbeb; }
  .status-muted { color: #334155; background: #f1f5f9; }
  .report-section { margin-bottom: 16px; break-inside: avoid; }
  .report-section h2 { font-size: 13px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin: 0 0 8px; }
  table { width: 100%; border-collapse: collapse; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 8px; text-align: left; vertical-align: top; }
  th { background: #f8fafc; font-weight: 600; }
  td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .prov { font-size: 10px; color: #475569; }
  .row-note { font-size: 10px; color: #475569; margin-top: 2px; }
  .plan-figure { margin: 0 0 14px; text-align: center; border: 1px solid #e2e8f0; padding: 8px; }
  .plan-figure img { max-width: 100%; max-height: 280px; }
  .report-footer { margin-top: 18px; padding-top: 8px; border-top: 1px solid #cbd5e1; font-weight: 600; font-size: 11px; color: #334155; display: flex; justify-content: space-between; }
  body.compact { font-size: 9px; line-height: 1.3; }
  .compact .disclaimer-bar, .compact .verdict-box { padding: 4px 8px; margin-bottom: 6px; }
  .compact .report-header { padding-bottom: 5px; margin-bottom: 6px; }
  .compact .report-logo { width: 26px; height: 26px; }
  .compact .report-header h1 { font-size: 15px; margin: 0; }
  .compact .meta-grid, .compact .report-footer { font-size: 9px; }
  .compact .report-content { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 10px; }
  .compact .report-content > * { grid-column: 1 / -1; margin: 0; min-width: 0; }
  .compact .report-content > .plan-figure, .compact .plan-figure + .report-section { grid-column: auto; }
  .compact .plan-figure { padding: 3px; }
  .compact .plan-figure img { max-height: 235px; }
  .compact .report-section h2 { font-size: 11px; margin-bottom: 3px; padding-bottom: 2px; }
  .compact th, .compact td { padding: 2px 5px; overflow-wrap: anywhere; }
  .compact td.num { white-space: normal; }
  .compact table { table-layout: fixed; }
  .compact th:nth-child(1) { width: 22%; }
  .compact th:nth-child(3) { width: 9%; }
  .compact th:nth-child(4) { width: 18%; }
  .compact .plan-figure + .report-section th:nth-child(1) { width: 19%; }
  .compact .plan-figure + .report-section th:nth-child(3) { width: 12%; }
  .compact .plan-figure + .report-section th:nth-child(4) { width: 27%; }
  .compact .plan-figure figcaption { font-size: 8px; text-align: left; }
  .compact .badge { font-size: 8px; padding: 0 4px; text-align: center; }
  .compact td:nth-child(3) { white-space: normal; }
  .compact .report-header, .compact .report-header > div, .compact .meta-grid { min-width: 0; }
  .compact .report-header > div, .compact .meta-grid > div { overflow-wrap: anywhere; }
  .compact .prov { font-size: 8px; }
  .compact ul { margin: 0; padding-left: 14px; }
  .compact .report-footer { margin-top: 6px; padding-top: 4px; }
  @page { margin: ${data.layout === "compact" ? "9mm" : "14mm"}; }
  @media print { body { padding: 0; } .no-print { display: none; } }
</style>
</head>
<body${data.layout === "compact" ? ' class="compact"' : ""}>
  <div class="disclaimer-bar">${escapeHtml(PLANNING_DISCLAIMER)}</div>
  <header class="report-header">
    <div class="report-brand">
      ${DGOC_BRAND_LOGO_SVG}
      <div>
        <div>${escapeHtml(productLabel)}</div>
        <h1>${escapeHtml(data.metadata.title)}</h1>
        <div><strong>Project:</strong> ${escapeHtml(data.metadata.projectName)}</div>
        ${siteLine}
      </div>
    </div>
    <div class="meta-grid">
      <div><strong>Author:</strong> ${escapeHtml(data.metadata.author)}</div>
      <div><strong>Date:</strong> ${escapeHtml(data.metadata.date)}</div>
      <div class="no-print"><button type="button" onclick="window.print()">Print / Save PDF</button></div>
    </div>
  </header>
  <div class="verdict-box ${statusClass(data.verdict)}">
    <span class="badge ${statusClass(data.verdict)}">${escapeHtml(statusLabel(data.verdict))}</span>
    <div>${escapeHtml(data.verdictSummary)}</div>
  </div>
  <main class="report-content">
  ${planHtml}
  ${sectionsHtml}
  ${listBlock("Assumptions", data.assumptions)}
  ${listBlock("Sources", data.sources)}
  </main>
  <footer class="report-footer">
    <span>${escapeHtml(PLANNING_DISCLAIMER)}</span>
    <span>Generated ${escapeHtml(data.metadata.date)}</span>
  </footer>
</body>
</html>`;
}

/**
 * Opens a new browser tab/window with the formatted A4 report (`S7`).
 * Returns `null` if popup opening is unavailable or blocked.
 */
export function openReportPrintWindow(data: ReportData): Window | null {
    const html = generateReportHtml(data);
    if (typeof window === "undefined" || typeof window.open !== "function") {
        return null;
    }
    const popup = window.open("", "_blank");
    if (!popup) return null;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    return popup;
}
