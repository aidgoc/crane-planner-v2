# T10 Tower Report — Sources, Assumptions and Limitations

> Planning aid, not a certified lift plan.

**Purpose:** Report-ready wording and technical integration reference for the DGOC Crane Planner v2 tower report.

**Reviewed against:** `2ba131cdcc2abcad3c5d2997382be2bcf8eb8e90`

**Review date:** 18 December 2026

Supporting documentation:

- [Tower manufacturer sources](SOURCES.md)
- [Tower crane catalogue](crane-catalogue.json)
- [Hand-worked validation calculations](validation-calculation.txt)
- [V2 architecture and T10 requirements](../../architecture.md)

Manufacturer document and page references follow the repository source register. Original manufacturer PDFs were not independently inspected during this review.

---

## Part 1 — Report-ready content

### 1.1 Scope

This assessment provides preliminary crane-capacity and site-clearance information for the selected crane configuration, entered lifting parameters and recorded site geometry.

Each result applies only to the identified check. The assessment does not establish overall lift feasibility, installation suitability or regulatory compliance.

### 1.2 Manufacturer sources

| Crane | Manufacturer document | Applicable load chart |
|---|---|---|
| Potain MCT 88 | `02D_FEM1001mt_MCT88_2006_40-21.pdf`, 2006, FEM 1.001-A3 | PDF p. 4, upper 5 t hook table |
| Potain MCT 85 F5 | `02D_FEM1001mt_MCT85F5_2026_05-0.pdf`, FEM 1.001-A3 | PDF p. 3, 5 t hook curves |
| JASO J438PA.2R — 213 ft TD | `J438PA.2R_EN-14439-C25_LB-FT_HT21201101.pdf`, 30/05/2025 | PDF p. 2, TD 35,300 lb chart |
| JASO J438PA.2R — 213 ft 2R | Same JASO document | PDF p. 2, 2R 39,700 lb chart |

Page references are 1-based PDF page indices.

The two JASO configurations are available as catalogue references. Their lifting capacity cannot be assessed using the current trolley-jib method.

The detailed field and page register is provided in Part 2.

### 1.3 Units and configuration

- Length, position, height and clearance: metres (m).
- Area: square metres (m²).
- Load and capacity: metric tonnes (t).
- Wind: kilometres per hour (km/h).
- Utilisation: percentage (%).
- Coordinates: X east, Y north, Z upwards.
- Plan view: north upwards, east to the right.

Site coordinates use the recorded site origin. DXF dimensions are converted to metres using the drawing units or an explicit unit override. Relevant conversion assumptions and import warnings must be retained.

The assessment applies to the selected working jib length. Both Potain models have published working jibs of 20, 25, 30, 35, 40, 45, 50 and 52 m (MCT 88 p. 4; MCT 85 F5 p. 3; see §1.2).

The 53.1 m dimension shown on the Potain overview drawings (p. 1 of each document in §1.2) is the overall tip length, not a working jib configuration.

The starting jib is **INDICATIVE**:

| Crane | Catalogue starting jib |
|---|---:|
| Potain MCT 88 | 30 m |
| Potain MCT 85 F5 | 30 m |
| JASO J438PA.2R TD and 2R | 213 ft ≈ 64.9224 m |

These are project selections, not manufacturer recommendations. Confirm the actual installed configuration.

### 1.4 Capacity methodology

The published base capacity is selected from the manufacturer chart row for the exact working jib length.

| Method | Assessment basis |
|---|---|
| Exact radius | Use the capacity at the requested published radius. |
| Next larger radius | Between chart points, use the capacity at the next larger published radius. |
| Documented plateau | Use the first chart point's capacity within the documented constant-capacity region. |

For the supported Potain models, the minimum published radius is 2.7 m (MCT 88 p. 4; MCT 85 F5 p. 3; see §1.2). The constant 5 t plateau extends from that minimum to the first published point. The first point itself is treated as an exact lookup.

No interpolation, extrapolation or inverse-radius approximation is used.

A valid assessment requires a supported crane type, a published jib configuration and a finite positive radius within the applicable chart coverage.

### 1.5 Load interpretation

Use the wording corresponding to the recorded assessment basis.

#### Load basis not recorded

The entered assessment mass is compared directly with the available crane capacity.

The load composition has not been recorded separately. Confirm whether the entered mass includes rigging, lifting attachments and hook block.

A capacity PASS does not establish that the complete suspended load has been assessed.

#### Payload only

The assessment mass represents the payload alone.

Rigging and hook-block masses are excluded. A capacity PASS applies only to the entered payload and does not establish the adequacy of the complete suspended load.

The excluded masses and the applicable manufacturer load-chart convention require separate confirmation.

#### Total suspended load

The assessment mass represents the combined mass of the payload, rigging and hook block.

Applicable lifting attachments must be included in the rigging accounting. Each component must be accounted for once. Components already included in an entered total must not be added again.

Confirm that the assessment mass is consistent with the applicable manufacturer's load-chart convention.

### 1.6 Capacity and utilisation

The published chart capacity is the base capacity before applying any simulated wind adjustment.

```text
Available capacity = Published base capacity × Wind factor

Utilisation (%) = Assessment load / Available capacity × 100
```

The capacity verdict uses unrounded numerical values.

| Result | Meaning |
|---|---|
| PASS | The assessment load does not exceed the available capacity. |
| FAIL | The assessment load exceeds the available capacity. |
| INVALID | An input, required source or derived value is invalid. |
| OUT_OF_RANGE | The requested radius is outside supported chart coverage. |
| UNSUPPORTED | The selected crane type cannot be assessed by the current method. |

