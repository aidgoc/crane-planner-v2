import path from "node:path";
import { describe, expect, test } from "vitest";
import { checkInstalledLicenses, isLicenseAllowed } from "../scripts/license-check.mjs";

describe("License check enforcement (BRIEF.md)", () => {
    test("accepts permissive MIT, BSD, Apache-2.0, ISC and OR expressions", () => {
        expect(isLicenseAllowed("MIT").allowed).toBe(true);
        expect(isLicenseAllowed("BSD-2-Clause").allowed).toBe(true);
        expect(isLicenseAllowed("BSD-3-Clause").allowed).toBe(true);
        expect(isLicenseAllowed("Apache-2.0").allowed).toBe(true);
        expect(isLicenseAllowed("ISC").allowed).toBe(true);
        expect(isLicenseAllowed("(MIT OR Apache-2.0)").allowed).toBe(true);
    });

    test("rejects GPL, AGPL, LGPL, OpenCascade and missing licenses", () => {
        expect(isLicenseAllowed("GPL-3.0").allowed).toBe(false);
        expect(isLicenseAllowed("AGPL-3.0-only").allowed).toBe(false);
        expect(isLicenseAllowed("LGPL-2.1").allowed).toBe(false);
        expect(isLicenseAllowed("(MIT OR GPL-3.0)").allowed).toBe(false);
        expect(isLicenseAllowed("OpenCascade Technology Public License").allowed).toBe(false);
        expect(isLicenseAllowed(undefined).allowed).toBe(false);
        expect(isLicenseAllowed("").allowed).toBe(false);
    });

    test("current workspace node_modules contains zero disallowed licenses", () => {
        const repoRoot = path.resolve(import.meta.dirname, "..");
        const report = checkInstalledLicenses(repoRoot);
        expect(report.checkedCount).toBeGreaterThan(0);
        expect(report.failures).toEqual([]);
    });
});
