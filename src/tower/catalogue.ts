/**
 * Pure runtime validation for the schema-v1 tower crane catalogue.
 *
 * The validator accepts unknown JSON-like input, accumulates structured
 * errors, and only constructs a TowerCraneCatalogue when every check passes.
 * It never mutates the input, coerces values, repairs data or returns partial
 * results as valid.
 */
import catalogueData from "../../data/tower/crane-catalogue.json";
import {
    ISSUE33_ATTRIBUTION,
    ISSUE33_COMMENT_ID,
    ISSUE33_COMMENT_URL,
    ISSUE33_ISSUE_NUMBER,
    ISSUE33_MODEL_IDS,
    ISSUE33_MODEL_SECTIONS,
    ISSUE33_SOURCE_ID,
    isExpectedIssue33SourceMetadata,
    isIssue33ModelId,
    isIssueCommentSourceMetadata,
} from "./sourceMetadata";
import type {
    CatalogueNumber,
    CombinedTransportPackage,
    CraneCatalogueEntry,
    CraneCatalogueEntryBase,
    CraneDimensions,
    CraneSourceRegistry,
    CraneType,
    DocumentSourceMetadata,
    ErectionComponent,
    HeightUnderHookByJibRange,
    IndicativeProvenance,
    LoadChartPoint,
    LoadChartRow,
    NotStated,
    ProvenancedNumber,
    SourceMetadata,
    SourcedNumber,
    SourcedProvenance,
    TipLoadEntry,
    TowerCraneCatalogue,
} from "./types";

export interface CatalogueValidationError {
    readonly path: string;
    readonly message: string;
}

export type CatalogueValidationResult =
    | {
          readonly ok: true;
          readonly catalogue: TowerCraneCatalogue;
      }
    | {
          readonly ok: false;
          readonly errors: readonly CatalogueValidationError[];
      };

const MCT_88_ID = "potain-mct-88";
const MCT_85_F5_ID = "potain-mct-85-f5";
const POTAIN_MC_85A_ID = ISSUE33_MODEL_IDS[0];
const POTAIN_MCI85_AB_ID = ISSUE33_MODEL_IDS[1];
const JASO_MODEL_ID = "jaso-j438pa-2r";
const JASO_CONFIGURATIONS: readonly string[] = [
    "213 ft TD",
    "213 ft 2R",
];
const MIN_ENTRY_COUNT = 4;
const MAX_ENTRY_COUNT = 6;
const MONOTONICITY_TOLERANCE = 1e-9;

class ValidationContext {
    readonly errors: CatalogueValidationError[] = [];

    add(path: string, message: string): void {
        this.errors.push({ path, message });
    }

    get count(): number {
        return this.errors.length;
    }
}

interface RequiredField {
    readonly found: boolean;
    readonly value: unknown;
}

interface SourceContext {
    readonly raw: Record<string, unknown> | undefined;
    readonly metadata: ReadonlyMap<string, SourceMetadata>;
}

interface ParsedSourceRegistry extends SourceContext {
    readonly registry: CraneSourceRegistry | undefined;
}

interface ParsedList<T> {
    readonly entries: readonly T[];
    readonly complete: boolean;
}

interface TipChartEndpointException {
    readonly craneId: string;
    readonly modelId: string;
    readonly jibM: number;
    readonly tipT: number;
    readonly chartEndpointT: number;
    readonly tipSourceId: string;
    readonly chartSourceId: string;
    readonly document: string;
    readonly tipPage: number;
    readonly chartPage: number;
}

interface EntryIdentity {
    readonly index: number;
    readonly id: string;
    readonly modelId: string;
    readonly modelName: string;
    readonly configuration: string;
    readonly craneType: CraneType;
}

interface IdRecord {
    readonly index: number;
    readonly id: string;
}

const EMPTY_SOURCES: ParsedSourceRegistry = {
    raw: undefined,
    metadata: new Map<string, SourceMetadata>(),
    registry: undefined,
};

/**
 * The only permitted tip/chart endpoint disagreement in schema v1.
 *
 * MCT 85 F5 p. 1 labels the 25 m tip as 3.00 t, while the p. 3 chart prints
 * 3.02 t. SOURCES.md section 4.2 and validation-calculation.txt section I
 * document this source-rounding discrepancy; both manufacturer values are
 * retained rather than reconciled. The exception is keyed to the model, jib,
 * exact values and source document/page metadata so no other crane or row can
 * inherit it.
 */
const MCT_85_F5_25_M_TIP_CHART_EXCEPTION: TipChartEndpointException = {
    craneId: MCT_85_F5_ID,
    modelId: MCT_85_F5_ID,
    jibM: 25,
    tipT: 3,
    chartEndpointT: 3.02,
    tipSourceId: "datasheetOverview",
    chartSourceId: "datasheetLoadCharts",
    document:
        "Potain MCT 85 F5 Data Sheet, FEM 1.001-A3 (Manitowoc, Ref. 02D_FEM1001mt_MCT85F5_2026_05-0)",
    tipPage: 1,
    chartPage: 3,
};

interface JibTipPoint {
    readonly point: LoadChartPoint;
    readonly pointIndex: number;
}

function isDocumentSourceMetadata(
    metadata: SourceMetadata | undefined,
): metadata is DocumentSourceMetadata {
    return metadata !== undefined && "document" in metadata;
}

function isDocumentedTipChartEndpointException(
    craneId: string | undefined,
    modelId: string | undefined,
    tipEntry: TipLoadEntry,
    chartPoint: LoadChartPoint,
    sources: ParsedSourceRegistry,
): boolean {
    const exception = MCT_85_F5_25_M_TIP_CHART_EXCEPTION;

    if (
        craneId !== exception.craneId ||
        modelId !== exception.modelId ||
        tipEntry.jibM.value !== exception.jibM ||
        tipEntry.tipT.value !== exception.tipT ||
        chartPoint.radiusM.value !== exception.jibM ||
        chartPoint.capacityT.value !== exception.chartEndpointT
    ) {
        return false;
    }

    if (
        tipEntry.jibM.provenance.sourceId !== exception.tipSourceId ||
        tipEntry.tipT.provenance.sourceId !== exception.tipSourceId ||
        chartPoint.radiusM.provenance.sourceId !== exception.chartSourceId ||
        chartPoint.capacityT.provenance.sourceId !== exception.chartSourceId
    ) {
        return false;
    }

    const tipMetadata = sources.metadata.get(exception.tipSourceId);
    const chartMetadata = sources.metadata.get(exception.chartSourceId);

    return (
        isDocumentSourceMetadata(tipMetadata) &&
        tipMetadata.document === exception.document &&
        tipMetadata.page === exception.tipPage &&
        isDocumentSourceMetadata(chartMetadata) &&
        chartMetadata.document === exception.document &&
        chartMetadata.page === exception.chartPage
    );
}