Exact numerical equality between the assessment load and available capacity passes.

Displayed values are rounded for presentation. An apparent equality or displayed utilisation of 100% does not override the calculated verdict.

### 1.7 Wind assumption

**SIMULATED — INDICATIVE project assumption.**

| Effective wind | Factor applied to published capacity |
|---|---:|
| No applicable wind value | 1.0 |
| Below 20 km/h | 1.0 |
| At or above 20 km/h | 0.8 |

The adjustment is applied once, after selection of the published base capacity.

The threshold and factor are project assumptions. They are not manufacturer-certified wind limits or a verified application of EN 14439.

No simulated reduction does not establish that wind conditions are suitable for lifting.

Source: [Tower source register, §5](SOURCES.md) and [pick evaluation](../../src/tower/pick.ts).

### 1.8 Site and clearance limitations

The assessment uses recorded site geometry and a preliminary horizontal slew envelope.

Slew-dependent checks are `NOT_CHECKED` where the selected crane type or working jib configuration does not support the current slew-envelope assessment.

**Mast placement.** The mast reference point is checked against the plot boundary and building footprints. This does not establish the suitability of the complete foundation or installation footprint.

**Slew envelope.** The selected working jib and available counter-jib radius determine the preliminary outer envelope.

> INDICATIVE: slew radius uses the published jib length; jib-tip overhang beyond it is not included.

**Neighbour oversail.** The envelope is checked against recorded neighbouring footprints. Contact with a no-oversail footprint fails. Contact requiring permission or further investigation requires review. A geometric result does not grant permission.

**Power lines.** The recorded power-line position is treated as extending indefinitely north–south. The assessment compares horizontal clearance with the available requirement. Confirm the required distance with the electricity authority.

**Roads and no-go zones.** An envelope reaching or touching a recorded road corridor or circular no-go zone requires review.

**Plan representation.** The crane is schematic. Plan-view measurements are horizontal distances and do not establish three-dimensional clearance or a verified lifting trajectory.

Checks depend on the completeness and accuracy of the recorded features. An unrecorded hazard cannot be assumed absent from the actual site.

### 1.9 Height and tie-ins

**Height clearance: NOT_CHECKED.**

The assessment may identify buildings intersecting the horizontal slew envelope whose known heights exceed the stored catalogue height under hook.

This is an informational warning. It does not establish hook clearance, jib clearance, required vertical separation or tie-in requirements.

Height under hook must not be substituted for a freestanding-height limit.

For the MCT 85 F5, height under hook depends on jib length. The current catalogue stores the value associated with the shorter jib range. Refer to the configuration limitations in Part 2 before using this information.

No completed tie-in assessment is available.

### 1.10 Missing information and result interpretation

Values marked **INDICATIVE** are project assumptions, user-entered planning values or examples requiring confirmation.

**Not stated** indicates that the recorded manufacturer documentation does not supply the relevant value. Missing values must not be replaced with zero.

Combined transport-package masses are not individual erection-component masses. Manufacturer component-weight tables do not establish the actual erection sequence, lift radius or heaviest erection lift.

| Site-check result | Interpretation |
|---|---|
| PASS | The identified geometric or numerical condition is satisfied within the assessment method. |
| FAIL | The identified condition is violated. |
| REVIEW | Further engineering, site or permission review is required. |
| NOT_CHECKED | The check was not performed or could not be completed. |

A capacity PASS can coexist with failed, unresolved or unperformed site checks.

> Planning aid, not a certified lift plan.

---

## Part 2 — DGOC integration reference

### 2.1 Source conventions

The [catalogue](crane-catalogue.json) contains the runtime source registries. [SOURCES.md](SOURCES.md) provides the supporting documentation and discrepancy register.

A registry key is local to a crane entry. It is not the manufacturer document identifier.

Resolve each sourced field using its own crane:

```text
field.provenance.sourceId
    → crane.sources[sourceId]
    → document, page, section and relevant qualification
```

| Catalogue representation | Meaning | Suggested S7 source status |
|---|---|---|
| `provenance.kind === "source"` | Manufacturer-attributed numerical value | `SOURCED` |
| `provenance.kind === "indicative"` | Project assumption with `basis` | `INDICATIVE` |
| `kind === "notStated"` | Missing manufacturer value with `reason` | `NOT_STATED` |
| Unknown site information | No established value or source | `UNKNOWN` |

These S7 mappings are presentation guidance. The catalogue representation remains authoritative.

A calculated result must identify its calculation basis and relevant input sources. Do not present a simulated adjustment or a derived result as a directly published manufacturer value.

### 2.2 Manufacturer document register

The labels below are document references within this guide, not additional runtime registry keys.

| Reference | Manufacturer document | Edition or date | Standard |
|---|---|---|---|
| D1 | `02D_FEM1001mt_MCT88_2006_40-21.pdf` | 2006 | FEM 1.001-A3 |
| D2 | `02D_EN14439C25D25_MCT88_2009_36-14` | 2009 | EN 14439 C25-D25 |
| D3 | `02D_FEM1001mt_MCT85F5_2026_05-0.pdf` | 2026 reference/copyright | FEM 1.001-A3 |
| D4 | `J438PA.2R_EN-14439-C25_LB-FT_HT21201101.pdf` | 30/05/2025 | EN 14439 C25 / FEM 1005-C25 |

D4 has the recorded PDF metadata title `HT212.01.1.01`.

D2 is a separately documented verification reference, not the original MCT 88 transcription source.

