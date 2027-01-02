import { describe, expect, test } from "vitest";
import { loadTowerCatalogue } from "../../src/tower/catalogue";
import { capacityAt } from "../../src/tower/capacity";
import {
    deriveReevingCapacityT,
    isIssue33Model,
    isReevingSupported,
    resolveJibM,
    slewGeometryJibM,
} from "../../src/tower/modelRules";
import { hasExpectedIssue33Provenance } from "../../src/tower/sourceMetadata";
import type {
    CraneCatalogueEntry,
    IssueCommentSourceMetadata,
} from "../../src/tower/types";

function loadCatalogue() {
    const loaded = loadTowerCatalogue();
    if (!loaded.ok) {
        throw new Error(`Catalogue validation failed: ${JSON.stringify(loaded.errors)}`);
    }
    return loaded.catalogue;
}

function craneFor(id: string): CraneCatalogueEntry {
    const crane = loadCatalogue().cranes.find((entry) => entry.id === id);
    if (!crane) throw new Error(`Missing crane ${id}.`);
    return crane;
}

function withSources(
    crane: CraneCatalogueEntry,
    sources: CraneCatalogueEntry["sources"],
): CraneCatalogueEntry {
    return { ...crane, sources };
}

describe("Issue #33 model rules require exact provenance", () => {
    test.each([
        ["potain-mc-85a", 'fourFallCharts["Potain MC 85A"]'],
        ["potain-mci85-a-b", 'fourFallCharts["Potain MCi85 A/B"]'],
    ] as const)(
        "%s unlocks rounded jibs and derived 2-fall only with its exact source",
        (modelId, section) => {
            const crane = craneFor(modelId);

            expect(crane.modelId).toBe(modelId);
            expect(hasExpectedIssue33Provenance(crane)).toBe(true);
            expect(isIssue33Model(crane)).toBe(true);
            expect(isReevingSupported(crane, "4-fall")).toBe(true);
            expect(isReevingSupported(crane, "2-fall")).toBe(true);
            expect(deriveReevingCapacityT(3.9, crane, "2-fall")).toBe(2.5);
            expect(deriveReevingCapacityT(1.95, crane, "2-fall")).toBe(1.95);
            expect(deriveReevingCapacityT(3.9, crane, "4-fall")).toBe(3.9);

            const source = crane.sources.loadChartIssueComment;
            expect(source).toMatchObject({
                kind: "issueComment",
                issue: 33,
                commentId: 8138940812,
                section,
            });

            const rounded = resolveJibM(crane, 33);
            expect(rounded.ok).toBe(true);
            if (rounded.ok) {
                expect(rounded.effectiveJibM).toBe(30);
                expect(rounded.roundedDown).toBe(true);
            }
        },
    );

    test("does not unlock Issue #33 rules from model ID alone or spoofed provenance", () => {
        const valid = craneFor("potain-mc-85a");
        const source = valid.sources.loadChartIssueComment;
        if (
            source === undefined ||
            !("kind" in source) ||
            source.kind !== "issueComment"
        ) {
            throw new Error("Missing Issue #33 source fixture.");
        }
        const issueSource: IssueCommentSourceMetadata = source;
        const { loadChartIssueComment: _removed, ...withoutIssueSource } =
            valid.sources;

        const spoofedCranes: readonly CraneCatalogueEntry[] = [
            withSources(valid, withoutIssueSource),
            withSources(valid, { otherIssueComment: issueSource }),
            withSources(valid, {
                loadChartIssueComment: {
                    ...issueSource,
                    issue: 34,
                },
            }),
            withSources(valid, {
                loadChartIssueComment: {
                    ...issueSource,
                    commentId: 8138940813,
                },
            }),
            withSources(valid, {
                loadChartIssueComment: {
                    ...issueSource,
                    attribution: "Generic Issue #33 attribution",
                },
            }),
            withSources(valid, {
                loadChartIssueComment: {
                    ...issueSource,
                    url: "https://example.invalid/issues/33#issuecomment-8138940812",
                },
            }),
            withSources(valid, {
                loadChartIssueComment: {
                    ...issueSource,
                    section: 'fourFallCharts["Potain MCi85 A/B"]',
                },
            }),
            withSources(valid, {
                loadChartIssueComment: {
                    document: "Potain datasheet",
                    page: 1,
                },
            }),
        ];

        for (const crane of spoofedCranes) {
            expect(hasExpectedIssue33Provenance(crane)).toBe(false);
            expect(isIssue33Model(crane)).toBe(false);
            expect(isReevingSupported(crane, "2-fall")).toBe(false);
            expect(() => deriveReevingCapacityT(3.9, crane, "2-fall")).toThrow(
                RangeError,
            );

            const jib = resolveJibM(crane, 33);
            expect(jib.ok).toBe(false);
            if (!jib.ok) {
                expect(jib.issue).toBe("jib-outside-published-range");
            }

            const twoFall = capacityAt(crane, 20, 30, "2-fall");
            expect(twoFall.status).toBe("UNSUPPORTED");
            if (twoFall.status !== "OK") {
                expect(twoFall.issue).toBe("unsupported-reeving");
            }

            const roundedFourFall = capacityAt(crane, 20, 33);
            expect(roundedFourFall.status).toBe("INVALID");
            if (roundedFourFall.status !== "OK") {
                expect(roundedFourFall.issue).toBe("jib-outside-published-range");
            }
        }
    });

    test.each(["potain-mc-85a", "potain-mci85-a-b"] as const)(
        "%s uses max(requested, effective) only for slew geometry",
        (modelId) => {
            const crane = craneFor(modelId);
            const rounded = resolveJibM(crane, 34.9);
            expect(rounded.ok).toBe(true);
            if (rounded.ok) {
                expect(rounded.requestedJibM).toBe(34.9);
                expect(rounded.effectiveJibM).toBe(30);
                expect(slewGeometryJibM(rounded)).toBe(34.9);
            }

            const exact = resolveJibM(crane, 30);
            expect(exact.ok).toBe(true);
            if (exact.ok) {
                expect(slewGeometryJibM(exact)).toBe(30);
            }

            const defaulted = resolveJibM(crane, undefined);
            expect(defaulted.ok).toBe(true);
            if (defaulted.ok) {
                expect(defaulted.requestedJibM).toBeNull();
                expect(defaulted.effectiveJibM).toBe(30);
                expect(slewGeometryJibM(defaulted)).toBe(30);
            }
        },
    );

    test("legacy models remain exact-jib and four-fall only", () => {
        const mct88 = craneFor("potain-mct-88");

        expect(hasExpectedIssue33Provenance(mct88)).toBe(false);
        expect(isIssue33Model(mct88)).toBe(false);
        expect(isReevingSupported(mct88, "4-fall")).toBe(true);
        expect(isReevingSupported(mct88, "2-fall")).toBe(false);
        expect(() => deriveReevingCapacityT(3.9, mct88, "2-fall")).toThrow(
            RangeError,
        );

        const exact = resolveJibM(mct88, 30);
        expect(exact.ok).toBe(true);
        if (exact.ok) {
            expect(exact.effectiveJibM).toBe(30);
            expect(exact.roundedDown).toBe(false);
        }

        const unpublished = resolveJibM(mct88, 32.5);
        expect(unpublished.ok).toBe(false);
    });
});