function findJibTipPoint(row: LoadChartRow): JibTipPoint | undefined {
    for (let pointIndex = 0; pointIndex < row.points.length; pointIndex += 1) {
        const point = row.points[pointIndex];

        if (point !== undefined && point.radiusM.value === row.jibM.value) {
            return { point, pointIndex };
        }
    }

    return undefined;
}

function longestChartJibM(
    loadChart: ParsedList<LoadChartRow>,
): number | undefined {
    let longest: number | undefined;

    for (const row of loadChart.entries) {
        if (longest === undefined || row.jibM.value > longest) {
            longest = row.jibM.value;
        }
    }

    return longest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
    return typeof value === "string" && value.trim().length > 0;
}

function fieldPath(path: string, key: string): string {
    return path.length === 0 ? key : `${path}.${key}`;
}

function indexPath(path: string, index: number): string {
    return `${path}[${index}]`;
}

function sourcePath(path: string, sourceId: string): string {
    return `${path}[${JSON.stringify(sourceId)}]`;
}

function readRequiredField(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
): RequiredField {
    const pathToField = fieldPath(path, key);

    if (!Object.hasOwn(record, key)) {
        ctx.add(pathToField, "is required.");
        return { found: false, value: undefined };
    }

    return { found: true, value: record[key] };
}

function readRequiredString(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
    requireNonEmpty: boolean,
): string | undefined {
    const field = readRequiredField(record, key, path, ctx);

    if (!field.found) {
        return undefined;
    }

    if (typeof field.value !== "string") {
        ctx.add(fieldPath(path, key), "must be a string.");
        return undefined;
    }

    if (requireNonEmpty && field.value.trim().length === 0) {
        ctx.add(fieldPath(path, key), "must be a non-empty string.");
        return undefined;
    }

    return field.value;
}

function readOptionalString(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
): string | undefined {
    if (!Object.hasOwn(record, key)) {
        return undefined;
    }

    const value = record[key];

    if (value === undefined) {
        return undefined;
    }

    if (typeof value !== "string") {
        ctx.add(fieldPath(path, key), "must be a string when present.");
        return undefined;
    }

    return value;
}

function readRequiredPositiveNumber(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
): number | undefined {
    const field = readRequiredField(record, key, path, ctx);

    if (!field.found) {
        return undefined;
    }

    if (typeof field.value !== "number" || !Number.isFinite(field.value)) {
        ctx.add(fieldPath(path, key), "must be a finite number.");
        return undefined;
    }

    if (field.value <= 0) {
        ctx.add(fieldPath(path, key), "must be greater than zero.");
        return undefined;
    }

    return field.value;
}

function readRequiredPositiveInteger(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
): number | undefined {
    const field = readRequiredField(record, key, path, ctx);

    if (!field.found) {
        return undefined;
    }

    if (
        typeof field.value !== "number" ||
        !Number.isInteger(field.value) ||
        field.value <= 0
    ) {
        ctx.add(fieldPath(path, key), "must be a positive integer.");
        return undefined;
    }

    return field.value;
}

function parseRequiredField<T>(
    record: Record<string, unknown>,
    key: string,
    path: string,
    ctx: ValidationContext,
    parser: (value: unknown, pathToValue: string) => T | undefined,
): T | undefined {
    const field = readRequiredField(record, key, path, ctx);

    if (!field.found) {
        return undefined;
    }

    return parser(field.value, fieldPath(path, key));
}

function parseIssueCommentSourceMetadata(
    value: Record<string, unknown>,
    path: string,
    ctx: ValidationContext,
): SourceMetadata | undefined {
    const start = ctx.count;
    const issue = readRequiredPositiveInteger(value, "issue", path, ctx);
    const commentId = readRequiredPositiveInteger(
        value,
        "commentId",
        path,
        ctx,
    );
    const attribution = readRequiredString(
        value,
        "attribution",
        path,
        ctx,
        true,
    );
    const section = readOptionalString(value, "section", path, ctx);
    const url = readOptionalString(value, "url", path, ctx);
    const note = readOptionalString(value, "note", path, ctx);

    for (const forbidden of ["document", "page"]) {
        if (Object.hasOwn(value, forbidden)) {
            ctx.add(
                fieldPath(path, forbidden),
                "must not be present on issue-comment source metadata.",
            );
        }
    }

    if (ctx.count > start) {
        return undefined;
    }

    if (
        issue === undefined ||
        commentId === undefined ||
        attribution === undefined
    ) {
        return undefined;
    }

    return {
        kind: "issueComment",
        issue,
        commentId,
        attribution,
        ...(section === undefined ? {} : { section }),
        ...(url === undefined ? {} : { url }),
        ...(note === undefined ? {} : { note }),
    };
}

function parseSourceMetadata(
    value: unknown,
    path: string,
    ctx: ValidationContext,
): SourceMetadata | undefined {
    const start = ctx.count;

    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return undefined;
    }

    if (Object.hasOwn(value, "kind")) {
        const kind = readOptionalString(value, "kind", path, ctx);

        if (ctx.count > start) {
            return undefined;
        }

        if (kind !== undefined) {
            if (kind !== "issueComment") {
                ctx.add(
                    fieldPath(path, "kind"),
                    'must be "issueComment" when present.',
                );
                return undefined;
            }

            return parseIssueCommentSourceMetadata(value, path, ctx);
        }
    }

    const document = readRequiredString(value, "document", path, ctx, true);
    const page = readRequiredPositiveInteger(value, "page", path, ctx);
    const section = readOptionalString(value, "section", path, ctx);
    const url = readOptionalString(value, "url", path, ctx);
    const note = readOptionalString(value, "note", path, ctx);

    if (ctx.count > start) {
        return undefined;
    }

    if (document === undefined || page === undefined) {
        return undefined;
    }

    return {
        document,
        page,
        ...(section === undefined ? {} : { section }),
        ...(url === undefined ? {} : { url }),
        ...(note === undefined ? {} : { note }),
    };
}

/**
 * Enforces the Issue #33 provenance binding.
 *
 * Issue-comment metadata is accepted only for the two Issue #33 models, under
 * the documented `loadChartIssueComment` key, with the exact issue number,
 * comment ID, attribution, URL and model-specific section expected for that
 * model. Unrelated cranes may not carry generic issue-comment metadata.
 *
 * Returns true only when the exact binding is present, so model-specific
 * notStated exceptions cannot apply to a spoofed or missing source.
 */
