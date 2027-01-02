import { describe, expect, it } from "vitest";
import { HIGH_RISE_SAMPLE, LOW_RISE_SAMPLE } from "../src/app/sampleSites";
import type { SampleSite } from "../src/app/sampleSites";
import { evaluateTowerPlan } from "../src/planning/towerPlan";
import type { TowerPlanInput } from "../src/planning/towerPlan";
import { buildTowerReport, generateReportHtml } from "../src/report";
import { PLANNING_DISCLAIMER } from "../src/scene/units";
import { importSiteFromDxf } from "../src/site/dxfImporter";
import { loadTowerCatalogue } from "../src/tower/catalogue";
import { assessedLoadT } from "../src/tower/liftLoad";
import { TWO_FALL_RULE_TEXT } from "../src/tower/modelRules";
import type { LiftLoad } from "../src/tower/liftLoad";
import type { CraneCatalogueEntry } from "../src/tower/types";

const ISSUE_COMMENT_ATTRIBUTION =
    "Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests";
const ISSUE_COMMENT_URL =
    "https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812";
const escapeHtml = (raw: string) =>
    raw
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;");

function report(sample: SampleSite, changes: Partial<TowerPlanInput> = {}, load: LiftLoad = { mode: "payload_only", payloadT: 2 }, craneId = "potain-mct-88", craneOverride?: CraneCatalogueEntry) {
    const loaded = loadTowerCatalogue();
    if (!loaded.ok) throw new Error("catalogue");
    const crane = craneOverride ?? loaded.catalogue.cranes.find((entry) => entry.id === craneId);
    if (!crane) throw new Error("crane");
    const { lift } = sample;
    const input: TowerPlanInput = {
        scene: importSiteFromDxf(sample.dxf, { name: sample.name }), crane, jibM: 30,
        positionM: { x: lift.mastX, y: lift.mastY }, loadT: assessedLoadT(load), radiusM: lift.radiusM, windKmh: null,
        powerLineClearanceM: lift.clearanceM, heightClearanceM: lift.heightClearanceM, ...changes,
    };
    const plan = evaluateTowerPlan(input);
    const data = buildTowerReport({ input, plan, load, slewDeg: 90, author: "Test Author", date: "2026-12-21" });
    return { data, plan, html: generateReportHtml(data), svg: data.planView?.svgContent ?? "" };
}

const row = (data: ReturnType<typeof report>["data"], label: string) =>
    data.sections.flatMap((section) => section.rows).find((entry) => entry.label === label);