The manufacturer PDFs were not independently inspected during this review. Document attribution and page references were reconciled against the V2 repository. Redistribution rights have not been established.

### 2.3 Catalogue identities

| Crane entry ID | Model ID | Catalogue configuration | Type |
|---|---|---|---|
| `potain-mct-88` | `potain-mct-88` | `52 m jib` | `trolley-jib` |
| `potain-mct-85-f5` | `potain-mct-85-f5` | `52 m jib` | `trolley-jib` |
| `jaso-j438pa-2r-td-213` | `jaso-j438pa-2r` | `213 ft TD` | `luffing-jib` |
| `jaso-j438pa-2r-2r-213` | `jaso-j438pa-2r` | `213 ft 2R` | `luffing-jib` |

The Potain catalogue configuration label does not identify the dynamically selected working jib.

### 2.4 Complete field-level source register

All fourteen records below are manufacturer-source records.

For brevity, **chart fields** means:

- `loadChart[].jibM`
- `loadChart[].minRadiusM`
- `loadChart[].points[].radiusM`
- `loadChart[].points[].capacityT`

**Tip fields** means `tipLoadByJib[].jibM` and `tipLoadByJib[].tipT`.

#### Potain MCT 88 — `potain-mct-88`

| Exact registry key | Document/page | Table or section | Supported fields |
|---|---|---|---|
| `datasheetOverview` | D1 p. 1 | Overview, maximum capacity and jib lengths | `maxCapacityT`, `maxJibLengthM`, `tipLoadByJib[].jibM`, `dimensions.mastWidthM`, `dimensions.counterJibRadiusM` |
| `datasheetLoadCharts` | D1 p. 4 | Load curves — upper 5 t hook table | Chart fields and `tipLoadByJib[].tipT` |
| `datasheetDimensions` | D1 p. 6 | Dimensions and weight | `dimensions.counterJibLengthM`, `heaviestErectionComponent.massT` |
| `datasheetMastReactions` | D1 p. 2 | Mast reactions; P12D and ZC 2030 | `heightUnderHookM`, `dimensions.baseWidthM` |

#### Potain MCT 85 F5 — `potain-mct-85-f5`

| Exact registry key | Document/page | Table or section | Supported fields |
|---|---|---|---|
| `datasheetOverview` | D3 p. 1 | Overview, maximum capacity and tip loads | `maxCapacityT`, `maxJibLengthM`, tip fields, `dimensions.mastWidthM`, `dimensions.counterJibRadiusM` |
| `datasheetLoadCharts` | D3 p. 3 | Load curves — 5 t hook curve | Chart fields |
| `datasheetDimensions` | D3 p. 5 | Dimensions and weight — slewing crane part | `dimensions.counterJibLengthM`, `heaviestErectionComponent.massT` |
| `datasheetMastReactions` | D3 p. 2 | Mast reactions; P12D and ZF 12A | `heightUnderHookM`, `dimensions.baseWidthM` |

#### JASO TD — `jaso-j438pa-2r-td-213`

| Exact registry key | Document/page | Table or section | Supported fields |
|---|---|---|---|
| `datasheetOverview` | D4 p. 1 | Jib lengths, heights and out-of-service distances | `maxJibLengthM`, `freestandingHeightM` |
| `datasheetLoadCharts` | D4 p. 2 | TD 35,300 lb chart, 213 ft row | `maxCapacityT`, tip fields and chart fields |
| `packingList` | D4 p. 6 | Packing list, continuing on p. 7 | `combinedTransportPackage.massT` |

#### JASO 2R — `jaso-j438pa-2r-2r-213`

| Exact registry key | Document/page | Table or section | Supported fields |
|---|---|---|---|
| `datasheetOverview` | D4 p. 1 | Jib lengths, heights and out-of-service distances | `maxJibLengthM`, `freestandingHeightM` |
| `datasheetLoadCharts` | D4 p. 2 | 2R 39,700 lb chart, 213 ft row | `maxCapacityT`, tip fields and chart fields |
| `packingList` | D4 p. 6 | Packing list, continuing on p. 7 | `combinedTransportPackage.massT` |

All four `defaultJibM` values have indicative provenance. The selection of a published configuration as a default is a project decision.

### 2.5 Material source discrepancies and qualifications

#### MCT 88

- **Edition and standard:** D1 is the original 2006 FEM 1.001-A3 source. The catalogue overview note also mentions copyright 2026 Manitowoc. Preserve this unresolved metadata distinction.
- **Independent historical comparison:** [SOURCES.md, §2](SOURCES.md) records that the mentor checked all 86 upper-table points against D2 p. 4 and found them to match. This is a recorded historical verification.
- **Chart selection:** Use D1 p. 4, upper 5 t hook table. The lower 3 t table is excluded. An earlier mirrored-copy p. 3 reference remains unverified.
- **30 m tip:** Adopted 2.50 t. The p. 1 summary and lower p. 4 chart give 2.70 t. The historical 2.54 t comparison is not a capacity input.
- **52 m tip:** Adopted 1.10 t, rather than the 1.15 t overview label.
- **Height and base:** D1 p. 2 supplies 43.1 m height under hook from P12D and 3.8 m base width from ZC 2030. ZC 2030 gives 41.5 m height under hook. P12D states no base width. The combined catalogue pairing requires confirmation.
- **Counter-jib:** D1 p. 6 gives 11.9 m structural length for both variants, with 4.38 t for A and 4.25 t for B. D1 p. 1 gives radii of 13.7 m and 11.3 m respectively.
- **Missing value:** Freestanding height is `notStated`.