function validateIssueCommentProvenance(
    modelId: string | undefined,
    sources: ParsedSourceRegistry,
    path: string,
    ctx: ValidationContext,
): boolean {
    if (!isIssue33ModelId(modelId)) {
        for (const [sourceId, metadata] of sources.metadata) {
            if (isIssueCommentSourceMetadata(metadata)) {
                ctx.add(
                    sourcePath(path, sourceId),
                    `issue-comment source metadata is permitted only for the Issue #33 Potain models ${POTAIN_MC_85A_ID} and ${POTAIN_MCI85_AB_ID}.`,
                );
            }
        }
        return false;
    }

    if (
        sources.raw === undefined ||
        !Object.hasOwn(sources.raw, ISSUE33_SOURCE_ID)
    ) {
        ctx.add(
            sourcePath(path, ISSUE33_SOURCE_ID),
            `is required for Issue #33 model ${modelId} and must record the exact GitHub Issue #33 comment provenance.`,
        );
        return false;
    }

    for (const [sourceId, metadata] of sources.metadata) {
        if (
            sourceId !== ISSUE33_SOURCE_ID &&
            isIssueCommentSourceMetadata(metadata)
        ) {
            ctx.add(
                sourcePath(path, sourceId),
                `issue-comment source metadata is permitted only under "${ISSUE33_SOURCE_ID}" for the Issue #33 Potain models ${POTAIN_MC_85A_ID} and ${POTAIN_MCI85_AB_ID}.`,
            );
        }
    }

    const expectedPath = sourcePath(path, ISSUE33_SOURCE_ID);
    const metadata = sources.metadata.get(ISSUE33_SOURCE_ID);

    if (metadata === undefined) {
        // The source metadata parser has already reported any structural error.
        return false;
    }

    if (!isIssueCommentSourceMetadata(metadata)) {
        ctx.add(
            expectedPath,
            `must be an issue-comment source for Issue #33 model ${modelId} with the exact GitHub Issue #33 comment provenance.`,
        );
        return false;
    }

    const valid = isExpectedIssue33SourceMetadata(modelId, metadata);

    if (metadata.issue !== ISSUE33_ISSUE_NUMBER) {
        ctx.add(
            `${expectedPath}.issue`,
            `must be ${ISSUE33_ISSUE_NUMBER} for the Issue #33 source.`,
        );
    }

    if (metadata.commentId !== ISSUE33_COMMENT_ID) {
        ctx.add(
            `${expectedPath}.commentId`,
            `must be ${ISSUE33_COMMENT_ID} for the Issue #33 source.`,
        );
    }

    if (metadata.attribution !== ISSUE33_ATTRIBUTION) {
        ctx.add(
            `${expectedPath}.attribution`,
            "must match the recorded Issue #33 comment attribution.",
        );
    }

    if (metadata.url !== ISSUE33_COMMENT_URL) {
        ctx.add(
            `${expectedPath}.url`,
            `must be ${ISSUE33_COMMENT_URL} for the Issue #33 source.`,
        );
    }

    const expectedSection = ISSUE33_MODEL_SECTIONS[modelId];

    if (metadata.section !== expectedSection) {
        ctx.add(
            `${expectedPath}.section`,
            `must be ${expectedSection} for model ${modelId}.`,
        );
    }

    return valid;
}

function parseSourceRegistry(
    value: unknown,
    path: string,
    ctx: ValidationContext,
): ParsedSourceRegistry {
    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return {
            raw: undefined,
            metadata: new Map<string, SourceMetadata>(),
            registry: undefined,
        };
    }

    const start = ctx.count;
    const entries: Array<[string, SourceMetadata]> = [];
    const metadata = new Map<string, SourceMetadata>();

    for (const sourceId of Object.getOwnPropertyNames(value)) {
        const pathToSource = sourcePath(path, sourceId);

        if (!isNonEmptyString(sourceId)) {
            ctx.add(pathToSource, "Source IDs must be non-empty strings.");
        }

        const parsedMetadata = parseSourceMetadata(
            value[sourceId],
            pathToSource,
            ctx,
        );

        if (isNonEmptyString(sourceId) && parsedMetadata !== undefined) {
            entries.push([sourceId, parsedMetadata]);
            metadata.set(sourceId, parsedMetadata);
        }
    }

    return {
        raw: value,
        metadata,
        registry:
            ctx.count === start
                ? Object.fromEntries(entries)
                : undefined,
    };
}

function parseSourceProvenance(
    value: Record<string, unknown>,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): SourcedProvenance | undefined {
    const sourceId = readRequiredString(value, "sourceId", path, ctx, true);

    if (sourceId === undefined) {
        return undefined;
    }

    if (sources.raw === undefined) {
        ctx.add(
            fieldPath(path, "sourceId"),
            "cannot be resolved because this crane's source registry is invalid.",
        );
        return undefined;
    }

    if (!Object.hasOwn(sources.raw, sourceId)) {
        ctx.add(
            fieldPath(path, "sourceId"),
            "must name an own source in this crane's source registry.",
        );
        return undefined;
    }

    if (!sources.metadata.has(sourceId)) {
        ctx.add(
            fieldPath(path, "sourceId"),
            "names a source whose metadata is invalid.",
        );
        return undefined;
    }

    return { kind: "source", sourceId };
}

function parseIndicativeProvenance(
    value: Record<string, unknown>,
    path: string,
    ctx: ValidationContext,
): IndicativeProvenance | undefined {
    const basis = readRequiredString(value, "basis", path, ctx, true);

    if (basis === undefined) {
        return undefined;
    }

    return { kind: "indicative", basis };
}

interface NumericEnvelope {
    readonly value: number;
    readonly provenance: SourcedProvenance | IndicativeProvenance;
}

function parseNumericEnvelope(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): NumericEnvelope | undefined {
    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object with value and provenance.");
        return undefined;
    }

    const numeric = readRequiredPositiveNumber(value, "value", path, ctx);
    const provenanceField = readRequiredField(value, "provenance", path, ctx);

    if (!provenanceField.found) {
        return undefined;
    }

    if (!isRecord(provenanceField.value)) {
        ctx.add(fieldPath(path, "provenance"), "must be a non-null object.");
        return undefined;
    }

    const provenancePath = fieldPath(path, "provenance");
    const kind = readRequiredString(
        provenanceField.value,
        "kind",
        provenancePath,
        ctx,
        true,
    );

    if (kind === undefined) {
        return undefined;
    }

    let provenance: SourcedProvenance | IndicativeProvenance | undefined;

    if (kind === "source") {
        provenance = parseSourceProvenance(
            provenanceField.value,
            provenancePath,
            ctx,
            sources,
        );
    } else if (kind === "indicative") {
        provenance = parseIndicativeProvenance(
            provenanceField.value,
            provenancePath,
            ctx,
        );
    } else {
        ctx.add(
            fieldPath(provenancePath, "kind"),
            'must be "source" or "indicative".',
        );
        return undefined;
    }

    if (numeric === undefined || provenance === undefined) {
        return undefined;
    }

    return { value: numeric, provenance };
}

