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
import type { LiftLoad } from "../src/tower/liftLoad";

function report(sample: SampleSite, changes: Partial<TowerPlanInput> = {}, load: LiftLoad = { mode: "payload_only", payloadT: 2 }, craneId = "potain-mct-88") {
    const loaded = loadTowerCatalogue();
    if (!loaded.ok) throw new Error("catalogue");
    const crane = loaded.catalogue.cranes.find((entry) => entry.id === craneId);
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
        expect(data.sources.join(" ")).toContain("Freestanding height: not stated");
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

    it("includes the DGOC logo and uses an explicit projectName override when provided", () => {
        const loaded = loadTowerCatalogue();
        if (!loaded.ok) throw new Error("catalogue");
        const crane = loaded.catalogue.cranes.find((entry) => entry.id === "potain-mct-88");
        if (!crane) throw new Error("crane");
        const { lift } = LOW_RISE_SAMPLE;
        const load: LiftLoad = { mode: "payload_only", payloadT: 2 };
        const input: TowerPlanInput = {
            scene: importSiteFromDxf(LOW_RISE_SAMPLE.dxf, { name: LOW_RISE_SAMPLE.name }),
            crane,
            jibM: 30,
            positionM: { x: lift.mastX, y: lift.mastY },
            loadT: assessedLoadT(load),
            radiusM: lift.radiusM,
            windKmh: null,
            powerLineClearanceM: lift.clearanceM,
            heightClearanceM: lift.heightClearanceM,
        };
        const plan = evaluateTowerPlan(input);
        const data = buildTowerReport({
            input,
            plan,
            load,
            slewDeg: 90,
            projectName: "Client Tower <Plot A>",
            author: "Ajit",
            date: "2026-12-29",
        });
        const html = generateReportHtml(data);

        expect(data.metadata.projectName).toBe("Client Tower <Plot A>");
        expect(html).toContain('class="report-logo"');
        expect(html).toContain("Client Tower &lt;Plot A&gt;");
        expect(html).not.toContain("Client Tower <Plot A>");
        expect(html).toContain('<body class="compact">');
    });
});
