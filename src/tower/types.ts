/**
 * Source metadata attached to a manufacturer-document source.
 *
 * `document` and `page` identify the manufacturer document. The remaining
 * fields are optional metadata recorded by the catalogue.
 */
export interface DocumentSourceMetadata {
    readonly document: string;
    readonly page: number;
    readonly section?: string;
    readonly url?: string;
    readonly note?: string;
}

/**
 * Source metadata attached to a provenance statement supplied in a GitHub
 * issue comment rather than a manufacturer PDF page.
 *
 * `attribution` records the exact provenance wording supplied by the comment.
 * This variant deliberately has no `document` or `page` fields so that an
 * issue comment never masquerades as a PDF page.
 */
export interface IssueCommentSourceMetadata {
    readonly kind: "issueComment";
    readonly issue: number;
    readonly commentId: number;
    readonly attribution: string;
    readonly section?: string;
    readonly url?: string;
    readonly note?: string;
}

export type SourceMetadata =
    | DocumentSourceMetadata
    | IssueCommentSourceMetadata;

export type CraneSourceId = string;

/**
 * Per-crane source registry keyed by an open source-ID vocabulary. T1-B must
 * reject empty IDs and inherited/prototype keys, validate metadata, require
 * referenced IDs to exist in the same crane's registry, and enforce any
 * documented mandatory registry entries.
 */
export type CraneSourceRegistry = Readonly<
    Record<CraneSourceId, SourceMetadata>
>;

/** A value taken directly from a cited catalogue source. */
export interface SourcedProvenance {
    readonly kind: "source";
    readonly sourceId: CraneSourceId;
}

/** A project assumption explicitly marked as indicative. */
export interface IndicativeProvenance {
    readonly kind: "indicative";
    readonly basis: string;
}

export type Provenance = SourcedProvenance | IndicativeProvenance;

/** A numeric value with sourced provenance. */
export interface SourcedNumber {
    readonly value: number;
    readonly provenance: SourcedProvenance;
}

/** A numeric value carrying an explicit indicative basis. */
export interface IndicativeNumber {
    readonly value: number;
    readonly provenance: IndicativeProvenance;
}

export type ProvenancedNumber = SourcedNumber | IndicativeNumber;

/**
 * Explicit representation of a value that the inspected source does not state.
 * It is deliberately distinct from a numeric value and must never be treated as
 * zero.
 */
export interface NotStated {
    readonly kind: "notStated";
    readonly reason: string;
}

export type CatalogueNumber = ProvenancedNumber | NotStated;

/**
 * Published tip-load and load-chart values are source-only because T2 treats
 * them as manufacturer chart data. Indicative values must not be substituted
 * for published capacity data.
 */
export interface TipLoadEntry {
    readonly jibM: SourcedNumber;
    readonly tipT: SourcedNumber;
}

export interface LoadChartPoint {
    readonly radiusM: SourcedNumber;
    readonly capacityT: SourcedNumber;
}

export interface LoadChartRow {
    readonly jibM: SourcedNumber;
    readonly minRadiusM: SourcedNumber;
    readonly points: readonly LoadChartPoint[];
}

export interface HeightUnderHookByJibRange {
    readonly minJibM: number;
    readonly maxJibM: number;
    readonly heightUnderHookM: SourcedNumber;
}

export interface CraneDimensions {
    readonly mastWidthM: CatalogueNumber;
    readonly counterJibLengthM: CatalogueNumber;
    readonly baseWidthM: CatalogueNumber;
    readonly counterJibRadiusM: CatalogueNumber;
}

export interface ErectionComponent {
    readonly name: string;
    readonly massT: ProvenancedNumber;
    readonly note?: string;
}

export interface CombinedTransportPackage {
    readonly name: string;
    readonly massT: ProvenancedNumber;
    readonly note?: string;
}

export type CraneId = string;
export type ModelId = string;
export type CraneType = "trolley-jib" | "luffing-jib";

export interface CraneCatalogueEntryBase {
    readonly id: CraneId;
    readonly name: string;
    readonly standard: string | NotStated;
    readonly sources: CraneSourceRegistry;
    readonly maxCapacityT: SourcedNumber;
    readonly maxJibLengthM: SourcedNumber;
    readonly defaultJibM: ProvenancedNumber;
    readonly tipLoadByJib: readonly TipLoadEntry[];
    readonly loadChart: readonly LoadChartRow[];
    readonly dimensions: CraneDimensions;
    readonly heightUnderHookM: CatalogueNumber;
    readonly heightUnderHookByJibM?: readonly HeightUnderHookByJibRange[];
    readonly freestandingHeightM: CatalogueNumber;
    readonly modelId: ModelId;
    readonly modelName: string;
    readonly configuration: string;
    readonly combinedTransportPackage?: CombinedTransportPackage;
}

/**
 * Trolley-jib entries normally carry a concrete heaviest erection component.
 * The validator permits `NotStated` only for the documented model-specific
 * exceptions: the Issue #33 Potain chart entries, whose issue comment does not
 * publish erection-component data.
 */
export interface TrolleyJibCraneEntry extends CraneCatalogueEntryBase {
    readonly craneType: "trolley-jib";
    readonly heaviestErectionComponent: ErectionComponent | NotStated;
}

/**
 * Luffing-jib entries structurally permit `NotStated` for the heaviest erection
 * component because the current JASO entries do not publish an individual
 * erection mass. This is not automatic runtime permission for every luffing
 * crane; the validator enforces the documented model-specific JASO exception.
 */
export interface LuffingJibCraneEntry extends CraneCatalogueEntryBase {
    readonly craneType: "luffing-jib";
    readonly heaviestErectionComponent: ErectionComponent | NotStated;
}

export type CraneCatalogueEntry = TrolleyJibCraneEntry | LuffingJibCraneEntry;

export interface TowerCraneCatalogue {
    readonly schemaVersion: 1;
    readonly defaultCraneId: CraneId;
    readonly cranes: readonly CraneCatalogueEntry[];
}
