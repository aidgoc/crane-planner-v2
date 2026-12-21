import { describe, expect, test } from "vitest";
import { createAppShellMarkup, PLANNING_DISCLAIMER } from "../src/app/app-shell";

describe("B5 application shell", () => {
    const markup = createAppShellMarkup();

    test("includes the main workspace regions", () => {
        expect(markup).toContain('aria-label="Workspace navigation"');
        expect(markup).toContain('aria-labelledby="explorer-heading"');
        expect(markup).toContain('aria-labelledby="viewport-heading"');
        expect(markup).toContain('aria-labelledby="properties-heading"');
        expect(markup).toContain('aria-label="Workspace status"');
    });

    test("limits the main landmark to primary workspace content", () => {
        const root = document.createElement("div");
        root.innerHTML = markup;

        const shell = root.querySelector(".app-shell");
        const main = root.querySelector("main");
        expect(root.querySelectorAll("main")).toHaveLength(1);
        expect(main?.classList.contains("workspace")).toBe(true);
        expect(main?.getAttribute("aria-label")).toBe("Primary workspace");
        expect(shell?.children.item(0)?.tagName).toBe("HEADER");
        expect(shell?.children.item(1)?.tagName).toBe("NAV");
        expect(shell?.children.item(2)).toBe(main);
        expect(shell?.children.item(3)?.tagName).toBe("FOOTER");
        expect(main?.querySelectorAll(":scope > aside, :scope > section")).toHaveLength(3);
    });

    test("shows the exact disclaimer and shared coordinate and unit conventions", () => {
        expect(PLANNING_DISCLAIMER).toBe("Planning aid, not a certified lift plan.");
        expect(markup).toContain(PLANNING_DISCLAIMER);
        expect(markup).toContain("X-East");
        expect(markup).toContain("Y-North");
        expect(markup).toContain("Z-Up");
        expect(markup).toContain("Units:");
        expect(markup).toContain("metres (m)");
    });

    test("renders the B1 viewport mount point in the central viewport", () => {
        const root = document.createElement("div");
        root.innerHTML = markup;

        const mountPoints = root.querySelectorAll("#viewport-container");
        expect(mountPoints).toHaveLength(1);

        const mountPoint = mountPoints[0];
        if (!mountPoint) {
            throw new Error("Viewport mount point was not rendered");
        }
        expect(mountPoint.tagName).toBe("DIV");
        expect(mountPoint.classList.contains("viewport-canvas")).toBe(true);
        expect(mountPoint.closest(".viewport")).not.toBeNull();
        expect(mountPoint.textContent).toBe("");
    });

    test("does not imply an active connection or signed-in profile", () => {
        expect(markup).toContain("Not connected");
        expect(markup).toContain('aria-label="Profile placeholder"');
        expect(markup).toContain("Local workspace");
    });

    test("renders accessible plan measurement controls and a live status", () => {
        const root = document.createElement("div");
        root.innerHTML = markup;

        const measure = root.querySelector<HTMLButtonElement>("#measure-distance");
        const clear = root.querySelector<HTMLButtonElement>("#measurement-clear");
        const panel = root.querySelector<HTMLElement>(".viewport-measurement");
        const status = root.querySelector<HTMLElement>("#measurement-status");

        expect(panel?.dataset.mode).toBe("3d");
        expect(measure?.tagName).toBe("BUTTON");
        expect(measure?.type).toBe("button");
        expect(measure?.disabled).toBe(true);
        expect(measure?.getAttribute("aria-pressed")).toBe("false");
        expect(clear?.tagName).toBe("BUTTON");
        expect(clear?.type).toBe("button");
        expect(clear?.disabled).toBe(true);
        expect(status?.getAttribute("role")).toBe("status");
        expect(status?.getAttribute("aria-live")).toBe("polite");
        expect(status?.textContent).toBe("Switch to Plan view to measure a distance.");
    });
});