function parseSourcedNumber(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): SourcedNumber | undefined {
    const envelope = parseNumericEnvelope(value, path, ctx, sources);

    if (envelope === undefined) {
        return undefined;
    }

    if (envelope.provenance.kind !== "source") {
        ctx.add(
            fieldPath(fieldPath(path, "provenance"), "kind"),
            'must be "source" for this field.',
        );
        return undefined;
    }

    return {
        value: envelope.value,
        provenance: envelope.provenance,
    };
}

function parseProvenancedNumber(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): ProvenancedNumber | undefined {
    const envelope = parseNumericEnvelope(value, path, ctx, sources);

    if (envelope === undefined) {
        return undefined;
    }

    if (envelope.provenance.kind === "source") {
        return {
            value: envelope.value,
            provenance: envelope.provenance,
        };
    }

    return {
        value: envelope.value,
        provenance: envelope.provenance,
    };
}

function parseNotStated(
    value: Record<string, unknown>,
    path: string,
    ctx: ValidationContext,
): NotStated | undefined {
    const start = ctx.count;
    const kind = readRequiredString(value, "kind", path, ctx, true);

    if (kind !== undefined && kind !== "notStated") {
        ctx.add(fieldPath(path, "kind"), 'must be "notStated".');
    }

    const reason = readRequiredString(value, "reason", path, ctx, true);

    if (Object.hasOwn(value, "value")) {
        ctx.add(
            fieldPath(path, "value"),
            "must not be present on a notStated representation.",
        );
    }

    if (Object.hasOwn(value, "provenance")) {
        ctx.add(
            fieldPath(path, "provenance"),
            "must not be present on a notStated representation.",
        );
    }

    if (ctx.count > start) {
        return undefined;
    }

    if (kind !== "notStated" || reason === undefined) {
        return undefined;
    }

    return { kind: "notStated", reason };
}

function isNotStatedValue(
    value: ErectionComponent | NotStated,
): value is NotStated {
    return "kind" in value && value.kind === "notStated";
}

function isRawNotStated(
    value: unknown,
): value is Record<string, unknown> & { readonly kind: "notStated" } {
    return (
        isRecord(value) &&
        Object.hasOwn(value, "kind") &&
        value.kind === "notStated"
    );
}

function parseCatalogueNumber(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): CatalogueNumber | undefined {
    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return undefined;
    }

    if (Object.hasOwn(value, "kind") && value.kind === "notStated") {
        return parseNotStated(value, path, ctx);
    }

    return parseProvenancedNumber(value, path, ctx, sources);
}

function parseErectionComponent(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): ErectionComponent | undefined {
    const start = ctx.count;

    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return undefined;
    }

    const name = readRequiredString(value, "name", path, ctx, true);
    const massT = parseRequiredField(
        value,
        "massT",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseProvenancedNumber(fieldValue, pathToValue, ctx, sources),
    );
    const note = readOptionalString(value, "note", path, ctx);

    if (ctx.count > start) {
        return undefined;
    }

    if (name === undefined || massT === undefined) {
        return undefined;
    }

    return {
        name,
        massT,
        ...(note === undefined ? {} : { note }),
    };
}

function parseCombinedTransportPackage(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
): CombinedTransportPackage | undefined {
    const start = ctx.count;

    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return undefined;
    }

    const name = readRequiredString(value, "name", path, ctx, true);
    const massT = parseRequiredField(
        value,
        "massT",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseProvenancedNumber(fieldValue, pathToValue, ctx, sources),
    );
    const note = readOptionalString(value, "note", path, ctx);

    if (ctx.count > start) {
        return undefined;
    }

    if (name === undefined || massT === undefined) {
        return undefined;
    }

    return {
        name,
        massT,
        ...(note === undefined ? {} : { note }),
    };
}

function parseTipLoadTable(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
    maxJibM: number | undefined,
    maxCapacityT: number | undefined,
): ParsedList<TipLoadEntry> | undefined {
    if (!Array.isArray(value)) {
        ctx.add(path, "must be an array.");
        return undefined;
    }

    if (value.length === 0) {
        ctx.add(path, "must contain at least one tip-load entry.");
        return { entries: [], complete: false };
    }

    const entries: TipLoadEntry[] = [];

    for (let index = 0; index < value.length; index += 1) {
        const pathToEntry = indexPath(path, index);
        const item = value[index];

        if (!isRecord(item)) {
            ctx.add(pathToEntry, "must be a non-null object.");
            continue;
        }

        const jibM = parseRequiredField(
            item,
            "jibM",
            pathToEntry,
            ctx,
            (fieldValue, pathToValue) =>
                parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
        );
        const tipT = parseRequiredField(
            item,
            "tipT",
            pathToEntry,
            ctx,
            (fieldValue, pathToValue) =>
                parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
        );

        if (jibM !== undefined && maxJibM !== undefined && jibM.value > maxJibM) {
            ctx.add(
                fieldPath(pathToEntry, "jibM"),
                "must not exceed the crane's maximum jib length.",
            );
        }

        if (
            tipT !== undefined &&
            maxCapacityT !== undefined &&
            tipT.value > maxCapacityT
        ) {
            ctx.add(
                fieldPath(pathToEntry, "tipT"),
                "must not exceed the crane's maximum capacity.",
            );
        }

        if (jibM !== undefined && tipT !== undefined) {
            entries.push({ jibM, tipT });
        }
    }

    const complete = entries.length === value.length;

    if (complete) {
        for (let index = 1; index < entries.length; index += 1) {
            const previous = entries[index - 1];
            const current = entries[index];

            if (previous === undefined || current === undefined) {
                continue;
            }

            if (current.jibM.value <= previous.jibM.value) {
                ctx.add(
                    fieldPath(indexPath(path, index), "jibM"),
                    "must be strictly greater than the previous jib length.",
                );
            }

            if (
                current.tipT.value >
                previous.tipT.value + MONOTONICITY_TOLERANCE
            ) {
                ctx.add(
                    fieldPath(indexPath(path, index), "tipT"),
                    "must not increase as the jib length increases.",
                );
            }
        }
    }

    return { entries, complete };
}

