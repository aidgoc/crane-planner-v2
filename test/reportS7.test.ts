import { describe, expect, test, vi } from "vitest";
import { PLANNING_DISCLAIMER } from "../src/scene";
import { generateReportHtml, openReportPrintWindow, type ReportData } from "../src/report";

function makeBaseReport(overrides: Partial<ReportData> = {}): ReportData {
    return {
        metadata: {
            product: "mobile-planner",
            title: "Mobile Lift Plan Summary",
            projectName: "DGOC Sample Site",
            siteLocation: "Synthetic Teaching Plot",
            author: "Ajit",
            date: "2026-12-18",
        },
        verdict: "NOT_CHECKED",
        verdictSummary: "Ground bearing not yet checked.",
        sections: [
            {
                heading: "Outrigger & Site Checks",
                rows: [
                    {
                        label: "Max Pad Reaction",
                        value: 10.0,
                        unit: "t",
                        status: "PASS",
                        source: "Classical rigid-plate statics (M3)",
                        sourceStatus: "SOURCED",
                    },
                    {
                        label: "Tower B Clearance",
                        value: null,
                        unit: "m",
                        status: "NOT_CHECKED",
                        source: "Unknown building height (null)",
                        sourceStatus: "NOT_STATED",
                    },
                ],
            },
        ],
        assumptions: ["Boom pivot height is INDICATIVE until verified against crane configuration."],
        sources: ["data/mobile/SOURCES.md — Grove GMK5250L-1, p. 17"],
        ...overrides,
    };
}

describe("S7 — Shared A4 print-ready HTML report helper", () => {
    test("renders mandatory disclaimer in banner and footer, A4 print CSS, and missing value dash", () => {
        const html = generateReportHtml(makeBaseReport());

        expect(html.split(PLANNING_DISCLAIMER).length - 1).toBeGreaterThanOrEqual(2);
        expect(html).toContain("DGOC Mobile Crane Planner");
        expect(html).toContain("@page { size: A4;");
        expect(html).toContain("print-color-adjust: exact");
        expect(html).toContain("10 t");
        expect(html).toContain(">NOT CHECKED<");
        // Missing value prints em-dash without unit
        expect(html).toContain('<td class="num">—</td>');
        expect(html).not.toContain("— m");
    });

    test("applies compact print layout tuning without removing report content", () => {
        const data = makeBaseReport({ layout: "compact" });
        const html = generateReportHtml(data);

        expect(html).toContain('<body class="compact">');
        expect(html).toContain("@page { margin: 9mm; }");
        expect(html).toContain(
            ".compact .plan-figure img { max-height: 195px; }",
        );
        expect(html).toContain("gap: 4px 10px;");
        expect(html).toContain("padding: 1px 5px;");
        expect(html).toContain(
            ".compact .report-footer { margin-top: 4px; padding-top: 3px; }",
        );
        expect(html).toMatch(/\.report-footer \{[^}]*break-inside: avoid;/);
        for (const assumption of data.assumptions) {
            expect(html).toContain(assumption);
        }
        for (const source of data.sources) {
            expect(html).toContain(source);
        }
    });

    test("supports tower-planner label, escapes XSS HTML, and wraps SVG as safe img data URL", () => {
        const html = generateReportHtml(
            makeBaseReport({
                metadata: {
                    product: "tower-planner",
                    title: "<script>alert(1)</script>",
                    projectName: "Tower Demo",
                    author: "Anjali",
                    date: "2026-12-18",
                },
                planView: {
                    caption: "Top plan",
                    svgContent: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"></svg>',
                },
            }),
        );

        expect(html).toContain("DGOC Tower Crane Planner");
        expect(html).not.toContain("<script>alert(1)</script>");
        expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
        expect(html).toContain('src="data:image/svg+xml;charset=utf-8,');
    });

    test("rejects blank metadata, invalid calendar dates, PASS with missing value, and unsafe URLs", () => {
        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    metadata: {
                        product: "mobile-planner",
                        title: "   ",
                        projectName: "Site",
                        author: "Ajit",
                        date: "2026-12-18",
                    },
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    metadata: {
                        product: "mobile-planner",
                        title: "Report",
                        projectName: "Site",
                        author: "Ajit",
                        date: "2026-02-30",
                    },
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    sections: [
                        {
                            heading: "Broken PASS",
                            rows: [
                                {
                                    label: "Missing Metric",
                                    value: null,
                                    status: "PASS",
                                    source: "none",
                                    sourceStatus: "NOT_STATED",
                                },
                            ],
                        },
                    ],
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    planView: { imageDataUrl: "javascript:alert(1)" },
                }),
            ),
        ).toThrow(RangeError);
    });

    test("rejects empty reports and verdicts more optimistic than the worst metric row", () => {
        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    verdict: "PASS",
                    sections: [{ heading: "Empty", rows: [] }],
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    verdict: "PASS",
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    verdict: "PASS",
                    sections: [
                        {
                            heading: "Failing Check",
                            rows: [
                                {
                                    label: "Bearing",
                                    value: 35,
                                    unit: "t/m^2",
                                    status: "FAIL",
                                    source: "M4 statics",
                                    sourceStatus: "SOURCED",
                                },
                            ],
                        },
                    ],
                }),
            ),
        ).toThrow(RangeError);

        expect(() =>
            generateReportHtml(
                makeBaseReport({
                    verdict: "NOT_CHECKED",
                    sections: [
                        {
                            heading: "Failing Check",
                            rows: [
                                {
                                    label: "Clearance",
                                    value: 0,
                                    unit: "m",
                                    status: "FAIL",
                                    source: "M5",
                                    sourceStatus: "SOURCED",
                                },
                            ],
                        },
                    ],
                }),
            ),
        ).toThrow(RangeError);
    });

    test("openReportPrintWindow writes HTML to opened popup and returns null when blocked", () => {
        const write = vi.fn();
        const open = vi.fn();
        const close = vi.fn();
        const mockPopup = { document: { open, write, close } } as unknown as Window;

        const openSpy = vi.spyOn(window, "open").mockReturnValue(mockPopup);
        const res = openReportPrintWindow(makeBaseReport());
        expect(res).toBe(mockPopup);
        expect(open).toHaveBeenCalledTimes(1);
        expect(write).toHaveBeenCalledWith(expect.stringContaining(PLANNING_DISCLAIMER));
        expect(close).toHaveBeenCalledTimes(1);

        openSpy.mockReturnValue(null);
        expect(openReportPrintWindow(makeBaseReport())).toBeNull();
        openSpy.mockRestore();
    });
});
