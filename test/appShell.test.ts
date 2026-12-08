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
        document.body.appendChild(root);

        expect(root.querySelector("div.viewport-canvas#viewport-container")).not.toBeNull();

        root.remove();
    });
});