function parseLoadChart(
    value: unknown,
    path: string,
    ctx: ValidationContext,
    sources: SourceContext,
    maxJibM: number | undefined,
    maxCapacityT: number | undefined,
): ParsedList<LoadChartRow> | undefined {
    if (!Array.isArray(value)) {
        ctx.add(path, "must be an array.");
        return undefined;
    }

    if (value.length === 0) {
        ctx.add(path, "must contain at least one load-chart row.");
        return { entries: [], complete: false };
    }

    const rows: LoadChartRow[] = [];

    for (let index = 0; index < value.length; index += 1) {
        const pathToRow = indexPath(path, index);
        const row = value[index];

        if (!isRecord(row)) {
            ctx.add(pathToRow, "must be a non-null object.");
            continue;
        }

        const jibM = parseRequiredField(
            row,
            "jibM",
            pathToRow,
            ctx,
            (fieldValue, pathToValue) =>
                parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
        );
        const minRadiusM = parseRequiredField(
            row,
            "minRadiusM",
            pathToRow,
            ctx,
            (fieldValue, pathToValue) =>
                parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
        );

        if (jibM !== undefined && maxJibM !== undefined && jibM.value > maxJibM) {
            ctx.add(
                fieldPath(pathToRow, "jibM"),
                "must not exceed the crane's maximum jib length.",
            );
        }

        const pointsField = readRequiredField(row, "points", pathToRow, ctx);
        const pathToPoints = fieldPath(pathToRow, "points");

        if (!pointsField.found) {
            continue;
        }

        if (!Array.isArray(pointsField.value)) {
            ctx.add(pathToPoints, "must be an array.");
            continue;
        }

        if (pointsField.value.length === 0) {
            ctx.add(pathToPoints, "must contain at least one chart point.");
            continue;
        }

        const points: LoadChartPoint[] = [];

        for (
            let pointIndex = 0;
            pointIndex < pointsField.value.length;
            pointIndex += 1
        ) {
            const pathToPoint = indexPath(pathToPoints, pointIndex);
            const point = pointsField.value[pointIndex];

            if (!isRecord(point)) {
                ctx.add(pathToPoint, "must be a non-null object.");
                continue;
            }

            const radiusM = parseRequiredField(
                point,
                "radiusM",
                pathToPoint,
                ctx,
                (fieldValue, pathToValue) =>
                    parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
            );
            const capacityT = parseRequiredField(
                point,
                "capacityT",
                pathToPoint,
                ctx,
                (fieldValue, pathToValue) =>
                    parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
            );

            if (
                radiusM !== undefined &&
                jibM !== undefined &&
                radiusM.value > jibM.value
            ) {
                ctx.add(
                    fieldPath(pathToPoint, "radiusM"),
                    "must not exceed the row's jib length.",
                );
            }

            if (
                capacityT !== undefined &&
                maxCapacityT !== undefined &&
                capacityT.value > maxCapacityT
            ) {
                ctx.add(
                    fieldPath(pathToPoint, "capacityT"),
                    "must not exceed the crane's maximum capacity.",
                );
            }

            if (radiusM !== undefined && capacityT !== undefined) {
                points.push({ radiusM, capacityT });
            }
        }

        const rowComplete =
            jibM !== undefined &&
            minRadiusM !== undefined &&
            points.length === pointsField.value.length;

        if (!rowComplete) {
            continue;
        }

        if (jibM !== undefined && minRadiusM !== undefined) {
            if (minRadiusM.value > jibM.value) {
                ctx.add(
                    fieldPath(pathToRow, "minRadiusM"),
                    "must not exceed the row's jib length.",
                );
            }

            const firstPoint = points[0];

            if (
                firstPoint !== undefined &&
                minRadiusM.value > firstPoint.radiusM.value
            ) {
                ctx.add(
                    fieldPath(pathToRow, "minRadiusM"),
                    "must not exceed the first chart point's radius.",
                );
            }
        }

        for (let pointIndex = 1; pointIndex < points.length; pointIndex += 1) {
            const previous = points[pointIndex - 1];
            const current = points[pointIndex];

            if (previous === undefined || current === undefined) {
                continue;
            }

            if (current.radiusM.value <= previous.radiusM.value) {
                ctx.add(
                    fieldPath(
                        indexPath(pathToPoints, pointIndex),
                        "radiusM",
                    ),
                    "must be strictly greater than the previous radius.",
                );
            }

            if (
                current.capacityT.value >
                previous.capacityT.value + MONOTONICITY_TOLERANCE
            ) {
                ctx.add(
                    fieldPath(
                        indexPath(pathToPoints, pointIndex),
                        "capacityT",
                    ),
                    "must not increase as the radius increases.",
                );
            }
        }

        rows.push({ jibM, minRadiusM, points });
    }

    const complete = rows.length === value.length;

    if (complete) {
        for (let index = 1; index < rows.length; index += 1) {
            const previous = rows[index - 1];
            const current = rows[index];

            if (previous === undefined || current === undefined) {
                continue;
            }

            if (current.jibM.value <= previous.jibM.value) {
                ctx.add(
                    fieldPath(indexPath(path, index), "jibM"),
                    "must be strictly greater than the previous chart row's jib length.",
                );
            }
        }
    }

    return { entries: rows, complete };
}

