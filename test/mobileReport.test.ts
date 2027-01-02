import { describe, expect, it } from "vitest";
import { HIGH_RISE_SAMPLE } from "../src/app/sampleSites";
import { evaluateMobileLift } from "../src/mobile/liftCheck";
import { evaluateBoomClearance } from "../src/mobile/minDistance";
import { buildMobileReport, generateReportHtml } from "../src/report";
import { STATUS_SEVERITY } from "../src/report/reportBuilder";
import { importSiteFromDxf } from "../src/site/dxfImporter";

function createReport() {
    const original = importSiteFromDxf(HIGH_RISE_SAMPLE.dxf, { name: HIGH_RISE_SAMPLE.name });
    const [id, building] = Object.entries(original.buildings)[0]!;
    const scene = {
        ...original,
        buildings: {
            ...original.buildings,
            [id!]: { ...building!, label: '<Tower & "A">' },
        },
    };
    const boom = {
        positionM: { x: 0, y: 0 },
        boomLengthM: 38,
        boomRadiusM: 0.5,
        elevationDeg: 30,
        slewDeg: 0,
    };
    const clearance = evaluateBoomClearance({
        scene,
        boom,
        buildingClearanceM: 2,
        powerLineClearanceM: HIGH_RISE_SAMPLE.lift.clearanceM,
    });
    const liftInput = {
        chartSetupConfirmed: true,
        craneM: { x: 0, y: 0 },
        pickM: { x: 6, y: 8 },
        setM: { x: 9, y: 12 },
        boomLengthM: 38,
        loadT: 20,
        riggingT: 1,
    };
    const lift = evaluateMobileLift(liftInput);
    const data = buildMobileReport({
        scene,
        boom,
        clearance,
        lift,
        liftInput,
        buildingClearanceM: 2,
        powerLineClearanceM: HIGH_RISE_SAMPLE.lift.clearanceM,
        author: "Test",
        date: "2026-12-30",
    });
    return { data, scene, boom, clearance };
}

describe("mobile report (M9)", () => {
    it("includes mobile checks, the sourced lift result, diagram, disclaimer, and conservative verdict", () => {
        const { data, clearance } = createReport();
        const rows = data.sections.flatMap((section) => section.rows);
        const liftRow = rows.find((row) => row.label === "Lift check");

        expect(data.metadata.title).toBe("Mobile crane lift check");
        expect(liftRow?.status).toBe("PASS");
        expect(liftRow?.value).toBe(
            "Set point governs: 15.000 m (pick 10.000 m). Chart radius 15 m (exact). 21 t against 40.0 t: 52.5% used.",
        );
        expect(rows.find((row) => row.label === "Load and rigging")?.value)
            .toBe("20 t load + 1 t rigging and hook block = 21 t");
        expect(rows.find((row) => row.label === "Chart setup")?.value)
            .toBe("Confirmed by the user: 80 t counterweight, 7.8 m outrigger width, full outriggers, 360° working sector.");
        for (const item of clearance.obstacles) {
            expect(rows.find((row) => row.label === item.label)?.status).toBe(item.status);
            expect(rows.find((row) => row.label === item.label)).toMatchObject({
                source: "Site drawing",
                sourceStatus: "INDICATIVE",
            });
        }
        for (const label of ["Outrigger pad loads", "Ground bearing"]) {
            expect(rows.find((row) => row.label === label)).toMatchObject({
                status: "NOT_CHECKED",
                value: "Not assessed in this version. Check outrigger pad loads and ground bearing separately.",
            });
        }
        expect(STATUS_SEVERITY[data.verdict]).toBe(Math.max(...rows.map((row) => STATUS_SEVERITY[row.status])));
        expect(rows.every((row) => STATUS_SEVERITY[data.verdict] >= STATUS_SEVERITY[row.status])).toBe(true);
        expect(data.planView?.caption).toContain("1:");

        const html = generateReportHtml(data);
        expect(html).toContain("&lt;Tower &amp; &quot;A&quot;&gt;");
        expect(html).toContain("Planning aid, not a certified lift plan.");
        expect(html.toLowerCase()).not.toContain("safe");
    });

    it("gives the plan diagram a four-value viewBox so it scales when printed", () => {
        const { data } = createReport();
        const viewBox = data.planView?.svgContent?.match(/^<svg[^>]*\sviewBox="([^"]*)"/)?.[1];
        const values = (viewBox ?? "").trim().split(/\s+/).map(Number);

        expect(values).toHaveLength(4);
        expect(values.every(Number.isFinite)).toBe(true);
        expect(values.slice(0, 2)).toEqual([0, 0]);
        expect(values[2]).toBeGreaterThan(0);
        expect(values[3]).toBeGreaterThan(0);
        expect(() => generateReportHtml(data)).not.toThrow();
    });

    it("marks an absent lift entry as NOT_CHECKED", () => {
        const scene = importSiteFromDxf(HIGH_RISE_SAMPLE.dxf, { name: HIGH_RISE_SAMPLE.name });
        const boom = {
            positionM: { x: 10, y: 10 },
            boomLengthM: 20,
            boomRadiusM: 0.5,
            elevationDeg: 30,
            slewDeg: 35,
        };
        const clearance = evaluateBoomClearance({ scene, boom, buildingClearanceM: 2 });
        const data = buildMobileReport({
            scene,
            boom,
            clearance,
            lift: null,
            buildingClearanceM: 2,
            powerLineClearanceM: null,
            author: "Test",
            date: "2026-12-30",
        });

        expect(data.sections[1]?.rows[0]).toMatchObject({
            status: "NOT_CHECKED",
            value: "Lift check fields were not entered.",
        });
        expect(data.sections[0]?.rows.find((row) => row.label === "Load and rigging")).toBeUndefined();
    });
});
