import { describe, expect, test } from "vitest";
import {
    describeSourceMetadata,
    describeSourceRow,
    isExpectedIssue33SourceMetadata,
    isIssue33ModelId,
    isIssueCommentSourceMetadata,
} from "../../src/tower/sourceMetadata";
import type {
    DocumentSourceMetadata,
    IssueCommentSourceMetadata,
} from "../../src/tower/types";

const issueCommentSource: IssueCommentSourceMetadata = {
    kind: "issueComment",
    issue: 33,
    commentId: 8138940812,
    attribution:
        "Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests",
    section: 'fourFallCharts["Potain MC 85A"]',
    url: "https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812",
};

const documentSource: DocumentSourceMetadata = {
    document:
        "Potain MCT 88 Data Sheet, FEM 1.001-A3 (Manitowoc, Ref. 02D_FEM1001mt_MCT88_2006_40-21)",
    page: 4,
    section: "Load curves - upper 5 t hook table",
};

describe("source metadata formatting", () => {
    test("formats an issue-comment source with its issue number, comment reference and attribution", () => {
        expect(isIssueCommentSourceMetadata(issueCommentSource)).toBe(true);
        expect(describeSourceMetadata(issueCommentSource)).toBe(
            "GitHub issue #33 comment 8138940812 (Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests; https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812)",
        );
        expect(describeSourceMetadata(issueCommentSource)).toContain(
            "#33",
        );
        expect(describeSourceMetadata(issueCommentSource)).toContain(
            "comment 8138940812",
        );
    });

    test("formats an issue-comment source row with its section", () => {
        expect(describeSourceRow(issueCommentSource)).toBe(
            'fourFallCharts["Potain MC 85A"], GitHub issue #33 comment 8138940812 (https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812)',
        );
    });

    test("uses the Load chart section fallback for an issue-comment source row", () => {
        const { section: _section, ...withoutSection } = issueCommentSource;

        expect(describeSourceRow(withoutSection)).toBe(
            "Load chart, GitHub issue #33 comment 8138940812 (https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812)",
        );
    });

    test("omits the URL suffix cleanly when an issue-comment source has no URL", () => {
        const { url: _url, ...withoutUrl } = issueCommentSource;

        expect(describeSourceMetadata(withoutUrl)).toBe(
            "GitHub issue #33 comment 8138940812 (Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests)",
        );
        expect(describeSourceRow(withoutUrl)).toBe(
            'fourFallCharts["Potain MC 85A"], GitHub issue #33 comment 8138940812',
        );
    });

    test("never fabricates document or page output for an issue-comment source", () => {
        const metadataText = describeSourceMetadata(issueCommentSource);
        const rowText = describeSourceRow(issueCommentSource);

        expect(metadataText).not.toMatch(/\b(?:document|page)\b/i);
        expect(rowText).not.toMatch(/\b(?:document|page)\b/i);
        expect(metadataText).not.toContain(documentSource.document);
        expect(metadataText).not.toContain(`page ${documentSource.page}`);
        expect(rowText).not.toContain(`page ${documentSource.page}`);
    });

    test("preserves existing document and page formatting", () => {
        const { section: _section, ...withoutSection } = documentSource;

        expect(isIssueCommentSourceMetadata(documentSource)).toBe(false);
        expect(describeSourceMetadata(documentSource)).toBe(
            `${documentSource.document}, page 4`,
        );
        expect(describeSourceRow(documentSource)).toBe(
            "Load curves - upper 5 t hook table, page 4",
        );
        expect(describeSourceRow(withoutSection)).toBe("Load chart, page 4");
    });
});

describe("Issue #33 provenance binding", () => {
    const mc85aSource: IssueCommentSourceMetadata = issueCommentSource;
    const mci85Source: IssueCommentSourceMetadata = {
        ...issueCommentSource,
        section: 'fourFallCharts["Potain MCi85 A/B"]',
    };

    test("recognises only the two Issue #33 model IDs", () => {
        expect(isIssue33ModelId("potain-mc-85a")).toBe(true);
        expect(isIssue33ModelId("potain-mci85-a-b")).toBe(true);
        expect(isIssue33ModelId(undefined)).toBe(false);
        expect(isIssue33ModelId("")).toBe(false);
        expect(isIssue33ModelId("potain-mct-88")).toBe(false);
        expect(isIssue33ModelId("potain-mct-85-f5")).toBe(false);
        expect(isIssue33ModelId("jaso-j438pa-2r")).toBe(false);
    });

    test("accepts the exact Issue #33 source binding for each model", () => {
        expect(
            isExpectedIssue33SourceMetadata("potain-mc-85a", mc85aSource),
        ).toBe(true);
        expect(
            isExpectedIssue33SourceMetadata(
                "potain-mci85-a-b",
                mci85Source,
            ),
        ).toBe(true);
    });

    test("rejects a source bound to the other model or a different model ID", () => {
        expect(
            isExpectedIssue33SourceMetadata("potain-mc-85a", mci85Source),
        ).toBe(false);
        expect(
            isExpectedIssue33SourceMetadata(
                "potain-mci85-a-b",
                mc85aSource,
            ),
        ).toBe(false);
        expect(
            isExpectedIssue33SourceMetadata("potain-mct-88", mc85aSource),
        ).toBe(false);
        expect(isExpectedIssue33SourceMetadata(undefined, mc85aSource)).toBe(
            false,
        );
    });

    test("rejects missing or spoofed Issue #33 binding fields", () => {
        const { url: _url, ...withoutUrl } = mc85aSource;

        for (const candidate of [
            { ...mc85aSource, issue: 34 },
            { ...mc85aSource, commentId: 8138940813 },
            {
                ...mc85aSource,
                attribution:
                    "Potain manufacturer load charts (unverified)",
            },
            {
                ...mc85aSource,
                url: "https://example.invalid/issues/33#issuecomment-8138940812",
            },
            withoutUrl,
            documentSource,
        ]) {
            expect(
                isExpectedIssue33SourceMetadata("potain-mc-85a", candidate),
            ).toBe(false);
        }

        expect(
            isExpectedIssue33SourceMetadata("potain-mc-85a", undefined),
        ).toBe(false);
    });
});