function validateEntry(
    value: unknown,
    index: number,
    ctx: ValidationContext,
    idRecords: IdRecord[],
    identities: EntryIdentity[],
): CraneCatalogueEntry | undefined {
    const path = indexPath("cranes", index);
    const start = ctx.count;

    if (!isRecord(value)) {
        ctx.add(path, "must be a non-null object.");
        return undefined;
    }

    const id = readRequiredString(value, "id", path, ctx, true);

    if (id !== undefined) {
        idRecords.push({ index, id });
    }

    const name = readRequiredString(value, "name", path, ctx, true);
    const standardField = readRequiredField(value, "standard", path, ctx);
    let standard: string | NotStated | undefined;
    let standardIsNotStated = false;

    if (standardField.found) {
        const pathToStandard = fieldPath(path, "standard");

        if (isRawNotStated(standardField.value)) {
            standardIsNotStated = true;
            standard = parseNotStated(
                standardField.value,
                pathToStandard,
                ctx,
            );
        } else if (typeof standardField.value !== "string") {
            ctx.add(pathToStandard, "must be a string.");
        } else if (standardField.value.trim().length === 0) {
            ctx.add(pathToStandard, "must be a non-empty string.");
        } else {
            standard = standardField.value;
        }
    }

    const sourcesField = readRequiredField(value, "sources", path, ctx);
    const sources =
        sourcesField.found
            ? parseSourceRegistry(
                  sourcesField.value,
                  fieldPath(path, "sources"),
                  ctx,
              )
            : EMPTY_SOURCES;

    const maxCapacityT = parseRequiredField(
        value,
        "maxCapacityT",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
    );
    const maxJibLengthM = parseRequiredField(
        value,
        "maxJibLengthM",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseSourcedNumber(fieldValue, pathToValue, ctx, sources),
    );
    const defaultJibM = parseRequiredField(
        value,
        "defaultJibM",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseProvenancedNumber(fieldValue, pathToValue, ctx, sources),
    );

    if (
        defaultJibM !== undefined &&
        maxJibLengthM !== undefined &&
        defaultJibM.value > maxJibLengthM.value
    ) {
        ctx.add(
            fieldPath(path, "defaultJibM"),
            "must not exceed the crane's maximum jib length.",
        );
    }

    const tipTable = parseRequiredField(
        value,
        "tipLoadByJib",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseTipLoadTable(
                fieldValue,
                pathToValue,
                ctx,
                sources,
                maxJibLengthM?.value,
                maxCapacityT?.value,
            ),
    );
    const loadChart = parseRequiredField(
        value,
        "loadChart",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseLoadChart(
                fieldValue,
                pathToValue,
                ctx,
                sources,
                maxJibLengthM?.value,
                maxCapacityT?.value,
            ),
    );

    const dimensionsField = readRequiredField(value, "dimensions", path, ctx);
    let dimensions: CraneDimensions | undefined;

    if (dimensionsField.found) {
        const pathToDimensions = fieldPath(path, "dimensions");

        if (!isRecord(dimensionsField.value)) {
            ctx.add(pathToDimensions, "must be a non-null object.");
        } else {
            const mastWidthM = parseRequiredField(
                dimensionsField.value,
                "mastWidthM",
                pathToDimensions,
                ctx,
                (fieldValue, pathToValue) =>
                    parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
            );
            const counterJibLengthM = parseRequiredField(
                dimensionsField.value,
                "counterJibLengthM",
                pathToDimensions,
                ctx,
                (fieldValue, pathToValue) =>
                    parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
            );
            const baseWidthM = parseRequiredField(
                dimensionsField.value,
                "baseWidthM",
                pathToDimensions,
                ctx,
                (fieldValue, pathToValue) =>
                    parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
            );
            const counterJibRadiusM = parseRequiredField(
                dimensionsField.value,
                "counterJibRadiusM",
                pathToDimensions,
                ctx,
                (fieldValue, pathToValue) =>
                    parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
            );

            if (
                mastWidthM !== undefined &&
                counterJibLengthM !== undefined &&
                baseWidthM !== undefined &&
                counterJibRadiusM !== undefined
            ) {
                dimensions = {
                    mastWidthM,
                    counterJibLengthM,
                    baseWidthM,
                    counterJibRadiusM,
                };
            }
        }
    }

    const heightUnderHookM = parseRequiredField(
        value,
        "heightUnderHookM",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
    );
    let heightUnderHookByJibM: HeightUnderHookByJibRange[] | undefined;
    if (Object.hasOwn(value, "heightUnderHookByJibM") && value.heightUnderHookByJibM !== undefined) {
        const pathToRanges = fieldPath(path, "heightUnderHookByJibM");
        if (!Array.isArray(value.heightUnderHookByJibM)) {
            ctx.add(pathToRanges, "must be an array when present.");
        } else if (value.heightUnderHookByJibM.length === 0) {
            ctx.add(pathToRanges, "must contain at least one range when present.");
        } else {
            const ranges: HeightUnderHookByJibRange[] = [];
            for (let rangeIndex = 0; rangeIndex < value.heightUnderHookByJibM.length; rangeIndex += 1) {
                const pathToRange = indexPath(pathToRanges, rangeIndex);
                const item = value.heightUnderHookByJibM[rangeIndex];
                if (!isRecord(item)) { ctx.add(pathToRange, "must be a non-null object."); continue; }
                const minJibM = readRequiredPositiveNumber(item, "minJibM", pathToRange, ctx);
                const maxJibM = readRequiredPositiveNumber(item, "maxJibM", pathToRange, ctx);
                const rangeHeight = parseRequiredField(item, "heightUnderHookM", pathToRange, ctx, (fieldValue, pathToValue) => parseSourcedNumber(fieldValue, pathToValue, ctx, sources));
                if (minJibM !== undefined && maxJibM !== undefined && minJibM > maxJibM) {
                    ctx.add(fieldPath(pathToRange, "minJibM"), "must not exceed maxJibM.");
                }
                if (minJibM !== undefined && maxJibM !== undefined && rangeHeight !== undefined) {
                    ranges.push({ minJibM, maxJibM, heightUnderHookM: rangeHeight });
                }
            }
            if (ranges.length === value.heightUnderHookByJibM.length) {
                for (let rangeIndex = 1; rangeIndex < ranges.length; rangeIndex += 1) {
                    const previous = ranges[rangeIndex - 1];
                    const current = ranges[rangeIndex];
                    if (previous !== undefined && current !== undefined && current.minJibM <= previous.maxJibM) {
                        ctx.add(fieldPath(indexPath(pathToRanges, rangeIndex), "minJibM"), "must be greater than the previous range's maxJibM.");
                    }
                }
                heightUnderHookByJibM = ranges;
            }
        }
    }
    const freestandingHeightM = parseRequiredField(
        value,
        "freestandingHeightM",
        path,
        ctx,
        (fieldValue, pathToValue) =>
            parseCatalogueNumber(fieldValue, pathToValue, ctx, sources),
    );

    const craneTypeValue = readRequiredString(
        value,
        "craneType",
        path,
        ctx,
        true,
    );
    let craneType: CraneType | undefined;

    if (craneTypeValue !== undefined) {
        if (
            craneTypeValue === "trolley-jib" ||
            craneTypeValue === "luffing-jib"
        ) {
            craneType = craneTypeValue;
        } else {
            ctx.add(
                fieldPath(path, "craneType"),
                'must be "trolley-jib" or "luffing-jib".',
            );
        }
    }

    const modelId = readRequiredString(value, "modelId", path, ctx, true);
    const modelName = readRequiredString(value, "modelName", path, ctx, true);
    const configuration = readRequiredString(
        value,
        "configuration",
        path,
        ctx,
        true,
    );
    const hasIssue33Provenance = validateIssueCommentProvenance(
        modelId,
        sources,
        fieldPath(path, "sources"),
        ctx,
    );

    if (standardIsNotStated && !hasIssue33Provenance) {
        ctx.add(
            fieldPath(path, "standard"),
            `notStated is permitted only for the Issue #33 Potain models ${POTAIN_MC_85A_ID} and ${POTAIN_MCI85_AB_ID}. The entry must also carry the exact Issue #33 source provenance.`,
        );
    }

    if (
        id !== undefined &&
        modelId !== undefined &&
        modelName !== undefined &&
        configuration !== undefined &&
        craneType !== undefined
    ) {
        identities.push({
            index,
            id,
            modelId,
            modelName,
            configuration,
            craneType,
        });
    }

    const heaviestField = readRequiredField(
        value,
        "heaviestErectionComponent",
        path,
        ctx,
    );
    let heaviest: ErectionComponent | NotStated | undefined;

    if (heaviestField.found) {
        const pathToHeaviest = fieldPath(
            path,
            "heaviestErectionComponent",
        );
        const heaviestValue = heaviestField.value;

        if (isRawNotStated(heaviestValue)) {
            heaviest = parseNotStated(heaviestValue, pathToHeaviest, ctx);

            if (
                craneType === "trolley-jib" &&
                !hasIssue33Provenance
            ) {
                ctx.add(
                    pathToHeaviest,
                    "must not be notStated for a trolley-jib crane.",
                );
            } else if (
                craneType === "luffing-jib" &&
                modelId !== JASO_MODEL_ID
            ) {
                ctx.add(
                    pathToHeaviest,
                    `notStated is permitted only for the JASO model ${JASO_MODEL_ID}.`,
                );
            }
        } else {
            heaviest = parseErectionComponent(
                heaviestValue,
                pathToHeaviest,
                ctx,
                sources,
            );
        }
    }

    let combinedTransportPackage: CombinedTransportPackage | undefined;

    if (
        Object.hasOwn(value, "combinedTransportPackage") &&
        value.combinedTransportPackage !== undefined
    ) {
        combinedTransportPackage = parseCombinedTransportPackage(
            value.combinedTransportPackage,
            fieldPath(path, "combinedTransportPackage"),
            ctx,
            sources,
        );
    }

    if (
        tipTable?.complete === true &&
        loadChart?.complete === true
    ) {
        const tipJibs = new Set(
            tipTable.entries.map((entry) => entry.jibM.value),
        );
        const chartJibs = new Set(
            loadChart.entries.map((row) => row.jibM.value),
        );

        for (let rowIndex = 0; rowIndex < loadChart.entries.length; rowIndex += 1) {
            const row = loadChart.entries[rowIndex];

            if (row !== undefined && !tipJibs.has(row.jibM.value)) {
                ctx.add(
                    fieldPath(
                        indexPath(
                            fieldPath(path, "loadChart"),
                            rowIndex,
                        ),
                        "jibM",
                    ),
                    "does not match a published tip-load configuration.",
                );
            }
        }

        for (
            let tipIndex = 0;
            tipIndex < tipTable.entries.length;
            tipIndex += 1
        ) {
            const tipEntry = tipTable.entries[tipIndex];

            if (tipEntry === undefined) {
                continue;
            }

            if (!chartJibs.has(tipEntry.jibM.value)) {
                ctx.add(
                    fieldPath(
                        indexPath(
                            fieldPath(path, "tipLoadByJib"),
                            tipIndex,
                        ),
                        "jibM",
                    ),
                    "has no corresponding load-chart row.",
                );
                continue;
            }

            const rowIndex = loadChart.entries.findIndex(
                (row) => row.jibM.value === tipEntry.jibM.value,
            );
            const row = loadChart.entries[rowIndex];

            if (row === undefined) {
                continue;
            }

            const jibTip = findJibTipPoint(row);

            if (jibTip === undefined) {
                // The contract allows a chart row to stop before its physical
                // jib tip. Compare only a published point at the actual tip;
                // never interpolate or extrapolate.
                continue;
            }

            if (
                tipEntry.tipT.value === jibTip.point.capacityT.value ||
                isDocumentedTipChartEndpointException(
                    id,
                    modelId,
                    tipEntry,
                    jibTip.point,
                    sources,
                )
            ) {
                continue;
            }

            ctx.add(
                fieldPath(
                    indexPath(
                        fieldPath(path, "tipLoadByJib"),
                        tipIndex,
                    ),
                    "tipT",
                ),
                `must equal the published chart endpoint capacity of ${jibTip.point.capacityT.value} t at the ${row.jibM.value} m jib tip (loadChart[${rowIndex}].points[${jibTip.pointIndex}]); found ${tipEntry.tipT.value} t.`,
            );
        }
    }

    if (loadChart?.complete === true && maxJibLengthM !== undefined) {
        const longestJibM = longestChartJibM(loadChart);

        if (
            longestJibM !== undefined &&
            maxJibLengthM.value !== longestJibM
        ) {
            ctx.add(
                fieldPath(path, "maxJibLengthM"),
                `must equal the longest published load-chart jib length of ${longestJibM} m; found ${maxJibLengthM.value} m.`,
            );
        }
    }

    if (
        loadChart?.complete === true &&
        defaultJibM !== undefined &&
        !loadChart.entries.some(
            (row) => row.jibM.value === defaultJibM.value,
        )
    ) {
        ctx.add(
            fieldPath(path, "defaultJibM"),
            "must match a published load-chart configuration.",
        );
    }

    if (ctx.count > start) {
        return undefined;
    }

    if (
        id === undefined ||
        name === undefined ||
        standard === undefined ||
        sources.registry === undefined ||
        maxCapacityT === undefined ||
        maxJibLengthM === undefined ||
        defaultJibM === undefined ||
        tipTable === undefined ||
        !tipTable.complete ||
        loadChart === undefined ||
        !loadChart.complete ||
        dimensions === undefined ||
        heightUnderHookM === undefined ||
        freestandingHeightM === undefined ||
        craneType === undefined ||
        modelId === undefined ||
        modelName === undefined ||
        configuration === undefined ||
        heaviest === undefined
    ) {
        ctx.add(path, "Catalogue entry is incomplete.");
        return undefined;
    }

    const base: CraneCatalogueEntryBase = {
        id,
        name,
        standard,
        sources: sources.registry,
        maxCapacityT,
        maxJibLengthM,
        defaultJibM,
        tipLoadByJib: tipTable.entries,
        loadChart: loadChart.entries,
        dimensions,
        heightUnderHookM,
        ...(heightUnderHookByJibM === undefined ? {} : { heightUnderHookByJibM }),
        freestandingHeightM,
        modelId,
        modelName,
        configuration,
        ...(combinedTransportPackage === undefined
            ? {}
            : { combinedTransportPackage }),
    };

    if (craneType === "trolley-jib") {
        if (
            isNotStatedValue(heaviest) &&
            !hasIssue33Provenance
        ) {
            ctx.add(
                fieldPath(path, "heaviestErectionComponent"),
                "must not be notStated for a trolley-jib crane.",
            );
            return undefined;
        }

        return {
            ...base,
            craneType: "trolley-jib",
            heaviestErectionComponent: heaviest,
        };
    }

    return {
        ...base,
        craneType: "luffing-jib",
        heaviestErectionComponent: heaviest,
    };
}

