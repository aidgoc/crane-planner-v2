/**
 * Source metadata attached to an individual catalogue source.
 *
 * `document` and `page` identify the manufacturer document. The remaining
 * fields are optional metadata recorded by the catalogue.
 */
export interface SourceMetadata {
    readonly document: string;
    readonly page: number;
    readonly section?: string;
    readonly url?: string;
    readonly note?: string;
}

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

/** A value entered or imported by the user, not sourced from a manufacturer document. */
export interface UserSuppliedProvenance {
    readonly kind: "user";
    readonly basis: string;
}

export type Provenance = SourcedProvenance | IndicativeProvenance | UserSuppliedProvenance;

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

/** A single radius/capacity point supplied by the user (no source registry required). */
export interface UserLoadChartPoint {
    readonly radiusM: number;
    readonly capacityT: number;
}

/** A load-chart row supplied by the user for a single jib configuration. */
export interface UserLoadChartRow {
    readonly jibM: number;
    readonly minRadiusM: number;
    readonly points: readonly UserLoadChartPoint[];
}

/** A crane defined entirely by a user-supplied load chart (not in the catalogue). */
export interface UserSuppliedCrane {
    readonly id: string;
    readonly name: string;
    readonly modelId: ModelId;
    readonly craneType: "trolley-jib";
    readonly loadChart: readonly UserLoadChartRow[];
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
    readonly standard: string;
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
 * Trolley-jib entries carry a concrete heaviest erection component. The
 * documented `notStated` exception applies only to the JASO luffing-jib model.
 */
export interface TrolleyJibCraneEntry extends CraneCatalogueEntryBase {
    readonly craneType: "trolley-jib";
    readonly heaviestErectionComponent: ErectionComponent;
}

/**
 * Luffing-jib entries structurally permit `NotStated` for the heaviest erection
 * component because the current JASO entries do not publish an individual
 * erection mass. This is not automatic runtime permission for every luffing
 * crane; T1-B must enforce the documented model-specific JASO exception.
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