#### MCT 85 F5

- **25 m discrepancy:** D3 p. 1 gives a 3.00 t overview tip; D3 p. 3 gives a 3.02 t detailed chart endpoint. Both are retained. Capacity uses 3.02 t.
- **Height:** D3 p. 2 P12D gives 41.6 m for 20–40 m jibs and 40.1 m for 45–52 m jibs. The catalogue stores only 41.6 m. The current planning code uses that single value regardless of selected jib.
- **Long-jib presentation:** Do not present 41.6 m as a verified height for a 45, 50 or 52 m jib. Do not silently replace the evaluator's stored value. Present the source limitation separately.
- **Base:** The 3.8 m base width is from ZF 12A, D3 p. 2. P12D does not state a base width.
- **Counter-jib:** D3 p. 5 pairs variant A with 14.6 m and 4.38 t, and variant B with 11.9 m and 4.25 t. The p. 1 radii are 13.7 m and 11.3 m respectively.
- **Missing value:** Freestanding height is `notStated`.

For both Potain models, the 4.38 t counter-jib is the heaviest listed component in the referenced component table. The actual erection lift and its radius require confirmation from the erection manual.

The recorded dashed −0.245 t chart annotation is not modelled and does not establish a universal deduction for hook-block or attachment mass.

#### JASO J438PA.2R

The two entries represent configurations of one model. The selected 213 ft rows are indicative project selections.

D4 p. 2 is imperial. The catalogue uses:

```text
1 ft = 0.3048 m
1 lb = 0.00045359237 t
```

| Configuration | Maximum chart value | Tip chart value |
|---|---:|---:|
| 213 ft TD | 35,300 lb ≈ 16.0118 t | 7,500 lb ≈ 3.4019 t |
| 213 ft 2R | 39,700 lb ≈ 18.0076 t | 6,600 lb ≈ 2.9937 t |

The first published radius is 82 ft = 24.9936 m. The selected jib is 213 ft ≈ 64.9224 m.

The separate 70,500 lb 2R values apply to shorter 98–164 ft rows of another chart family. They must not be substituted for the selected 213 ft 2R chart.

D4 p. 1 records 237 ft = 72.2376 m as maximum height under hook without fastening. The catalogue records this as `freestandingHeightM`.

Separate overall height under hook, mast width, base width, counter-jib structural length, counter-jib radius and individual heaviest erection component remain `notStated`.

D4 p. 6 records a combined counter-jib, mechanisms, reeving block and auxiliary jib transport package of 45,310 lb ≈ 20.5523 t. Its 21.7 ft package length is not a bare counter-jib structural length.

The separate 26,150 lb packing-list line describes a different package. Neither combined package establishes an individual erection-component mass.

The current trolley-jib method returns `UNSUPPORTED` for both configurations.

See [SOURCES.md, §6](SOURCES.md) for the complete converted charts and source qualifications.

### 2.6 Conditional report wording

The following conditions refer to existing evaluator results unless explicitly marked as intended integration.

| Condition | Existing field or condition | Recommended wording |
|---|---|---|
| Explicit evaluated jib | Successful `pick.usedDefaultJib === false` | Assessment uses the selected working jib of [jib] m. |
| Evaluator default jib | `pick.usedDefaultJib === true` | The INDICATIVE catalogue default jib of [jib] m was used. |
| Exact lookup | `pick.method === "EXACT"` | Published capacity at the requested radius was used. |
| Conservative lookup | `pick.method === "NEXT_LARGER"` | The requested radius was [requested] m. Capacity at the next larger published radius of [chart] m was used. |
| Plateau | `pick.method === "PLATEAU"` | The documented constant-capacity plateau applies. Its first published point is [chart] m. |
| Wind adjustment | Successful `pick.windFactor === 0.8` | SIMULATED / INDICATIVE: A factor of 0.8 was applied once. |
| Wind below threshold | Successful factor 1 with numerical effective wind | No simulated wind reduction was applied at the recorded wind speed. |
| Wind absent or disabled | Successful `pick.effectiveWindKmh === null` | No effective wind value was applied. Wind suitability has not been established. |
| Capacity PASS | `pick.status === "PASS"` | Assessment load does not exceed unrounded available capacity. |
| Capacity FAIL | `pick.status === "FAIL"` | Assessment load exceeds unrounded available capacity. |
| Rounded values appear equal on FAIL | Existing FAIL with rounded display equality | The unrounded values determine the verdict. |
| Invalid input or derived value | `INVALID` | Assessment unavailable. Preserve the evaluator's issue and message. |
| Unpublished jib | `jib-outside-published-range` | The jib does not match a published configuration. |
| Radius outside coverage | `OUT_OF_RANGE` | The requested radius is outside supported chart coverage. |
| Unsupported type | `UNSUPPORTED` | The current capacity method does not support this crane type. |
| Missing chart metadata | `missing-source-metadata` | Required manufacturer source metadata is missing. Capacity is unavailable. |
| Catalogue validation failure | `CatalogueValidationResult.ok === false` | The crane catalogue could not be validated. |
| Missing manufacturer value | `kind === "notStated"` | Not stated. Include the recorded reason. |
| Missing required UI input | Controller validation error; no completed result | Assessment incomplete. Identify the missing input. |
| Load interpretation unavailable | No recorded assessment basis | Use the unrecorded-basis wording in §1.5. |
| Payload only | `LiftLoad.mode === "payload_only"` | Use the payload-only wording in §1.5. |
| Total suspended load | `LiftLoad.mode === "total_suspended"` | Use the total-suspended-load wording in §1.5. |