function validateModelGroups(
    identities: readonly EntryIdentity[],
    ctx: ValidationContext,
): void {
    const groups = new Map<string, EntryIdentity[]>();

    for (const identity of identities) {
        const group = groups.get(identity.modelId);

        if (group === undefined) {
            groups.set(identity.modelId, [identity]);
        } else {
            group.push(identity);
        }
    }

    for (const group of groups.values()) {
        const first = group[0];

        if (first === undefined) {
            continue;
        }

        const configurations = new Set<string>();

        for (const entry of group) {
            if (entry.modelName !== first.modelName) {
                ctx.add(
                    fieldPath(indexPath("cranes", entry.index), "modelName"),
                    `must match the model name "${first.modelName}" used by this model group.`,
                );
            }

            if (entry.craneType !== first.craneType) {
                ctx.add(
                    fieldPath(indexPath("cranes", entry.index), "craneType"),
                    "must match the other configurations of the same model.",
                );
            }

            if (configurations.has(entry.configuration)) {
                ctx.add(
                    fieldPath(
                        indexPath("cranes", entry.index),
                        "configuration",
                    ),
                    `duplicates configuration "${entry.configuration}" in this model group.`,
                );
            } else {
                configurations.add(entry.configuration);
            }
        }
    }

    const jasoEntries = groups.get(JASO_MODEL_ID) ?? [];

    if (jasoEntries.length !== 2) {
        ctx.add(
            "cranes",
            `The documented JASO model ${JASO_MODEL_ID} must have exactly two configurations; found ${jasoEntries.length}.`,
        );
    }

    const jasoConfigurations = new Set(
        jasoEntries.map((entry) => entry.configuration),
    );

    if (jasoEntries.length > 0) {
        for (const expectedConfiguration of JASO_CONFIGURATIONS) {
            if (!jasoConfigurations.has(expectedConfiguration)) {
                ctx.add(
                    "cranes",
                    `The documented JASO model ${JASO_MODEL_ID} must retain configuration "${expectedConfiguration}".`,
                );
            }
        }
    }

    for (const entry of jasoEntries) {
        if (entry.craneType !== "luffing-jib") {
            ctx.add(
                fieldPath(indexPath("cranes", entry.index), "craneType"),
                `must be "luffing-jib" for the documented JASO model.`,
            );
        }
    }
}

