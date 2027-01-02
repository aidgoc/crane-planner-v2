import type {
    CraneCatalogueEntry,
    IssueCommentSourceMetadata,
    SourceMetadata,
} from "./types";

export const ISSUE33_MODEL_IDS = [
    "potain-mc-85a",
    "potain-mci85-a-b",
] as const;

export type Issue33ModelId = (typeof ISSUE33_MODEL_IDS)[number];

export const ISSUE33_SOURCE_ID = "loadChartIssueComment";
export const ISSUE33_ISSUE_NUMBER = 33;
export const ISSUE33_COMMENT_ID = 8138940812;
export const ISSUE33_ATTRIBUTION =
    "Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests";
export const ISSUE33_COMMENT_URL =
    "https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812";

export const ISSUE33_MODEL_SECTIONS: Readonly<Record<Issue33ModelId, string>> = {
    "potain-mc-85a": 'fourFallCharts["Potain MC 85A"]',
    "potain-mci85-a-b": 'fourFallCharts["Potain MCi85 A/B"]',
};

export function isIssueCommentSourceMetadata(
    source: SourceMetadata,
): source is IssueCommentSourceMetadata {
    return "kind" in source && source.kind === "issueComment";
}

export function isIssue33ModelId(
    modelId: string | undefined,
): modelId is Issue33ModelId {
    return (
        modelId === "potain-mc-85a" ||
        modelId === "potain-mci85-a-b"
    );
}

/**
 * Whether source metadata is the exact recorded Issue #33 comment binding for
 * a given model. The issue number, comment ID, attribution, URL and section
 * are part of the binding so a generic or misattributed issue-comment source
 * cannot unlock Issue #33 model rules.
 */
export function isExpectedIssue33SourceMetadata(
    modelId: string | undefined,
    source: SourceMetadata | undefined,
): source is IssueCommentSourceMetadata {
    if (
        !isIssue33ModelId(modelId) ||
        source === undefined ||
        !isIssueCommentSourceMetadata(source)
    ) {
        return false;
    }

    return (
        source.issue === ISSUE33_ISSUE_NUMBER &&
        source.commentId === ISSUE33_COMMENT_ID &&
        source.attribution === ISSUE33_ATTRIBUTION &&
        source.url === ISSUE33_COMMENT_URL &&
        source.section === ISSUE33_MODEL_SECTIONS[modelId]
    );
}

/**
 * Whether a crane entry carries both an Issue #33 model ID and the exact
 * Issue #33 source metadata bound to that model under the documented registry
 * key. Model-specific jib/reeving rules must use this check, not the model ID
 * alone.
 */
export function hasExpectedIssue33Provenance(
    crane: CraneCatalogueEntry,
): boolean {
    return (
        isIssue33ModelId(crane.modelId) &&
        Object.hasOwn(crane.sources, ISSUE33_SOURCE_ID) &&
        isExpectedIssue33SourceMetadata(
            crane.modelId,
            crane.sources[ISSUE33_SOURCE_ID],
        )
    );
}

function issueCommentUrlSuffix(source: IssueCommentSourceMetadata): string {
    return source.url !== undefined && source.url.trim().length > 0
        ? `; ${source.url}`
        : "";
}

function issueCommentRowUrlSuffix(source: IssueCommentSourceMetadata): string {
    return source.url !== undefined && source.url.trim().length > 0
        ? ` (${source.url})`
        : "";
}

/** Formats a source for existing document/page display; preserves legacy text. */
export function describeSourceMetadata(source: SourceMetadata): string {
    if (isIssueCommentSourceMetadata(source)) {
        return `GitHub issue #${source.issue} comment ${source.commentId} (${source.attribution}${issueCommentUrlSuffix(source)})`;
    }

    return `${source.document}, page ${source.page}`;
}

/** Formats a source row while preserving the existing document/page wording. */
export function describeSourceRow(source: SourceMetadata): string {
    if (isIssueCommentSourceMetadata(source)) {
        return `${source.section ?? "Load chart"}, GitHub issue #${source.issue} comment ${source.commentId}${issueCommentRowUrlSuffix(source)}`;
    }

    return `${source.section ?? "Load chart"}, page ${source.page}`;
}