Use `pick.issue` and `pick.message` only on the failure variant. Preserve specific reasons for invalid jib, load, radius, wind, chart boundaries or unsupported plateau.

A successful capacity lookup has status `OK`. This is not a pick PASS.

### 2.7 Site-check mapping

Source: [Tower planning evaluator](../../src/planning/towerPlan.ts) and [2D clearance geometry](../../src/geometry/clearance2d.ts).

| Check ID | Implemented result conditions | Meaning of `actualM` |
|---|---|---|
| `mast-in-plot` | PASS inside or on plot boundary; REVIEW outside | Absent |
| `mast-footprint` | REVIEW inside or on any building footprint; PASS otherwise | Absent |
| `oversail:<building.id>` | PASS clear; FAIL intersecting no-oversail footprint; REVIEW permission required or rule absent | Clearance on PASS; oversail depth on FAIL/REVIEW |
| `power-line:<index>` | PASS requirement met; FAIL insufficient clearance; NOT_CHECKED requirement unavailable | Horizontal clearance |
| `road` | REVIEW when reached; PASS otherwise | Absent |
| `no-go:<zone.id>` | REVIEW when reached; PASS otherwise | Horizontal gap, clamped to zero for overlap |
| `height-clearance` | Always NOT_CHECKED, optionally accompanied by taller-building information | Absent |

Slew-dependent checks return `NOT_CHECKED` when the selected crane is not a supported trolley-jib configuration or the jib is unpublished.

Additional interpretation rules:

- The slew radius is the larger of the selected working jib and available counter-jib radius. The selected working jib governs the current Potain entries. Missing counter-jib information must not be reported as a manufacturer-stated zero.
- Oversail applies to neighbouring buildings. The DXF importer infers `no_oversail` from a `NO OVERSAIL` label; otherwise it assigns `oversail_by_permission` to imported neighbours.
- Touching a footprint counts as intersection. A zero oversail depth can therefore accompany FAIL or REVIEW.
- For power lines, the recorded `line.clearanceM` takes precedence over `input.powerLineClearanceM`. If both are null, the check is not performed.
- Equality with the required horizontal clearance passes. The geometry kernel tolerates a numerical shortfall of up to `1e-9 m`.
- Road and no-go contact within `1e-9 m` counts as reaching the feature.
- Geometry tolerance is not a capacity tolerance or an engineering safety allowance.
- An absent site feature produces no corresponding feature check. Do not invent a PASS or a `NOT_CHECKED` result for an absent row.
- Height observations require available slew geometry, a known building height exceeding the stored hook height and intersection with the envelope.
- Tie-in assessment has no corresponding result field.

Preserve each check's existing status and explanation. Do not label an oversail depth as clearance.

### 2.8 Dynamic field mappings

These mappings use existing interfaces. They do not define a separate report schema.

Documentation shorthand:

- `crane` — `CraneCatalogueEntry`, normally `input.crane`.
- `input` — `TowerPlanInput`.
- `plan` — `TowerPlanResult`.
- `pick` — `plan.pick`, a `PickEvaluationResult`.
- `check` — an element of `plan.checks`, a `PlanCheck`.
- `scene` — `input.scene`, a `SiteScene`.

Indexed paths describe successfully resolved elements. Under `noUncheckedIndexedAccess`, direct dictionary and array lookups may also return `undefined`. Validate the key or index, or iterate existing elements, before accessing their properties.

**I:** Implemented field.

**D:** Derived presentation.

**P:** Proposed integration requirement.

An evaluated pick is either PASS or FAIL. A failed evaluation is INVALID, OUT_OF_RANGE or UNSUPPORTED.

#### Crane and configuration

| Report label | Existing field path | Type/unit | Handling | Availability |
|---|---|---|---|---|
| Crane identity | `crane.id`, `crane.name` | `string` | Validated entry | I |
| Model | `crane.modelId`, `crane.modelName` | `string` | Preserve model identity | I |
| Configuration and type | `crane.configuration`, `crane.craneType` | `string`, `CraneType` | Keep catalogue label separate from working jib | I |
| Standard | `crane.standard` | `string` | Preserve document attribution | I |
| Maximum capacity | `crane.maxCapacityT.value` | `number`, t | Reference only; not capacity at requested radius | I |
| Maximum working jib | `crane.maxJibLengthM.value` | `number`, m | Sourced | I |
| Default jib | `crane.defaultJibM.value` | `number`, m | Include indicative basis | I |
| Default basis | `crane.defaultJibM.provenance.basis` | `string` | Only for indicative provenance | I |
| Selected working jib | `input.jibM` | `number`, m | Entered configuration | I |
| Evaluated jib | `pick.jibM` | `number` or `null`, m | May be null on failure | I |
| Default selection evidence | `pick.usedDefaultJib`, `pick.defaultJibProvenance` | `boolean`, `Provenance` or `null` | Interpret in evaluator context | I |

#### Dimensions and components

| Report label | Existing field path | Type/unit | Handling | Availability |
|---|---|---|---|---|
| Mast and base widths | `crane.dimensions.mastWidthM`, `crane.dimensions.baseWidthM` | `CatalogueNumber`, m | Preserve mast/base qualifications | I |
| Counter-jib dimensions | `crane.dimensions.counterJibLengthM`, `crane.dimensions.counterJibRadiusM` | `CatalogueNumber`, m | Distinguish structural length and radius | I |
| Height under hook | `crane.heightUnderHookM` | `CatalogueNumber`, m | Apply §2.5 limitations | I |
| Freestanding height | `crane.freestandingHeightM` | `CatalogueNumber`, m | Never infer | I |
| Listed component | `crane.heaviestErectionComponent` | `ErectionComponent` or `NotStated` | Narrow before reading `name`, `massT.value` (t) or optional `note` | I |
| Combined package | `crane.combinedTransportPackage` | Optional `CombinedTransportPackage` | When present, read `name`, `massT.value` (t) and optional `note`; separate from erection mass | I |