export function validateCatalogue(input: unknown): CatalogueValidationResult {
    const ctx = new ValidationContext();

    if (!isRecord(input)) {
        ctx.add("$", "must be a non-null object and not an array.");
        return { ok: false, errors: ctx.errors };
    }

    const schemaVersionField = readRequiredField(
        input,
        "schemaVersion",
        "",
        ctx,
    );

    if (schemaVersionField.found && schemaVersionField.value !== 1) {
        ctx.add(
            "schemaVersion",
            "must be exactly 1; no other schema version is supported.",
        );
    }

    const defaultCraneId = readRequiredString(
        input,
        "defaultCraneId",
        "",
        ctx,
        true,
    );
    const cranesField = readRequiredField(input, "cranes", "", ctx);
    const cranes: CraneCatalogueEntry[] = [];
    const idRecords: IdRecord[] = [];
    const identities: EntryIdentity[] = [];
    let craneInputCount: number | undefined;

    if (!cranesField.found) {
        // The missing-field error is already recorded.
    } else if (!Array.isArray(cranesField.value)) {
        ctx.add("cranes", "must be an array.");
    } else {
        craneInputCount = cranesField.value.length;

        if (
            cranesField.value.length < MIN_ENTRY_COUNT ||
            cranesField.value.length > MAX_ENTRY_COUNT
        ) {
            ctx.add(
                "cranes",
                `must contain between ${MIN_ENTRY_COUNT} and ${MAX_ENTRY_COUNT} entries; found ${cranesField.value.length}.`,
            );
        }

        for (let index = 0; index < cranesField.value.length; index += 1) {
            const entry = validateEntry(
                cranesField.value[index],
                index,
                ctx,
                idRecords,
                identities,
            );

            if (entry !== undefined) {
                cranes.push(entry);
            }
        }

        const seenIds = new Map<string, number>();

        for (const idRecord of idRecords) {
            const firstIndex = seenIds.get(idRecord.id);

            if (firstIndex === undefined) {
                seenIds.set(idRecord.id, idRecord.index);
            } else {
                ctx.add(
                    fieldPath(indexPath("cranes", idRecord.index), "id"),
                    `duplicates crane id "${idRecord.id}" first used at cranes[${firstIndex}].`,
                );
            }
        }

        if (defaultCraneId !== undefined) {
            if (!seenIds.has(defaultCraneId)) {
                ctx.add(
                    "defaultCraneId",
                    "does not identify a catalogue crane.",
                );
            }

            if (defaultCraneId !== MCT_88_ID) {
                ctx.add(
                    "defaultCraneId",
                    `must be "${MCT_88_ID}".`,
                );
            }
        }

        const firstIdRecord = idRecords.find(
            (idRecord) => idRecord.index === 0,
        );

        if (
            firstIdRecord !== undefined &&
            firstIdRecord.id !== MCT_88_ID
        ) {
            ctx.add(
                "cranes[0].id",
                `must be "${MCT_88_ID}" as the first catalogue entry.`,
            );
        }

        if (identities.length === cranesField.value.length) {
            validateModelGroups(identities, ctx);
        }
    }

    if (ctx.count > 0) {
        return { ok: false, errors: ctx.errors };
    }

    if (defaultCraneId === undefined) {
        return {
            ok: false,
            errors: [
                {
                    path: "defaultCraneId",
                    message: "is required.",
                },
            ],
        };
    }

    if (craneInputCount === undefined) {
        return {
            ok: false,
            errors: [
                {
                    path: "cranes",
                    message: "must be an array.",
                },
            ],
        };
    }

    if (cranes.length !== craneInputCount) {
        return {
            ok: false,
            errors: [
                {
                    path: "cranes",
                    message:
                        "contains entries that could not be validated into the catalogue.",
                },
            ],
        };
    }

    return {
        ok: true,
        catalogue: {
            schemaVersion: 1,
            defaultCraneId,
            cranes,
        },
    };
}

/**
 * Loads and validates the bundled schema-v1 tower crane catalogue.
 *
 * The catalogue JSON is a static module import, so this loader works in Vite
 * and browser builds without Node filesystem access. Each call delegates to
 * `validateCatalogue`, which reconstructs a fresh validated object graph; the
 * imported JSON is never returned directly and no cache or mutable global state
 * is shared between calls. When validation fails, the structured errors are
 * returned and no catalogue is exposed.
 */
export function loadTowerCatalogue(): CatalogueValidationResult {
    return validateCatalogue(catalogueData);
}