describe("tower report (T10)", () => {
    it("shows every check with its own status, the source page, the plan and the disclaimer", () => {
        const { data, plan, html, svg } = report(LOW_RISE_SAMPLE);
        expect(data.sections[1]?.rows.slice(1).map(({ label, status, value }) => [label, status, value]))
            .toEqual(plan.checks.map(({ title, status, message }) => [title, status, message]));
        expect(data.verdict).toBe("REVIEW");
        expect(data.verdictSummary).toContain("9 of 10 checks pass. Not passed: Height clearance (REVIEW).");
        const capacity = row(data, "Load against crane capacity");
        expect(capacity?.value).toContain("2 t against 3.90 t published capacity: 51.3% used.");
        expect(capacity?.source).toContain("page 4");
        expect(capacity?.source).toContain("upper 5 t hook table");
        expect(data.sources.join(" ")).toContain("upper 5 t hook table");
        expect(capacity?.sourceStatus).toBe("SOURCED");
        expect(data.sources.join(" ")).toContain("Freestanding height: not stated in the manufacturer document.");
        expect(html.split(PLANNING_DISCLAIMER).length - 1).toBeGreaterThanOrEqual(2);
        expect(html).toContain('<body class="compact">');
        expect(data.planView?.caption).toMatch(/\d: NEIGHBOUR - CLINIC.*\d: NO-GO: BOREWELL; \d: Power line 1$/);
        for (const kind of ["boundary", "road", "power-line", "no-go", "supply-zone", "no-oversail", "slew", "hook-radius", "mast", "north", "scale"]) {
            expect(svg).toContain(`data-kind="${kind}"`);
        }
    });

    it("never reports a capacity pass as the overall result when a site check fails", () => {
        const { data } = report(HIGH_RISE_SAMPLE);
        expect(row(data, "Load against crane capacity")?.status).toBe("PASS");
        expect(data.verdict).toBe("FAIL");
        expect(data.verdictSummary).toMatch(/Not passed: .*SCHOOL.*\(FAIL\)/);
    });

    it("draws the podium before the tower standing on it", () => {
        const caption = report(HIGH_RISE_SAMPLE).data.planView?.caption ?? "";
        expect(caption.indexOf("PODIUM")).toBeGreaterThan(-1);
        expect(caption.indexOf("PODIUM")).toBeLessThan(caption.indexOf("TOWER A"));
    });

    it("shows the load mode and each part", () => {
        const load: LiftLoad = { mode: "total_suspended", payloadT: 2, riggingT: 1.5, hookBlockT: 0.3 };
        const { data } = report(LOW_RISE_SAMPLE, {}, load);
        expect(row(data, "Load")?.value).toBe("Total suspended load: payload 2 t + rigging 1.5 t + hook block 0.3 t = 3.8 t.");
        expect(data.assumptions.join(" ")).toContain("payload, rigging and hook block together");
        expect(data.assumptions.join(" ")).toContain("Each mass (payload, rigging and lifting attachments, hook block) is counted once");
        expect(report(LOW_RISE_SAMPLE).data.assumptions.join(" ")).toContain("payload alone");
    });

    it("marks a wind-reduced capacity as INDICATIVE and explains it", () => {
        const { data } = report(LOW_RISE_SAMPLE, { windKmh: 20 });
        const capacity = row(data, "Load against crane capacity");
        expect(row(data, "Load against crane capacity")?.sourceStatus).toBe("INDICATIVE");
        expect(capacity?.value).toContain("3.90 t published capacity and 3.12 t wind-adjusted capacity");
        expect(data.assumptions.join(" ")).toContain("multiplied by 0.8 exactly once");
    });

    it("reports an unsupported luffing crane without drawing its reach", () => {
        const { data, svg } = report(LOW_RISE_SAMPLE, { jibM: 64.9224 }, undefined, "jaso-j438pa-2r-td-213");
        expect(row(data, "Load against crane capacity")?.status).toBe("UNSUPPORTED");
        expect(data.assumptions.join(" ")).toContain("Capacity was not assessed: Crane \"jaso-j438pa-2r-td-213\" is a luffing-jib");
        expect(data.assumptions.join(" ")).not.toContain("Nothing is interpolated");
        expect(data.assumptions.join(" ")).not.toContain("wind");
        expect(data.verdict).toBe("UNSUPPORTED");
        expect(svg).not.toContain('data-kind="slew"');
        expect(svg).toContain('data-kind="mast"');
    });

    it("does not describe chart selection or wind for an out of range radius", () => {
        const { data, plan } = report(LOW_RISE_SAMPLE, { radiusM: 100, windKmh: 25 });
        expect(plan.pick.status).toBe("OUT_OF_RANGE");
        expect(data.assumptions.join(" ")).toContain("Capacity was not assessed: Radius 100 m exceeds the installed 30 m jib.");
        expect(data.assumptions.join(" ")).not.toContain("Nothing is interpolated");
        expect(data.assumptions.join(" ")).not.toContain("SIMULATED");
    });

    it("names the MCT 85 F5 chart and its 25 m discrepancy only for a 25 m jib", () => {
        const at25 = report(LOW_RISE_SAMPLE, { jibM: 25, radiusM: 20 }, undefined, "potain-mct-85-f5").data;
        expect(row(at25, "Load against crane capacity")?.source).toBe("Load curves - 5 t hook curve, page 3");
        expect(at25.sources.join(" ")).toContain("3.00 t tip load; the page 3 chart gives 3.02 t");
        const at30 = report(LOW_RISE_SAMPLE, {}, undefined, "potain-mct-85-f5").data;
        expect(at30.sources.join(" ")).not.toContain("3.02 t");
    });

    it.each([
        ["potain-mc-85a", 'fourFallCharts["Potain MC 85A"]'],
        ["potain-mci85-a-b", 'fourFallCharts["Potain MCi85 A/B"]'],
    ] as const)("renders Issue #33 comment provenance for %s", (craneId, section) => {
        const { data, html } = report(LOW_RISE_SAMPLE, {}, undefined, craneId);
        const capacity = row(data, "Load against crane capacity");
        const sourcesText = data.sources.join(" ");

        expect(capacity?.source).toBe(
            `${section}, GitHub issue #33 comment 8138940812 (${ISSUE_COMMENT_URL})`,
        );
        expect(capacity?.source).not.toContain("page");
        expect(capacity?.sourceStatus).toBe("SOURCED");
        expect(data.sources).toContain(
            `${section}: GitHub issue #33 comment 8138940812 (${ISSUE_COMMENT_ATTRIBUTION}; ${ISSUE_COMMENT_URL}).`,
        );
        expect(sourcesText).toContain(
            "Freestanding height: not stated in the cited issue comment.",
        );
        expect(sourcesText).not.toContain(
            "Freestanding height: not stated in the manufacturer document.",
        );
        expect(html).toContain("GitHub issue #33 comment 8138940812");
        expect(html).toContain(ISSUE_COMMENT_ATTRIBUTION);
        expect(html).toContain(ISSUE_COMMENT_URL);
    });

    it("uses the cited source for freestanding-height wording in a mixed-source registry", () => {
        const loaded = loadTowerCatalogue();
        if (!loaded.ok) throw new Error("catalogue");
        const mc85a = loaded.catalogue.cranes.find((entry) => entry.id === "potain-mc-85a");
        const mct88 = loaded.catalogue.cranes.find((entry) => entry.id === "potain-mct-88");
        if (!mc85a || !mct88) throw new Error("crane");

        const mc85aWithUnusedDocument: CraneCatalogueEntry = {
            ...mc85a,
            sources: {
                ...mc85a.sources,
                unusedDocument: {
                    document: "Unused document",
                    page: 1,
                    section: "Unused section",
                },
            },
        };
        const mc85aData = report(LOW_RISE_SAMPLE, {}, undefined, "potain-mc-85a", mc85aWithUnusedDocument).data;
        expect(mc85aData.sources.join(" ")).toContain(
            "Freestanding height: not stated in the cited issue comment.",
        );
        expect(mc85aData.sources.join(" ")).not.toContain(
            "Freestanding height: not stated in the manufacturer document.",
        );

        const mct88WithUnusedComment: CraneCatalogueEntry = {
            ...mct88,
            sources: {
                ...mct88.sources,
                unusedComment: {
                    kind: "issueComment",
                    issue: 33,
                    commentId: 8138940812,
                    attribution: ISSUE_COMMENT_ATTRIBUTION,
                    section: "Unused section",
                },
            },
        };
        const mct88Data = report(LOW_RISE_SAMPLE, {}, undefined, "potain-mct-88", mct88WithUnusedComment).data;
        expect(mct88Data.sources.join(" ")).toContain(
            "Freestanding height: not stated in the manufacturer document.",
        );
        expect(mct88Data.sources.join(" ")).not.toContain(
            "Freestanding height: not stated in the cited issue comment.",
        );
    });

    it("uses the assessed total mass in the load row while retaining its parts", () => {
        const load: LiftLoad = { mode: "total_suspended", payloadT: 2, riggingT: 1.5, hookBlockT: 0.3 };
        const { data } = report(LOW_RISE_SAMPLE, { loadT: 3.81 }, load);
        expect(row(data, "Load")?.value).toContain("payload 2 t + rigging 1.5 t + hook block 0.3 t = 3.81 t.");
    });

    it("draws the mast, jib and slew circle to one scale, north up", () => {
        const { svg } = report(LOW_RISE_SAMPLE);
        const jib = /data-kind="jib" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/.exec(svg)?.slice(1).map(Number) ?? [];
        const radius = Number(/data-kind="slew"[^>]* r="([\d.]+)"/.exec(svg)?.[1]);
        // HAND CHECK: jib direction 90 degrees points north, which is up the page; its length equals the 30 m slew radius.
        expect(jib[2]).toBeCloseTo(jib[0] ?? Number.NaN, 1);
        expect((jib[1] ?? 0) - (jib[3] ?? 0)).toBeCloseTo(radius, 0);
    });

    it("escapes site labels in the plan key and keeps import warnings", () => {
        const scene = importSiteFromDxf(LOW_RISE_SAMPLE.dxf, { name: "Site" });
        const [id, building] = Object.entries(scene.buildings)[0] ?? [];
        if (!id || !building) throw new Error("building");
        const { data, html, svg } = report(LOW_RISE_SAMPLE, {
            scene: { ...scene, warnings: ["Units assumed"], buildings: { ...scene.buildings, [id]: { ...building, label: '<b a="1">&' } } },
        });
        expect(html).toContain("&lt;b a=&quot;1&quot;&gt;&amp;");
        expect(html).not.toContain("<b a=");
        expect(svg).not.toContain("<b a=");
        expect(data.assumptions).toContain("Site import warning: Units assumed");
    });

    it("labels Issue #33 derived 2-fall capacity as calculated and INDICATIVE while preserving the published 4-fall source", () => {
        const { data, html } = report(
            LOW_RISE_SAMPLE,
            { jibM: 30, radiusM: 20, loadT: 2, reeving: "2-fall" },
            undefined,
            "potain-mc-85a",
        );
        const capacity = row(data, "Load against crane capacity");
        const value = capacity?.value ?? "";
        const assumptions = data.assumptions.join(" ");

        expect(capacity?.status).toBe("PASS");
        expect(row(data, "Requested jib")?.value).toBe("30 m");
        expect(row(data, "Effective jib")?.value).toBe("30 m published jib");
        expect(row(data, "Reeving")?.value).toBe("2-fall (derived from the published 4-fall chart)");
        expect(value).toContain("2 t against 2.50 t derived 2-fall capacity");
        expect(value).toContain(TWO_FALL_RULE_TEXT);
        expect(value).toContain("underlying published 4-fall chart value 3.90 t");
        expect(value).toContain("Reeving: 2-fall");
        expect(value).not.toContain("2.50 t published capacity");
        expect(value).not.toMatch(/2\.50 t published/);
        expect(capacity?.source).toBe(`fourFallCharts["Potain MC 85A"], GitHub issue #33 comment 8138940812 (${ISSUE_COMMENT_URL})`);
        expect(capacity?.source).not.toContain("page");
        expect(capacity?.sourceStatus).toBe("INDICATIVE");
        expect(capacity?.note).toContain("Calculated from the underlying published 4-fall chart");
        expect(capacity?.note).toContain(TWO_FALL_RULE_TEXT);
        expect(assumptions).toContain("Selected reeving: 2-fall");
        expect(assumptions).toContain(TWO_FALL_RULE_TEXT);
        expect(assumptions).toContain("not a directly published manufacturer 2-fall capacity");
        expect(html).toContain("GitHub issue #33 comment 8138940812");
        expect(html).toContain("derived 2-fall capacity");
    });

    it("keeps Issue #33 published 4-fall capacity as SOURCED with selected reeving shown", () => {
        const { data } = report(
            LOW_RISE_SAMPLE,
            { jibM: 30, radiusM: 20, loadT: 2 },
            undefined,
            "potain-mci85-a-b",
        );
        const capacity = row(data, "Load against crane capacity");
        expect(capacity?.sourceStatus).toBe("SOURCED");
        expect(capacity?.value).toContain("2 t against 3.90 t published capacity");
        expect(capacity?.value).toContain("Reeving: 4-fall (published chart basis)");
        expect(capacity?.note).toBeUndefined();
        expect(row(data, "Reeving")?.value).toBe("4-fall (published chart basis)");
        expect(data.assumptions.join(" ")).toContain("Selected reeving: 4-fall");
        expect(data.assumptions.join(" ")).not.toContain("derived 2-fall");
    });

    it("shows derived 2-fall base, wind-applied capacity and order separately in the T10 report", () => {
        const { data } = report(
            LOW_RISE_SAMPLE,
            { jibM: 30, radiusM: 20, loadT: 2, windKmh: 20, reeving: "2-fall" },
            undefined,
            "potain-mc-85a",
        );
        const capacity = row(data, "Load against crane capacity");
        const value = capacity?.value ?? "";
        const assumptions = data.assumptions.join(" ");

        expect(capacity?.status).toBe("PASS");
        expect(capacity?.sourceStatus).toBe("INDICATIVE");
        expect(value).toContain("2 t against 2.50 t derived 2-fall capacity");
        expect(value).toContain("and 2.00 t wind-adjusted capacity: 100.0% used.");
        expect(value).toContain("Wind factor 0.8 was applied once after the reeving capacity was determined.");
        expect(value).not.toContain("3.12 t");
        expect(value).not.toMatch(/2\.50 t published/);
        expect(capacity?.note).toContain("The wind factor 0.8 is applied once to this derived capacity.");
        expect(assumptions).toContain("multiplied by 0.8 exactly once");
        expect(assumptions).toContain("applied once after the selected reeving capacity (derived 2-fall capacity)");
    });

    it("reports requested and rounded effective jibs separately for Issue #33", () => {
        const { data } = report(
            LOW_RISE_SAMPLE,
            { jibM: 33, radiusM: 30, loadT: 2 },
            undefined,
            "potain-mci85-a-b",
        );
        expect(row(data, "Requested jib")?.value).toBe("33 m");
        expect(row(data, "Effective jib")?.value).toBe(
            "30 m published jib (rounded down from the requested 33 m jib)",
        );
        expect(row(data, "Crane")?.value).toBe("Potain MCi85 A/B, 30 m jib");
        expect(row(data, "Load against crane capacity")?.value).toContain("Chart radius 30 m");
        expect(data.sources.join(" ")).not.toContain("not stated for a 33 m jib");
    });

    it.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "uses requested 34.9 m jib geometry while capacity stays on the effective 30 m jib for %s with 2-fall and wind",
        (craneId) => {
            const changes = {
                jibM: 34.9,
                radiusM: 20,
                loadT: 2,
                windKmh: 20,
                reeving: "2-fall" as const,
            };
            const { data, plan, svg } = report(
                LOW_RISE_SAMPLE,
                changes,
                undefined,
                craneId,
            );
            const baseline = report(
                LOW_RISE_SAMPLE,
                { ...changes, jibM: 30 },
                undefined,
                craneId,
            );

            expect(plan.requestedJibM).toBe(34.9);
            expect(plan.effectiveJibM).toBe(30);
            expect(row(data, "Requested jib")?.value).toBe("34.9 m");
            expect(row(data, "Effective jib")?.value).toBe(
                "30 m published jib (rounded down from the requested 34.9 m jib)",
            );
            expect(row(data, "Crane")?.value).toContain(", 30 m jib");
            const capacity = row(data, "Load against crane capacity");
            expect(capacity?.status).toBe("PASS");
            expect(capacity?.value).toContain("2 t against 2.50 t derived 2-fall capacity");
            expect(capacity?.value).toContain("and 2.00 t wind-adjusted capacity");
            expect(capacity?.value).toContain("Chart radius 20 m");
            expect(row(data, "Oversail: plot boundary")?.value).toContain("1.10 m to spare");
            expect(svg).not.toBe(baseline.svg);
            expect(svg).toContain('data-kind="slew"');
            expect(svg).toContain('data-kind="jib"');
            expect(data.assumptions.join(" ")).toContain(
                "slew radius uses the greater of the requested jib length and the resolved published jib length",
            );
        },
    );

    it.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "preserves all compact report content for %s with 2-fall and wind",
        (craneId) => {
            const { data, html } = report(
                LOW_RISE_SAMPLE,
                { jibM: 30, radiusM: 20, loadT: 2, windKmh: 20, reeving: "2-fall" },
                undefined,
                craneId,
            );

            expect(html).toContain('<body class="compact">');
            expect(html.split(PLANNING_DISCLAIMER).length - 1).toBeGreaterThanOrEqual(2);
            for (const assumption of data.assumptions) {
                expect(html).toContain(escapeHtml(assumption));
            }
            for (const source of data.sources) {
                expect(html).toContain(escapeHtml(source));
            }
            const capacity = row(data, "Load against crane capacity");
            expect(capacity?.value).toContain("2.50 t derived 2-fall capacity");
            expect(capacity?.value).toContain("underlying published 4-fall chart value 3.90 t");
            expect(capacity?.value).toContain("and 2.00 t wind-adjusted capacity");
            expect(html).toContain("Selected reeving: 2-fall");
            expect(html).toContain("Freestanding height: not stated in the cited issue comment.");
            expect(html).not.toContain("Issue #33");
            expect(html).toContain("GitHub issue #33 comment 8138940812");
            expect(html).toContain("Generated 2026-12-21");
        },
    );

    it.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "preserves all compact high-rise report content for %s with 2-fall and wind",
        (craneId) => {
            const { data, html } = report(
                HIGH_RISE_SAMPLE,
                { jibM: 30, radiusM: 20, loadT: 2, windKmh: 20, reeving: "2-fall" },
                undefined,
                craneId,
            );

            expect(html).toContain('<body class="compact">');
            expect(html.split(PLANNING_DISCLAIMER).length - 1).toBeGreaterThanOrEqual(2);
            expect(html).toContain('<figure class="plan-figure">');
            for (const section of data.sections) {
                expect(html).toContain(`<h2>${escapeHtml(section.heading)}</h2>`);
                for (const entry of section.rows) {
                    expect(html).toContain(escapeHtml(entry.label));
                }
            }
            for (const assumption of data.assumptions) {
                expect(html).toContain(escapeHtml(assumption));
            }
            for (const source of data.sources) {
                expect(html).toContain(escapeHtml(source));
            }
            const capacity = row(data, "Load against crane capacity");
            expect(capacity?.value).toContain("2.50 t derived 2-fall capacity");
            expect(capacity?.value).toContain("underlying published 4-fall chart value 3.90 t");
            expect(capacity?.value).toContain("and 2.00 t wind-adjusted capacity");
            expect(html).toContain("Selected reeving: 2-fall");
            expect(html).toContain("Freestanding height: not stated in the cited issue comment.");
            expect(html).not.toContain("Issue #33");
            expect(html).toContain("GitHub issue #33 comment 8138940812");
            expect(html).toContain("Generated 2026-12-21");
        },
    );

    it.each([19, 51])(
        "reports unresolved Issue #33 %s m jib without using it as an effective jib or geometry",
        (jibM) => {
            const { data, svg } = report(
                LOW_RISE_SAMPLE,
                { jibM, radiusM: 20, loadT: 1 },
                undefined,
                "potain-mc-85a",
            );
            const capacity = row(data, "Load against crane capacity");
            const sourcesText = data.sources.join(" ");
            const assumptionsText = data.assumptions.join(" ");

            expect(row(data, "Requested jib")?.value).toBe(`${jibM} m`);
            expect(row(data, "Effective jib")?.value).toBe(
                `No published jib resolved for the requested ${jibM} m jib`,
            );
            expect(row(data, "Crane")?.value).toBe("Potain MC 85A, no published jib resolved");
            expect(row(data, "Reeving")?.value).toBe("4-fall (capacity not assessed)");
            expect(capacity?.status).toBe("OUT_OF_RANGE");
            expect(capacity?.sourceStatus).toBe("UNKNOWN");
            expect(capacity?.value).toContain("Capacity was not assessed:");
            expect(capacity?.value).toContain(
                jibM < 20
                    ? "below the minimum published jib length 20 m"
                    : "above the maximum published jib length 50 m",
            );
            expect(sourcesText).toContain(
                `Height under hook: not evaluated: no published jib resolved for the requested ${jibM} m jib.`,
            );
            expect(sourcesText).not.toContain("Height under hook, ");
            expect(assumptionsText).toContain("Capacity was not assessed:");
            expect(assumptionsText).not.toContain("Nothing is interpolated");
            expect(assumptionsText).not.toContain("Selected reeving");
            expect(svg).not.toContain('data-kind="slew"');
            expect(svg).not.toContain('data-kind="jib"');
            expect(svg).toContain('data-kind="mast"');
        },
    );

    it("does not claim slew or hook circles when unresolved Issue #33 jib geometry is suppressed", () => {
        const unresolved = report(
            LOW_RISE_SAMPLE,
            { jibM: 51, radiusM: 20, loadT: 1 },
            undefined,
            "potain-mc-85a",
        );
        const unresolvedCaption = unresolved.data.planView?.caption ?? "";

        expect(unresolved.svg).not.toContain('data-kind="slew"');
        expect(unresolved.svg).not.toContain('data-kind="hook-radius"');
        expect(unresolved.svg).not.toContain('data-kind="jib"');
        expect(unresolved.svg).toContain('data-kind="mast"');
        expect(unresolvedCaption).toContain("Schematic plan, north up.");
        expect(unresolvedCaption).toContain(
            "no published jib resolved, so the crane reach is not drawn.",
        );
        expect(unresolvedCaption).not.toContain("Solid circle");
        expect(unresolvedCaption).not.toContain("Dashed circle");
        expect(unresolvedCaption).not.toContain("slew radius");
        expect(unresolvedCaption).not.toContain("hook radius");

        const resolved = report(
            LOW_RISE_SAMPLE,
            { jibM: 30, radiusM: 20, loadT: 1 },
            undefined,
            "potain-mc-85a",
        );
        const resolvedCaption = resolved.data.planView?.caption ?? "";
        expect(resolved.svg).toContain('data-kind="slew"');
        expect(resolved.svg).toContain('data-kind="hook-radius"');
        expect(resolvedCaption).toContain("Solid circle: slew radius.");
        expect(resolvedCaption).toContain("Dashed circle: hook radius.");
    });
});