A numerical `CatalogueNumber` contains `value` and `provenance`. A `NotStated` representation contains `kind` and `reason`, without a numerical value.

#### Lift inputs and results

| Report label | Existing field path | Type/unit | Variant and handling | Availability |
|---|---|---|---|---|
| Mast location | `input.positionM.x`, `input.positionM.y` | `number`, m | Required finite coordinates | I |
| Entered assessment mass | `input.loadT` | `number`, t | User or sample input | I |
| Entered hook radius | `input.radiusM` | `number`, m | User or sample input | I |
| Wind input | `input.windKmh` | `number` or `null`, km/h | Optional numerical input | I |
| User power-line requirement | `input.powerLineClearanceM` | `number` or `null`, m | Positive when supplied | I |
| Pick identity | `pick.pickId` | `string` or `null` | Current UI does not supply an ID | I |
| Verdict | `pick.status` | `PickEvaluationStatus` | All result variants | I |
| Assessment mass and radius | `pick.loadT`, `pick.requestedRadiusM` | `number` or `null`, t and m | Failure may omit retained values | I |
| Chart method | `pick.method` | `CapacityLookupMethod` or `null` | Evaluated picks only | I |
| Chart radius | `pick.chartRadiusM` | `number` or `null`, m | Evaluated picks only | I |
| Published base capacity | `pick.capacityT` | `number` or `null`, t | Manufacturer chart value | I |
| Available capacity | `pick.adjustedCapacityT` | `number` or `null`, t | After simulated adjustment | I |
| Utilisation | `pick.utilisationPct` | `number` or `null`, % | Existing calculation result | I |
| Wind used | `pick.effectiveWindKmh` | `number` or `null`, km/h | Interpret with assessment status | I |
| Wind factor | `pick.windFactor` | `number` or `null` | Null on failed evaluation | I |
| Wind qualification | `pick.windAssumption` | `SimulatedWindAssumption` | Evaluated picks only: `kind`, `provenance`, `thresholdKmh`, `aboveThresholdFactor`, `note` | I |
| Failure explanation | `pick.issue`, `pick.message` | `PickEvaluationIssue`, `string` | Failed evaluations only | I |
| Display wording and precision | Existing result fields | Formatted text | Never recalculate the verdict | D |

For failed evaluations, chart method, chart radius, base capacity, adjusted capacity, factor and utilisation are null. Do not substitute zero.

#### Provenance and site information

| Report label | Existing field path | Type/unit | Handling | Availability |
|---|---|---|---|---|
| Capacity source key | `pick.sourceId` | `CraneSourceId` | Evaluated picks only | I |
| Point provenance | `pick.capacityProvenance`, `pick.chartRadiusProvenance` | `SourcedProvenance` | Evaluated picks only | I |
| Document and page | `pick.source.document`, `pick.source.page` | `string`, `number` | Evaluated picks only | I |
| Section and qualification | `pick.source.section`, `pick.source.note` | Optional `string` | Include relevant limitations | I |
| Other source references | `crane.sources[field.provenance.sourceId]` | `SourceMetadata` | Resolve only sourced fields | D |
| Site identity | `scene.name`, `scene.origin`, `scene.units` | `string`, `string`, `"m"` | Preserve assessed scene information | I |
| DXF units and warnings | `scene.insunitsCode`, `scene.warnings` | `number` or `null`, readonly string array | Preserve import assumptions | I |
| Plot dimensions | `scene.boundary.widthM`, `scene.boundary.depthM`, `scene.boundary.areaM2` | `number`, m and m² | Axis-aligned spans and recorded area | I |
| Buildings | `scene.buildings[id]` | `BuildingModel` | `label`, `kind`, nullable `heightM`, `heightSource`, `provenance`, `citation`, optional `oversailRule` | I |
| Power lines | `scene.powerLines[i]` | `PowerLineHazardModel` | `xM`, nullable `voltageKv`, nullable `clearanceM`, `provenance`, `citation` | I |
| Road | `scene.road` | `RoadCorridorModel` or `null` | `yFromM`, `yToM`, `note` when present | I |
| No-go zones | `scene.noGoZones[i]` | `NoGoZoneModel` | `label`, `centerM`, `radiusM`, `provenance`, `citation` | I |
| Individual checks | `plan.checks[i]` | `PlanCheck` | `id`, `title`, `status`, `message` | I |
| Check measurements | `check.actualM`, `check.requiredM` | Optional `number`, m | Interpret using §2.7 | I |
| Check qualification | `check.provenance` | Optional `string` | Preserve supplied qualification | I |
| Slew qualification | `SLEW_RADIUS_NOTE` | Exported `string` | Include with applicable checks | I |
| Disclaimer | `scene.disclaimer` | Mandatory literal | Preserve exact wording | I |

Where building height is null, report it as unknown. Site provenance is separate from manufacturer catalogue provenance.

References:

- [Catalogue types](../../src/tower/types.ts)
- [Capacity lookup](../../src/tower/capacity.ts)
- [Pick evaluation](../../src/tower/pick.ts)
- [Tower planning](../../src/planning/towerPlan.ts)
- [Scene model](../../src/scene/sceneModel.ts)
- [DXF importer](../../src/site/dxfImporter.ts)
- [Polygon editor](../../src/site/polygonEditor.ts)

