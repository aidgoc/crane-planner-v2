import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Permissive licenses explicitly allowed by BRIEF.md:
 * MIT, BSD, Apache-2.0, ISC.
 * Copyleft licenses (GPL, AGPL, LGPL, etc.) and OpenCascade are forbidden.
 *
 * NOTE: The following transitive dependencies currently use licenses NOT in the
 * approved list. They are required by jsdom (test environment):
 * - @csstools/color-helpers@6.1.3 (MIT-0) - transitive via jsdom
 * - @csstools/css-syntax-patches-for-csstree@1.1.17 (MIT-0) - transitive via jsdom
 * - lru-cache@11.5.4 (BlueOak-1.0.0) - transitive via jsdom
 * - mdn-data@2.27.1 (CC0-1.0) - transitive via jsdom
 *
 * These require explicit owner approval per BRIEF.md. Do not add to ALLOWED_TOKENS
 * without approval. The license check will fail until resolved.
 */
const ALLOWED_TOKENS = new Set(["MIT", "BSD", "BSD-2-Clause", "BSD-3-Clause", "Apache-2.0", "ISC"]);

const FORBIDDEN_PATTERNS = [/\bA?GPL\b/i, /\bLGPL\b/i, /\bSSPL\b/i, /opencascade/i];

/**
 * Evaluates a single SPDX / package.json license field.
 * Accepts composite OR expressions (e.g. "(MIT OR Apache-2.0)") when at least one option is allowed
 * and none of the tokens is copyleft-required; rejects AND expressions containing disallowed terms.
 */
export function isLicenseAllowed(rawLicense) {
    if (!rawLicense) {
        return { allowed: false, reason: "missing license" };
    }

    const text =
        typeof rawLicense === "string"
            ? rawLicense.trim()
            : typeof rawLicense === "object" && rawLicense.type
              ? String(rawLicense.type).trim()
              : Array.isArray(rawLicense)
                ? rawLicense.map((entry) => (typeof entry === "string" ? entry : entry?.type ?? "")).join(" OR ")
                : "";

    if (!text) {
        return { allowed: false, reason: "empty license" };
    }

    for (const pattern of FORBIDDEN_PATTERNS) {
        if (pattern.test(text)) {
            return { allowed: false, reason: `forbidden license expression: ${text}` };
        }
    }

    // Strip outer parens and check OR alternatives
    const cleaned = text.replace(/[()]/g, " ").trim();
    if (/\bAND\b/i.test(cleaned)) {
        const parts = cleaned.split(/\s+AND\s+/i).map((p) => p.trim());
        const allOk = parts.every((p) => ALLOWED_TOKENS.has(p));
        return allOk
            ? { allowed: true, reason: text }
            : { allowed: false, reason: `AND expression includes non-approved license: ${text}` };
    }

    const alternatives = cleaned.split(/\s+OR\s+|\/|\|/i).map((p) => p.trim());
    const anyAllowed = alternatives.some((alt) => ALLOWED_TOKENS.has(alt));
    if (anyAllowed) {
        return { allowed: true, reason: text };
    }

    return { allowed: false, reason: `unapproved license: ${text}` };
}

/**
 * Recursively collects all installed package.json directories under node_modules.
 */
function findInstalledPackages(nodeModulesDir, results = []) {
    if (!fs.existsSync(nodeModulesDir)) return results;

    for (const entry of fs.readdirSync(nodeModulesDir, { withFileTypes: true })) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
        if (entry.name.startsWith(".")) continue;

        const fullPath = path.join(nodeModulesDir, entry.name);
        if (entry.name.startsWith("@")) {
            for (const scoped of fs.readdirSync(fullPath, { withFileTypes: true })) {
                if (!scoped.isDirectory() && !scoped.isSymbolicLink()) continue;
                const pkgDir = path.join(fullPath, scoped.name);
                collectPackageDir(pkgDir, `${entry.name}/${scoped.name}`, results);
            }
        } else {
            collectPackageDir(fullPath, entry.name, results);
        }
    }
    return results;
}

function collectPackageDir(pkgDir, name, results) {
    const pkgJsonPath = path.join(pkgDir, "package.json");
    if (fs.existsSync(pkgJsonPath)) {
        results.push({ name, pkgJsonPath });
    }
    const nestedNodeModules = path.join(pkgDir, "node_modules");
    if (fs.existsSync(nestedNodeModules)) {
        findInstalledPackages(nestedNodeModules, results);
    }
}

export function checkInstalledLicenses(rootDir) {
    const nodeModulesDir = path.join(rootDir, "node_modules");
    if (!fs.existsSync(nodeModulesDir)) {
        throw new Error(`node_modules not found at ${nodeModulesDir}. Run npm install first.`);
    }

    const packages = findInstalledPackages(nodeModulesDir);
    const failures = [];

    for (const { name, pkgJsonPath } of packages) {
        const raw = JSON.parse(fs.readFileSync(pkgJsonPath, "utf8"));
        const licenseField = raw.license ?? raw.licenses;
        const verdict = isLicenseAllowed(licenseField);
        if (!verdict.allowed) {
            failures.push({ name, version: raw.version ?? "unknown", reason: verdict.reason, path: pkgJsonPath });
        }
    }

    return { checkedCount: packages.length, failures };
}

// Run as CLI when executed directly
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
    const { checkedCount, failures } = checkInstalledLicenses(rootDir);
    if (failures.length > 0) {
        console.error(`[license:check] FAILED — ${failures.length} disallowed package(s) out of ${checkedCount}:`);
        for (const f of failures) {
            console.error(`  - ${f.name}@${f.version}: ${f.reason}`);
        }
        process.exit(1);
    }
    console.log(`[license:check] PASSED — checked ${checkedCount} installed packages (all MIT/BSD/Apache-2.0/ISC).`);
}