### 2.9 Load behaviour

#### Implemented tower assessment

The tower UI has a load mode selector, `#load-mode`, and a `Payload (t)` control, `#load-t`. In total mode it also asks for the rigging mass, `#rigging-t`, and the hook block mass, `#hook-block-t`. Both start empty.

[`assessedLoadT`](../../src/tower/liftLoad.ts) turns these into the assessed mass, which passes through `TowerPlanInput.loadT` to `PickInput.loadT`.

The tower evaluator:

- Requires a finite positive load.
- Compares that value directly with adjusted capacity.
- Does not apply a general hook-block deduction.

The selector starts at payload only, and the result states the mode used. Saved tower snapshots do not record the mode, so they still require the unrecorded-basis wording.

#### Configurable assessment

| Required option | Intended accounting | Implementation availability |
|---|---|---|
| Payload only | Payload; explicitly exclude rigging and hook block | Implemented on screen and in the report |
| Total suspended load | Payload, rigging and hook block, each accounted for once | Implemented on screen and in the report |

The report must use the mass actually assessed. It must not independently sum components or modify the evaluator's numerical result.

The applicable manufacturer chart convention for hook-block and attachment accounting remains unresolved in the reviewed evidence.

#### Existing S8 handoff contract

The separate [S8 handoff interface](../../src/site/handoffSchema.ts) defines:

| Existing handoff field | Type or meaning |
|---|---|
| `lifts[i].mass_t` | Positive mass in tonnes |
| `lifts[i].mass_basis` | `"payload_only"` or `"total_suspended"` |
| `lifts[i].mass_source` | Recorded mass source |
| `lifts[i].rigging_mass_t` | Non-negative numerical mass or `null` |

The [S8 JSON schema](../schema/s8-tower-to-mobile.schema.json) requires unknown rigging mass to remain unknown. Its mobile consumer must surface `INCOMPLETE` rather than assume zero.

This is a handoff requirement. It is not an additional tower pick status.

S8 has no separate hook-block mass property. Its vocabulary may inform integration, but the existence of a handoff record does not establish the basis of a live tower assessment.

DGOC should agree the relationship between the selected tower interpretation, manufacturer accounting and any subsequent handoff.

#### Saved assessments

The optional B3 `PlanningDocument.towerLift` uses `ProvisionalTowerLiftSnapshot`:

```text
craneId
jibM
positionM
loadT
radiusM
windKmh
powerLineClearanceM
```

The snapshot also permits an optional `provisional` marker.

It contains no dedicated load interpretation or complete evaluation result.

A saved document without an explicitly recorded assessment basis must display **Load basis not recorded**.

B3 permits non-negative saved load and radius values. The tower evaluator requires positive assessment values. A valid saved document alone does not establish a valid pick.

S4 site persistence stores a `SiteScene`; it does not establish a tower lift or load interpretation.

References: [B3 persistence](../../src/document/persistence.ts), [S4 site persistence](../../src/site/projectPersistence.ts).

### 2.10 Evaluator-specific presentation rules

#### Default jib

When evaluation reaches capacity lookup and the optional jib argument is omitted or `undefined`, the catalogue default is used and its provenance is retained.

The UI automatically populates the jib dropdown and subsequently supplies its numerical value explicitly.

Consequently, `usedDefaultJib === false` does not prove manual selection or confirmation. A selected value equal to the catalogue default does not establish its selection history.

#### Wind

The direct pick API supports optional `PickInput.windKmh` and `PickConfiguration.windKmh`.

- Defined per-pick wind overrides configuration wind.
- Per-pick `null` disables derating, even when configuration wind exists.
- Omitted or `undefined` per-pick wind inherits configuration wind.
- Absent or null effective wind produces factor 1 on a successful evaluation.
- Zero is a valid wind value.
- For a supported crane with a valid load, negative or non-finite effective wind produces `INVALID` with `invalid-wind`. Unsupported crane type and invalid load take precedence.

The current tower UI passes its optional wind input at pick level.

#### Numerical boundaries

The engine compares `loadT <= adjustedCapacityT` without adding a verdict tolerance.

For the MCT 88, D1 p. 4, 52 m jib at 50 m radius:

```text
Base capacity:       1.15 t
Simulated factor:    0.8
Adjusted capacity:   0.9199999999999999 t
Assessment load:     0.92 t
Result:              FAIL
```

The displayed values may appear equal. Preserve the evaluator's FAIL result.

See the [floating-point regression test](../../test/tower/pick.test.ts#L337-L380).

### 2.11 Shared S7 report integration

The [S7 report types](../../src/report/types.ts) define an existing provisional shared `ReportData` contract pending final T10/B5 sign-off.

The [report builder](../../src/report/reportBuilder.ts) provides `generateReportHtml()` and `openReportPrintWindow()`.

The tower report is built by [`buildTowerReport`](../../src/report/towerReport.ts), with the plan drawn by [`drawTowerPlan`](../../src/report/towerPlanSvg.ts) from the assessed input. The report verdict is the worst status among the capacity check and the site checks.

| S7 destination | Intended T10 content | Availability |
|---|---|---|
| `metadata.product` | `"tower-planner"` | I |
| `metadata.title`, `metadata.projectName`, `metadata.author`, `metadata.date` | Report metadata; valid `YYYY-MM-DD` date | I — values supplied by integration |
| `metadata.siteLocation` | Optional site location | I |
| `planView.imageDataUrl` or `planView.svgContent` | Plan graphic matching assessed scene | I — receiving interface; capture integration P |
| `planView.caption` | Schematic plan qualification | I |
| `sections[].heading` | Report section title | I |
| `sections[].summary` | Optional section explanation | I |
| `sections[].rows[]` | Existing assessment results and source-qualified metrics | I — presentation mapping D |
| `assumptions` | Applicable Part 1 wording, including the recorded load basis | I — content mapping D |
| `sources` | Document, PDF page, section and relevant qualifications | I — content mapping D |
| `verdict`, `verdictSummary` | Required shared report summary, subject to T10 integration agreement | I — summary policy P |

Each `ReportMetricRow` contains `label`, `value`, `status`, `source` and `sourceStatus`, with optional `unit` and `note`.

The metric value may be numerical, textual, null or undefined.

Integration rules:

- Preserve original pick and plan-check statuses.
- Use existing calculated results rather than recalculating them in the report.
- An unavailable metric must not be marked PASS.
- Where a passing check has no numerical distance, use meaningful existing text, such as the check message, as the metric value.
- The renderer displays missing values as an em dash without a unit.
- Preserve `NOT_STATED` as a source-status classification; it is distinct from the check status `NOT_CHECKED`.
- S7 also supports presentation statuses `INFO`, `WARN` and `INCOMPLETE`. These do not create additional tower evaluator results.
- S7 requires at least one metric row and rejects a report verdict more optimistic than its highest-severity metric row.
- Do not copy a capacity PASS into the report-level verdict while unresolved or more severe checks exist.
- The agreed report summary must describe the reported checks without asserting overall lift feasibility or certification.

The shared builder includes the planning disclaimer in its banner and footer.

#### B4 plan information

B4 supplies an orthographic north-up plan view and horizontal measurement.

`viewport.getMeasurement()` returns a `MeasurementState` with `idle`, `awaiting-first`, `awaiting-second` or `completed` status.

Only the completed variant supplies both `first` and `second` points and a `distanceM` value.

A B4 measurement is not automatically a hook radius or clearance result.

S7 accepts an optional plan graphic. The actual transfer of a B4 plan graphic corresponding to the assessed configuration remains an integration requirement.

References: [B4 plan camera](../../src/viewport/planCamera.ts), [measurement interface](../../src/viewport/measurement.ts), [planner controller](../../src/app/plannerController.ts).

### 2.12 Validation references

The [validation calculation document](validation-calculation.txt) provides the detailed hand-worked calculations and source resolution.

| Representative case | Expected result | Existing verification reference |
|---|---|---|
| MCT 88, 30 m jib, 20 m radius | EXACT, 3.90 t | [Capacity tests](../../test/tower/capacity.test.ts#L86) |
| MCT 88, 30 m jib, 28 m radius | NEXT_LARGER, 29 m, 2.50 t | [Capacity tests](../../test/tower/capacity.test.ts#L124) |
| MCT 88, 52 m jib, 39.20 m radius | NEXT_LARGER, 40 m, 1.55 t | [Capacity tests](../../test/tower/capacity.test.ts#L149) |
| MCT 88, minimum radius 2.7 m | PLATEAU, 5 t | [Capacity tests](../../test/tower/capacity.test.ts#L175) |
| MCT 88, 4 t at 30 m on 30 m jib | 2.50 t, 160%, FAIL | [Pick tests](../../test/tower/pick.test.ts#L172) |
| MCT 85 F5, 25 m jib at 25 m | Detailed chart 3.02 t; overview 3.00 t | [Pick tests](../../test/tower/pick.test.ts#L882) |
| JASO TD and 2R | UNSUPPORTED | [Pick tests](../../test/tower/pick.test.ts#L760) |
| Base 2.50 t at 20 km/h | SIMULATED factor 0.8; adjusted 2.00 t | [Pick tests](../../test/tower/pick.test.ts#L286) |
| Floating-point boundary | 0.92 t load exceeds stored adjusted capacity; FAIL | [Pick tests](../../test/tower/pick.test.ts#L337) |
| Synthetic sample site | Capacity PASS can coexist with school oversail FAIL | [Planning tests](../../test/planning/towerPlan.test.ts#L39) |

Additional implementation references:

- [Catalogue validation](../../src/tower/catalogue.ts)
- [Catalogue and provenance tests](../../test/tower/catalogue.test.ts)
- [Clearance geometry tests](../../test/geometry/clearance2d.test.ts)
- [Shared S7 report tests](../../test/reportS7.test.ts)
- [S4/S6/S8 integration tests](../../test/siteProjectS4S6S8.test.ts)

These references identify documented expectations and existing test definitions. They are not a claim that a complete acceptance suite has been executed for this document.

### 2.13 Outstanding integration and source limitations

Before relying on the corresponding information in an operational assessment, confirm:

1. The selected load interpretation and applicable manufacturer's hook-block and attachment accounting.
2. The MCT 88 P12D height/ZC 2030 base-width pairing and edition/copyright metadata.
3. The configuration-specific MCT 85 F5 height for longer jibs.
4. Manufacturer erection arrangements and individual component lifting requirements.
5. Missing JASO specifications and any future luffing-jib assessment method.
6. Site permissions, applicable power-line requirements and completeness of recorded hazards.
7. Height clearance and tie-in requirements.
8. T10 integration of S7 report summaries, B4 plan graphics and persisted load interpretation.

Preserve the recorded manufacturer discrepancies until supported changes are approved.

> Planning aid, not a certified lift plan.
