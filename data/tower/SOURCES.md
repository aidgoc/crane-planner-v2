# Sources, assumptions and capacity provenance

> **Planning aid, not a certified lift plan.**

This file records where every catalogue number came from and how each crane's capacity is evaluated.
It distinguishes manufacturer-stated values from application calculations and records source
ambiguities instead of quietly choosing one value.

## 1. Page-reference convention

None of the three source PDFs has printed page numbers. All page references in the catalogue and this
document are **PDF page indices**, 1-based, in the order a PDF viewer opens the document. If a printed
page number is found later, record it alongside the PDF index.

The Potain MC 85A and MCi85 A/B entries added for Issue #33 are sourced from GitHub Issue #33 comment
`8138940812`, not from a manufacturer PDF. That source has no page reference and is recorded as an
`issueComment` source with its issue number, comment ID, URL, section and attribution; no `document`
or `page` metadata is invented for it.

## 2. Documents inspected

| Crane | Document | Pages | What it supplies |
| --- | --- | --- | --- |
| Potain MCT 88 | `02D_FEM1001mt_MCT88_2006_40-21.pdf` — Potain MCT 88 technical documentation, 2006 edition | pp. 1, 2, 4, 6 (FEM 1.001-A3 printed on all 8 pages) | Original source used for the MCT 88 load-chart values. The PDF identifies FEM 1.001-A3 as the applicable standard. |
| Potain MCT 88 | `02D_EN14439C25D25_MCT88_2009_36-14` — Potain MCT 88 technical documentation, 2009 edition | p. 4 | Independently checked by Sir against page 4 of the 2006 edition. All 86 load-chart points in the upper 5 t hook table match the corresponding values in the 2006 edition. |
| Potain MCT 85 F5 | Potain MCT 85 F5 Data Sheet, FEM 1.001-A3 (Manitowoc, Ref. `02D_FEM1001mt_MCT85F5_2026_05-0`), copyright 2026 Manitowoc, 8 pages | pp. 1, 2, 3, 5 | 5 t maximum, 52 m maximum working jib, per-radius load curves for 8 jib lengths, p. 2 P12D height under hook and ZF 12A base width, counter-jib dimensions and masses |
| Jaso J438PA.2R | Jaso J438PA.2R tower-crane brochure, EN 14439 C25 / FEM 1005-C25, dated 30/05/2025 (PDF metadata title `HT212.01.1.01`), 7 pages | pp. 1, 2, 6 (packing list continues on p. 7) | Luffing-jib configurations, H height without fastening, imperial TD/2R load charts, transport packing list |
| Potain MC 85A | GitHub Issue #33 comment `8138940812` (no manufacturer PDF title, edition or page supplied) | Not applicable (issue comment, not a PDF) | Four-fall load chart for 7 jib lengths: 70 points in metres and tonnes; provenance attribution only |
| Potain MCi85 A/B | GitHub Issue #33 comment `8138940812` (no manufacturer PDF title, edition or page supplied) | Not applicable (issue comment, not a PDF) | Four-fall load chart for 7 jib lengths: 74 points in metres and tonnes; provenance attribution only |

The Issue #33 comment is not a manufacturer PDF and does not identify a manufacturer document title,
page or applicable standard. Its exact provenance wording is recorded in section 4A.1 and in both
catalogue entries; no PDF metadata is claimed for these models.

The MCT 85 F5 PDF has no title metadata and no printed page numbers; its description above comes
from the model and standard printed on every page and from the file reference. The Jaso PDF's title
metadata is `HT212.01.1.01`, but the document is referred to by its model name here.

The MCT 88 PDF is present in this working tree at
`plugins/tower-planner/docs/02D_FEM1001mt_MCT88_2006_40-21.pdf` but is **ignored by Git and untracked**
(`.gitignore` excludes `plugins/tower-planner/docs/*.pdf`). The MCT 88, MCT 85 F5 and Jaso PDFs are
all in `plugins/tower-planner/docs/`.

**Inspected MCT 88 source edition:** `02D_FEM1001mt_MCT88_2006_40-21.pdf` (Potain reference: `02D_FEM1001mt_MCT88_2006_40-21`). The document identifies FEM 1.001-A3 on all eight pages. This is the original source used for the MCT 88 catalogue values transcribed into the project.

**Independently verified MCT 88 edition:** `02D_EN14439C25D25_MCT88_2009_36-14` (EN 14439 C25-D25). Sir checked all 86 load-chart points on page 4 against the corresponding upper 5 t hook table in the 2006 edition. All 86 values match.

The 2009 edition serves as an independent verification of the chart values; it is not the original source from which the project values were transcribed. The original source remains the 2006 FEM 1.001-A3 edition.

The external e-catalogue reference remains inaccessible for direct inspection. However, the separate 2009 edition has been checked independently as described above.

### PDF checksums

The three PDFs present in the working tree have these SHA-256 checksums:

| File | SHA-256 |
| --- | --- |
| `02D_FEM1001mt_MCT88_2006_40-21.pdf` | `0B7A7DFFCC7BB8B5DD54BA69120D1828DF80F0C6FD7EAD7AC0D505EFB0F7B82F` |
| `02D_FEM1001mt_MCT85F5_2026_05-0.pdf` | `601E6A186BCFD230D2D684689610F74BF9A6E717D6A7DD0ABE3807AC02A1E51C` |
| `J438PA.2R_EN-14439-C25_LB-FT_HT21201101.pdf` | `894B918E32A36C2CEC57902E3FE38406CD51B793521DBFF741284D31C574C2B5` |

The MCT 88 PDF is ignored by Git and untracked, not absent: it is present at the path above. Its
checksum identifies the copy that was read; it does not grant redistribution permission, and the PDF
must stay out of Git.

### Licensing note

The MCT 85 F5 PDF states that it is a commercial document and is not legally binding. No
redistribution licence was verified from the MCT 88, MCT 85 F5 or Jaso PDFs. Their presence in this
working tree does not establish a right to redistribute them in a published plugin package. Confirm
the manufacturer's terms before packaging or mirroring the PDFs; do not add further copies until that
is resolved.

The production build copies only the plugin's `manifest.json`, `icons/` and `dist/` into
`dist/plugins/tower-planner/`; it does not copy `docs/`, so the PDFs are not in the distributable.
`scripts/build-plugins.mjs` also scans the copied plugin directory and fails the build if any PDF is
present. The plugin's `npm run package` script likewise packages only `manifest.json`, `icons/` and
`dist/`. `.gitignore` excludes `plugins/tower-planner/docs/*.pdf`, and a test checks that no PDF under
the plugin is tracked. No source URL is recorded here for the MCT 85 F5 or Jaso documents because none
was verified from the documents themselves.

## 3. Potain MCT 88

### 3.1 Catalogue values

| Field | Value | Provenance |
| --- | --- | --- |
| Catalogue standard | FEM 1.001-A3 | Marking printed on every page of the inspected edition `02D_FEM1001mt_MCT88_2006_40-21` (file `02D_FEM1001mt_MCT88_2006_40-21.pdf`). That PDF does not print EN 14439 C25-D25; see the standard attribution below. |
| Maximum capacity | 5 t | datasheet p. 1 |
| Maximum working jib | 52 m | datasheet p. 1; confirmed by the p. 4 curves and p. 5 jib-weight table, which both stop at 52 m |
| Overall tip length | 53.1 m | datasheet p. 1 drawing; **not** a working jib configuration |
| Default jib | 30 m | **INDICATIVE** — Cycle 2 project configuration, not a manufacturer recommendation |
| Mast width | 1.2 m × 1.2 m | datasheet p. 1 overview drawing; mast sections p. 7 also state 1.2 m |
| Base width | 3.8 m | datasheet p. 2, ZC 2030 table; the P12D table states no base width |
| Height under hook (`Ho`) | 43.1 m | datasheet p. 2, P12D table; the ZC 2030 and ZD 2030 tables give 41.5 m; this is **not** a freestanding-height limit |
| Freestanding height | not stated | the inspected datasheet does not label a freestanding height; no value is inferred from `Ho` |
| Counter-jib length | 11.9 m (variants A and B) | datasheet p. 6 |
| Counter-jib radius | 13.7 m (variant A); 11.3 m (variant B) | datasheet p. 1 drawing; a different dimension from the p. 6 structural length |
| Counter-jib mass | 4.38 t (variant A); 4.25 t (variant B) | datasheet p. 6 |
| Cab mass | 1.10 t | datasheet p. 6 |

**Standard attribution:** The `standard` field remains `FEM 1.001-A3` because the project values were transcribed from the 2006 MCT 88 document, which identifies this standard. The 2009 edition, identified as EN 14439 C25-D25, is documented separately as an independent verification. Sir confirmed that all 86 load-chart points on page 4 match the corresponding values in the 2006 edition.

The p. 2 P12D table labels **43.1 m** as a height under hook. It is stored in `heightUnderHookM` with
that meaning. It is **not** a freestanding-height limit, and `freestandingHeightM` is `notStated`
because the inspected datasheet does not publish one. Do not use the height under hook as a
freestanding height in planning.

The same p. 2 prints ZC 2030 (height under hook **41.5 m**, base width **3.8 m**) and ZD 2030 (height
under hook **41.5 m**, base width **4.5 m**) tables; the P12D table states no base width. The
catalogue stores the **3.8 m** base width from ZC 2030 alongside the **43.1 m** height from P12D. That
P12D-height / ZC 2030-base-width combination is unresolved and requires mentor confirmation; neither
stored value is changed here.

Tip-load table (jib length → published tip load) from the upper 5 t hook table on datasheet p. 4:
20 m → 3.95 t, 25 m → 3.00 t, 30 m → 2.50 t, 35 m → 2.22 t, 40 m → 1.90 t, 45 m → 1.65 t,
50 m → 1.40 t, 52 m → 1.10 t. The p. 1 summary labels do not all equal this table (for example,
30 m: 2.70 t on p. 1 vs 2.50 t in the p. 4 upper table; 52 m: 1.15 t vs 1.10 t). The catalogue uses
the p. 4 upper table for every jib configuration. The previous 53.1 m row was the overall tip length,
not a published jib configuration, and has been corrected to 52 m.

The reference copy was re-read for the Cycle 4 review. Three points resolve the earlier ambiguity:

- p. 1 draws the working jib at **52 m** with a **1.15 t** tip load and separately labels the
  **53.1 m** overall tip. The p. 4 load curves and p. 5 jib-weight table both stop at 52 m.
- p. 6 lists the counter-jib structural length as **11.9 m for both variants A and B**, with
  **4380 kg** for A and **4250 kg** for B. The p. 1 drawing's **13.7 m (A) / 11.3 m (B)** label is a
  counter-jib radius, a different dimension; it is not substituted for the p. 6 length.
- p. 1 shows the **1.2 m × 1.2 m** mast, and p. 7 lists 1.2 m mast sections. The value is unchanged;
  the catalogue's mast-width provenance was corrected from p. 6 to p. 1.

The MCT 85 F5 must remain separate: its p. 5 table pairs 11.9 m with 4.25 t (variant B) and 14.6 m
with 4.38 t (variant A). The MCT 88 entry's 11.9 m / 4.38 t pairing comes from the MCT 88 p. 6 table,
not from the MCT 85 F5 table, and the two cranes' variant pairings must not be mixed.

The `heaviestErectionComponent` value is 4.38 t (counter-jib, variant A). The p. 6 table is a
component-weight table, not an erection-sequence plan; the actual heaviest lift and its radius must
be confirmed against the erection manual before use.

### 3.2 Capacity method — published chart, conservative lookup

The MCT 88 capacity is read from the **upper 5 t hook load chart on datasheet p. 4**, not calculated by
the old Cycle 2 inverse-radius formula. The chart has 8 jib rows (20, 25, 30, 35, 40, 45, 50 and 52 m)
and 86 published points.

`capacityAt(crane, radiusM, jibM?, reeving?)` accepts a validated catalogue entry, a requested hook
radius, an optional requested jib length and an optional reeving selection. When `jibM` is omitted or
`undefined`, the crane's catalogue default jib is used and its provenance is retained in the result.
The MCT 88, MCT 85 F5 and JASO entries require an exact published jib; the Issue #33 entries resolve a
valid requested jib downward as described in §4A.2. The lookup returns a structured
`CapacityLookupResult`: status `OK` exposes the selected jib, chart radius, selected-reeving base
`capacityT`, the underlying `publishedCapacityT` four-fall chart value, `capacityBasis` (`published-4-fall` or
`derived-2-fall`), `reeving`, method, provenance and source metadata; status `INVALID`, `OUT_OF_RANGE`
or `UNSUPPORTED` exposes a structured issue and message, with `chartRadiusM`, `publishedCapacityT`,
`capacityT`, `capacityBasis` and `method` set to `null`.

For an MCT 88 pick:

1. The installed jib must be exactly one of those eight published configurations. For an unsupported
   jib, `capacityAt` returns an `INVALID` structured result with issue `jib-outside-published-range`
   and no successful capacity; the pick layer reports `INVALID` with the same issue.
2. The hook radius must be positive, at least the printed **2.7 m** minimum, and no greater than the
   installed jib. A radius below 2.7 m or above the jib is `OUT_OF_RANGE`.
3. The base capacity is read from the chart row for that exact jib. From 2.7 m to the first listed
   radius the 5 t plateau applies; the first listed radius is the end of the plateau, not the minimum
   radius. Between published points the capacity at the next larger radius is used; there is no
   interpolation. Beyond the last published point, `capacityAt` returns an `OUT_OF_RANGE` result with
   issue `radius-beyond-last-chart-point` and no successful capacity; there is no extrapolation.
4. The selected-reeving base capacity is returned by `capacityAt`. For these models the default
   `4-fall` selection returns the published four-fall chart value. Wind derating is applied separately
   in `evaluatePick`, where the optional wind factor is applied once to that base capacity after any
   reeving derivation. The wind rule is `SIMULATED` (see §5).

Representative chart values and step lookups:

| Jib | Requested radius | Returned capacity | Basis |
| --- | --- | --- | --- |
| 20 m | 20 m | 3.95 t | last published point |
| 25 m | 20 m | 3.90 t | published point |
| 25 m | 25 m | 3.00 t | last published point |
| 30 m | 28 m | 2.50 t | next larger point is 29 m |
| 35 m | 31 m | 2.50 t | next larger point is 31.6 m |
| 35 m | 31.7 m | 2.45 t | next larger point is 32 m |
| 52 m | 28.43 m | 2.15 t | next larger point is 30 m |
| 52 m | 39.20 m | 1.55 t | next larger point is 40 m |
| 52 m | 47.20 m | 1.15 t | next larger point is 50 m |
| 52 m | 52 m | 1.10 t | last published point |

These are the numbers used by `capacityAt`; the worked calculation is in
[`validation-calculation.txt`](validation-calculation.txt). The runtime capacity is selected from this
chart; it is **not** calculated by an inverse-radius formula.

### 3.3 T3 — resolution of the old 2.70 t vs 2.54 t question

The original T3 comparison asked whether the MCT 88 30 m tip value should be the p. 1 label **2.70 t**
or the imperial conversion **2.54 t** from the Cycle 2 notes. That comparison is superseded by the
p. 4 load chart:

- The p. 4 upper 5 t hook table gives **2.50 t** at the 30 m jib tip.
- The lower p. 4 3 t hook table gives **2.70 t** at the 30 m tip.
- The p. 1 summary also labels 30 m at **2.70 t**.

The catalogue now uses the upper **5 t** hook table for all eight jib configurations, so the MCT 88
30 m capacity is **2.50 t**, not 2.70 t or 2.54 t. The 2.54 t imperial conversion and the 2.70 t
label are retained only as historical source notes; they are not capacity-model inputs. This resolves
the original T3 question by choosing the published 5 t chart rather than either of the two earlier
values.

### 3.4 Metric load-curve page: two hook tables

The local PDF's metric load-curve page is **p. 4** and contains two separate tables:

- The **upper table is the 5 t hook chart**. Its rows include 20 m: 16.3 m → 5 t, 17 m → 4.8 t,
  20 m → 3.95 t; 30 m: 16.3 m → 5 t through 30 m → 2.5 t; 52 m: 13.7 m → 5 t through 52 m → 1.1 t.
- The **lower table is the 3 t hook chart**. It has different capacities and radii, e.g. 20 m:
  20 m → 3 t; 30 m: 27.4 m → 3 t, 30 m → 2.7 t; 52 m: 22.9 m → 3 t through 52 m → 1.15 t.

The catalogue uses the **upper 5 t hook table for all eight supported jib configurations**. The lower
3 t table is documented for source completeness and is **not** used for MCT 88 capacity or tip-load
values. Do not mix points from the two tables.

A dashed variant annotation on the page reads `-0.245 t`. The source does not establish that it is a
general deduction from every chart value; it is recorded but not modelled and is not subtracted from
the rated capacities.

The page number is also ambiguous between copies. The local 8-page PDF places the metric load curves
on **p. 4**, and `datasheetLoadCharts.page` records **4**. The Cycle 2 mirrored copy records the
load-curve page as **p. 3**; that number remains unverified against the local copy and is not used.
The `datasheetLoadCharts` source is now referenced by the MCT 88 `tipLoadByJib` values and load chart,
not retained only for a separate comparison.

## 4. Potain MCT 85 F5

### 4.1 Identity and configurations

- Exact model: **Potain MCT 85 F5**, hammerhead tower crane with a trolley jib.
- Standard printed on every page: **FEM 1.001-A3**. This is not claimed to be EN 14439 C25.
- Maximum capacity: **5 t** (p. 1).
- Maximum working jib: **52 m** (p. 1). The drawing also shows **53.1 m**, which is the overall tip
  length, not a working jib configuration.
- Published jib configurations: **20, 25, 30, 35, 40, 45, 50 and 52 m** (p. 3).
- Default jib: **30 m**, marked **INDICATIVE** because the choice is a project configuration. 30 m is
  a published configuration (2.5 t tip load) and is not a manufacturer recommendation.

### 4.2 Verified load-chart points

All values below are printed on p. 3 and stored with per-field provenance in
`data/crane-catalogue.json`. The full chart has 8 rows and 86 points; this table is a compact extract,
not the complete data set.

| Jib | First radius → capacity | Other verified points | Tip radius → capacity |
| --- | --- | --- | --- |
| 20 m | 16.3 m → 5 t | 17 m → 4.8 t | 20 m → 3.95 t |
| 25 m | 16.3 m → 5 t | 17 m → 4.8 t; 20 m → 3.9 t; 22 m → 3.5 t | 25 m → 3.02 t |
| 30 m | 16.3 m → 5 t | 20 m → 3.9 t; 22 m → 3.5 t; 25 m → 3.0 t; 27 m → 2.75 t; 29 m → 2.5 t | 30 m → 2.5 t |
| 35 m | 16.4 m → 5 t | 20 m → 3.9 t; 29.1 m → 2.5 t; 31.6 m → 2.5 t; 32 m → 2.45 t | 35 m → 2.22 t |
| 40 m | 16.4 m → 5 t | 25 m → 3.0 t; 32 m → 2.45 t; 35 m → 2.2 t; 37 m → 2.1 t | 40 m → 1.9 t |
| 45 m | 16.3 m → 5 t | 25 m → 3.0 t; 32 m → 2.45 t; 40 m → 1.9 t; 42 m → 1.8 t | 45 m → 1.65 t |
| 50 m | 15.9 m → 5 t | 17 m → 4.6 t; 28.3 m → 2.5 t; 30.7 m → 2.5 t; 47 m → 1.5 t | 50 m → 1.4 t |
| 52 m | 13.7 m → 5 t | 15 m → 4.5 t; 24.3 m → 2.5 t; 26.4 m → 2.5 t; 50 m → 1.15 t | 52 m → 1.1 t |

Source notes and ambiguities:

- The printed minimum radius is **2.7 m**. It is stored as `minRadiusM` on every chart row with the
  p. 3 provenance. The first listed radius for each jib is the end of the constant 5 t plateau, not
  the minimum radius. A requested radius below 2.7 m is `OUT_OF_RANGE`; the engine does not return
  the 5 t plateau there.
- The p. 1 tip table and p. 3 chart differ at 25 m: p. 1 labels **3.0 t**, while p. 3 prints
  **3.02 t**. The tip-load table keeps the p. 1 label; the capacity lookup uses the p. 3 chart point.
  The 0.02 t difference is a source rounding difference, not a modelling choice.
- The chart is the **5 t hook curve**. A dashed variant annotation reads `-0.245 t`; the source does
  not establish it as a general deduction, and it is **not modelled**.
- The MCT 88 p. 4 upper 5 t chart is numerically identical to the MCT 85 F5 p. 3 chart except at the
  25 m jib endpoint: MCT 88 **3.00 t**, MCT 85 F5 **3.02 t**. The cranes still use separate source
  pages and separate dimensions; do not copy the MCT 88 p. 1 summary or component table onto the
  MCT 85 F5.
- No interpolation is added between published radii. Between two points the engine uses the capacity
  at the next larger radius (the lower bounding value). For example, on the 30 m jib:
  - 19 m lies between 17 m (4.8 t) and 20 m (3.9 t); the engine returns **3.9 t**, not the linearly
    interpolated 4.48 t.
  - 24 m lies between 22 m (3.5 t) and 25 m (3.0 t); the engine returns **3.0 t**.
  - 28 m lies between 27 m (2.75 t) and 29 m (2.5 t); the engine returns **2.5 t**.
- There is no extrapolation beyond the last published radius and no chart for an unpublished jib
  length. A requested jib such as 32.5 m is **INVALID**, even though it lies between the 30 m and
  35 m configurations.

### 4.3 Dimensions and heaviest erection component

| Field | Value | Provenance |
| --- | --- | --- |
| Mast width | 1.2 m | p. 1 |
| Base width | 3.8 m | p. 2, ZF 12A drawing; the P12D table states no base width |
| Height under hook (`Ho`) | 41.6 m for 20-40 m jibs; 40.1 m for 45-52 m | p. 2, P12D mast table; the 30 m default jib uses 41.6 m; **not** a freestanding height |
| Freestanding height | not stated | the inspected datasheet does not label a freestanding height; no value is inferred from `Ho` |
| Counter-jib length | 14.6 m (variant A); 11.9 m (variant B) | p. 5 |
| Counter-jib radius | 13.7 m (variant A); 11.3 m (variant B) | p. 1 drawing; a different dimension from the p. 5 structural length |
| Counter-jib mass | 4.38 t (variant A); 4.25 t (variant B) | p. 5 |
| Heaviest listed component | Counter-jib variant A, 4.38 t | p. 5 |

The application height check applies the P12D jib ranges: **41.6 m for 20-40 m jibs** and **40.1 m for
45-52 m jibs**, both from `datasheetMastReactions` (p. 2 P12D mast table). It does not apply the
catalogue's 30 m default value of 41.6 m to a 45-52 m jib. The inspected source does not state a height
under hook for an unpublished jib configuration, so such a configuration is not given a height value.

The p. 2 **3.8 m** base width is labelled on the **ZF 12A** drawing. The P12D table supplies the height
under hook but states no base width, so the base-width provenance is ZF 12A, not P12D.

The catalogue uses variant A (the longer, heavier counter-jib) for both the counter-jib length and the
`heaviestErectionComponent` mass. The p. 5 table is a **component-weight table, not an erection
sequence**. It does not state the lift radius, rigging, or assembly order. Confirm the actual heaviest
lift against the manufacturer's erection manual before use.

The p. 1 drawing labels the counter-jib radius as **13.7 m (A) / 11.3 m (B)**. That is a different
dimension from the p. 5 structural length (14.6 m / 11.9 m); the catalogue uses the p. 5 length and
does not substitute the drawing radius.

### 4.4 Capacity method — manufacturer chart, conservative lookup

For an MCT 85 F5 pick:

1. The installed jib must be exactly one of the eight published configurations. Otherwise the result
   is `INVALID` with issue `jib-outside-published-range`.
2. The hook radius must be positive, at least the printed **2.7 m** minimum, and no greater than the
   installed jib. A radius below 2.7 m or above the jib is `OUT_OF_RANGE`.
3. The base capacity is read from the published chart row for that exact jib. From 2.7 m to the first
   published radius the 5 t plateau applies; between points the next larger radius's capacity is
   used; beyond the last point there is no value.
4. The published base capacity is returned by `capacityAt`. Wind derating is applied separately in
   `evaluatePick`, where the optional wind factor is applied once. The wind rule is `SIMULATED`
   (see §5).

This is a manufacturer-chart lookup with the same conservative step and no-extrapolation rules used
for the MCT 88. The two charts are numerically identical except at the 25 m jib endpoint (3.00 t for
MCT 88, 3.02 t for MCT 85 F5). The cranes still have separate dimensions and source pages; do not mix
their p. 1 tip tables or component-weight tables.

## 4A. Potain MC 85A and MCi85 A/B - Issue #33 comment source

The Potain MC 85A and MCi85 A/B catalogue entries were added in Issue #33 Phase 1. Their only source
is GitHub Issue #33 comment `8138940812`:

<https://github.com/aidgoc/crane-planner-v2/issues/33#issuecomment-8138940812>

The comment is not a manufacturer PDF and supplies no manufacturer document title, edition, page or
applicable standard. The catalogue records the source under the local registry key
`loadChartIssueComment` with `kind: "issueComment"`, `issue: 33`, `commentId: 8138940812`, that URL,
section `fourFallCharts["Potain MC 85A"]` or `fourFallCharts["Potain MCi85 A/B"]`, and the comment's
exact attribution wording:

> Potain manufacturer load charts, hand-transcribed by DGOC at 300 dpi, verified by 54 monotonicity and shape tests

Both entries are `craneType: "trolley-jib"` with catalogue configuration `50 m jib`:

| Catalogue id | Model id | Model name | Type |
| --- | --- | --- | --- |
| `potain-mc-85a` | `potain-mc-85a` | Potain MC 85A | `trolley-jib` |
| `potain-mci85-a-b` | `potain-mci85-a-b` | Potain MCi85 A/B | `trolley-jib` |

### 4A.1 Transcribed four-fall load charts

The comment supplies units `radius: m` and `capacity: t`, and a four-fall curve for each jib length as
`[radius m, capacity t]` pairs ascending by radius. All supplied points are stored exactly as given,
without rounding, interpolation or reconstruction. Every row starts at the minimum radius **3.2 m**
with capacity **5 t** and ends at a radius equal to that jib length.

| Jib (m) | MC 85A points | MCi85 A/B points |
| ---: | ---: | ---: |
| 20 | 4 | 4 |
| 25 | 6 | 6 |
| 30 | 8 | 8 |
| 35 | 10 | 11 |
| 40 | 12 | 13 |
| 45 | 14 | 15 |
| 50 | 16 | 17 |
| **Total** | **70** | **74** |

Total points across both models: **144**. The two charts are identical for the 20, 25 and 30 m jib
rows and differ from the 35 m row onward. The endpoint capacities stored in `tipLoadByJib` are taken
from each row's final point:

| Jib (m) | MC 85A tip (t) | MCi85 A/B tip (t) |
| ---: | ---: | ---: |
| 20 | 3.9 | 3.9 |
| 25 | 3 | 3 |
| 30 | 2.4 | 2.4 |
| 35 | 2.1 | 2.2 |
| 40 | 1.8 | 1.9 |
| 45 | 1.5 | 1.6 |
| 50 | 1.2 | 1.3 |

The comment also records `fourFallMaxT: 5`, `twoFallMaxT: 2.5` and the rule
`2-fall capacity = min(2.5, 4-fall capacity at the same radius)`. No separate 2-fall chart is
supplied; the rule is stored in the source note and is not represented as transcribed chart data.
The four-fall chart points and their provenance remain unchanged; runtime jib, capacity, reeving and
wind behaviour is described in §4A.2.

`maxCapacityT` is **5 t**, `maxJibLengthM` is **50 m**, and both retain `source` provenance to
`loadChartIssueComment`. The 30 m default jib is a published jib configuration, but choosing it as
the catalogue default is an **INDICATIVE project default**, not a manufacturer-recommended jib
selection. Its `defaultJibM` provenance is therefore `indicative` with that basis stated explicitly.

The comment does not state the applicable standard, dimensions, height under hook, freestanding
height or heaviest erection component. Those fields remain `notStated` with reasons in both entries;
no value is inferred from the load chart. The validator permits these two model-specific exceptions
only for `potain-mc-85a` and `potain-mci85-a-b`.

### 4A.2 Jib resolution, capacity lookup, reeving and wind

**Jib resolution.** These two models have published jibs at 20, 25, 30, 35, 40, 45 and 50 m. A
requested jib inside that range is resolved downward to the nearest published shorter jib length
(for example, a requested 33 m jib uses the 30 m row). A requested jib below 20 m or above 50 m is
`OUT_OF_RANGE` with issue `jib-outside-published-range` and no capacity. It is not clamped to 20 m or
50 m, and the raw requested jib is never reported as the effective or installed jib. The requested jib
and effective jib are reported separately; when no published jib resolves, the height-under-hook
lookup and slew geometry that depends on the jib are not performed. For a resolved requested jib,
capacity lookup and height-under-hook context use the resolved published jib, while slew-circle
geometry and slew-dependent plan checks use `max(requested, effective)`. The exact-jib models (MCT 88,
MCT 85 F5 and JASO) retain exact-jib validation instead of this downward resolution.

**Radius lookup.** For the resolved effective jib, `capacityAt` reads the stored four-fall chart row:
at an exact published radius it returns that point; between published radii it uses the next larger
published radius with no interpolation; below the row's printed minimum radius, above the effective
jib length or beyond the last published point it returns `OUT_OF_RANGE` with no extrapolation. The
minimum radius and first point for both Issue #33 models are 3.2 m at 5 t. There is no separate
published 2-fall chart.

**Reeving and published versus derived capacity.** The default reeving is `4-fall`. For the two
Issue #33 models, selecting `2-fall` derives

```text
2-fall capacity = min(2.5 t, published 4-fall capacity at the selected radius/chart point)
```

without rounding. `publishedCapacityT` always retains the underlying published four-fall chart value;
`capacityT` is the selected-reeving base capacity before wind; and `capacityBasis` is
`"published-4-fall"` or `"derived-2-fall"`. Provenance for a derived benchmark remains the cited
Issue #33 comment section because that is the source of the underlying four-fall chart, but the
derived value is calculated and **INDICATIVE**. It is never labelled as a published 2-fall value and is
not assigned `SOURCED` status, even when it numerically equals the four-fall value below the 2.5 t
cap or when the wind factor is 1. The T10 report displays the 2-fall derivation, the underlying
4-fall chart value and the distinct calculated status.

**Wind order.** The SIMULATED wind factor is applied exactly once in `evaluatePick` to the
selected-reeving base capacity after any 2-fall derivation: `adjustedCapacityT = capacityT ×
windFactor`. Derived 2-fall base capacity, wind-adjusted capacity and underlying published four-fall
capacity are kept distinct. Wind never changes the underlying published chart value and is not
applied before the 2-fall derivation.

**Unsupported reeving.** Only the two Issue #33 models have a documented 2-fall rule in the
catalogue. MCT 88 and MCT 85 F5 reject `2-fall` with `UNSUPPORTED` / `unsupported-reeving` and no
capacity. Both JASO configurations remain rejected as `UNSUPPORTED` / `unsupported-crane-type`
(luffing-jib precedence) whether or not `2-fall` is selected. No unsupported model returns unchanged
four-fall capacity under a `2-fall` label. Omitting reeving preserves the default `4-fall` behavior.

### 4A.3 Hand-worked capacity checks

These checks are worked independently from the Issue #33 comment `8138940812` chart points named in
each case, not read back from the catalogue. Matching executable assertions are in
`test/tower/capacity.test.ts` under `Issue #33 independently hand-worked capacity cases`.

**MC 85A (comment section `fourFallCharts["Potain MC 85A"]`)**

1. **50 m jib, 45 m radius:** The row contains the exact published chart point `[45, 1.35]`. Exact 4-fall
   capacity = **1.35 t**.
2. **35 m jib, 31 m radius:** Radius 31 m lies between `[30.2, 2.5]` and `[32, 2.3]`. The next
   larger published radius is 32 m, so capacity = **2.3 t**. Linear interpolation would give
   `2.5 - ((31 - 30.2) / (32 - 30.2)) * (2.5 - 2.3) = 2.5 - 0.8/1.8 * 0.2 = 2.4111... t`, which is
   not used.
3. **45 m jib, 25 m radius, 2-fall:** The exact published chart point is `[25, 2.75]`. The published 4-fall
   value is 2.75 t. Derived 2-fall = `min(2.5, 2.75) = 2.5 t` (capped), marked derived.
4. **40 m jib, 37 m radius, 2-fall:** The exact published chart point is `[37, 1.95]`. Derived 2-fall =
   `min(2.5, 1.95) = 1.95 t`. It equals the 4-fall value numerically but is still derived, not a
   directly published 2-fall value.
5. **Requested 49.9 m jib:** The requested jib resolves downward to the published 45 m jib (the
   next published length, 50 m, exceeds the request). On the 45 m row, radius 40 m is the exact
   published chart point `[40, 1.75]`, so capacity = **1.75 t**.

**MCi85 A/B (comment section `fourFallCharts["Potain MCi85 A/B"]`)**

6. **35 m jib, 32 m radius:** The exact published chart point is `[32, 2.45]`. Exact 4-fall capacity =
   **2.45 t**.
7. **35 m jib, 31.8 m radius:** Radius 31.8 m lies between `[31.6, 2.5]` and `[32, 2.45]`. The
   next larger published radius is 32 m, so capacity = **2.45 t**. Linear interpolation would give
   `2.5 - ((31.8 - 31.6) / (32 - 31.6)) * (2.5 - 2.45) = 2.5 - 0.2/0.4 * 0.05 = 2.475 t`, which is
   not used.
8. **45 m jib, 20 m radius, 2-fall:** The exact published chart point is `[20, 3.8]`. Derived 2-fall =
   `min(2.5, 3.8) = 2.5 t` (capped), with 3.8 t retained as the underlying published 4-fall value.
9. **50 m jib, 30 m radius, 2-fall:** The exact published chart point is `[30, 2.4]`. Derived 2-fall =
   `min(2.5, 2.4) = 2.4 t`, marked derived even though it equals the 4-fall value.
10. **35 m jib, 31.6 m radius, 2-fall:** The exact published chart point is `[31.6, 2.5]`. The 4-fall value
    is 2.5 t and derived 2-fall = `min(2.5, 2.5) = 2.5 t` (the cap boundary), still marked derived.
11. **Requested 33 m jib:** The requested jib resolves downward to the published 30 m jib. On the
    30 m row, radius 22 m is the exact published chart point `[22, 3.5]`, so capacity = **3.5 t**.

## 5. Wind rule — SIMULATED, not a manufacturer rule

`capacityAt` returns the selected-reeving base capacity (published four-fall, or derived two-fall
where documented in §4A.2) and does not accept or apply wind. Wind derating is applied separately in
`evaluatePick`, after any reeving derivation. A defined per-pick `windKmh` overrides configuration wind,
including `null` to disable derating; an omitted per-pick value inherits configuration wind, and when
neither supplies a value no derating applies. At 20 km/h or above the `SIMULATED` factor 0.8 is
applied exactly once to the selected-reeving base capacity; below 20 km/h the factor is 1.0. A negative or non-finite wind is invalid:
`evaluatePick` returns a structured `INVALID` result with issue `invalid-wind` and no successful
capacity or utilisation. An unsuccessful `capacityAt` lookup is propagated as a structured `INVALID`,
`OUT_OF_RANGE` or `UNSUPPORTED` result with no successful capacity; it is not represented by `null`.

This comes from a product request that described the factor as "per EN 14439 Table 7". The project
sources do not contain that table, the 0.8 factor or the 20 km/h threshold. The rule is therefore
implemented and displayed as **SIMULATED**. It is not a certified wind-load calculation and is not
claimed to be validated against a manufacturer wind chart. It applies after the selected-reeving base
capacity is determined (after 2-fall derivation where applicable), so it does not alter any published
chart value or the derived 2-fall base capacity itself; only `adjustedCapacityT` and utilisation use
the wind-adjusted value.

## 6. Jaso J438PA.2R — two INDICATIVE luffing-jib configurations

The Jaso J438PA.2R is catalogued as **two configurations of one model**, not as two crane models:

| Catalogue id | Model id | Configuration | Type |
| --- | --- | --- | --- |
| `jaso-j438pa-2r-td-213` | `jaso-j438pa-2r` | 213 ft TD | `luffing-jib` |
| `jaso-j438pa-2r-2r-213` | `jaso-j438pa-2r` | 213 ft 2R | `luffing-jib` |

The p. 1 overview publishes jib configurations from 98 ft to 213 ft and both TD and 2R variants.
Choosing the **213 ft TD** and **213 ft 2R** rows is an **INDICATIVE project selection**: the chart
values themselves are transcribed from p. 2, but the datasheet also publishes shorter jibs, so the
configuration choice is not a manufacturer recommendation. The `defaultJibM` provenance is
`indicative` for that reason; `maxJibLengthM`, the chart and the maximum capacity keep `source`
provenance.

### 6.1 Load-chart transcription

The p. 2 charts are imperial. Catalogue values are converted with exactly:

```text
1 ft = 0.3048 m
1 lb = 0.00045359237 t
```

Page 2 prints five chart groups, identified by their head-line capacities:

| Head-line group | Configuration |
| --- | --- |
| TD 35,300 lb | TD chart, 213 ft jib row |
| TD/2R 35,300 / 70,500 lb | combined chart; 2R 70,500 lb values only on the 98-164 ft 2R jib rows |
| 2R 39,700 lb | 2R chart, 213 ft jib row |
| 2R 52,900 lb | 2R chart, 197 ft jib row |
| 2R 66,100 lb | 2R chart, 180 ft jib row |

The catalogue's 213 ft 2R entry is transcribed from the **2R 39,700 lb** chart. The 70,500 lb values
belong to the separate TD/2R combined chart and are printed only for the 98-164 ft 2R rows; that
chart's 180-213 ft rows carry TD values only. Substituting the 70,500 lb chart for the 39,700 lb chart
would apply a shorter-jib capacity to the 213 ft configuration, so the chart families must not be
mixed.

TD chart, 213 ft jib row (82 ft to 213 ft):

| Radius (ft) | Radius (m) | Capacity (lb) | Capacity (t) |
| --- | --- | --- | --- |
| 82 | 24.9936 | 35,300 | 16.0118 |
| 98 | 29.8704 | 35,300 | 16.0118 |
| 115 | 35.0520 | 33,500 | 15.1953 |
| 131 | 39.9288 | 26,500 | 12.0202 |
| 148 | 45.1104 | 21,200 | 9.6162 |
| 164 | 49.9872 | 16,800 | 7.6204 |
| 180 | 54.8640 | 13,200 | 5.9874 |
| 197 | 60.0456 | 10,100 | 4.5813 |
| 213 | 64.9224 | 7,500 | 3.4019 |

2R chart, 213 ft jib row:

| Radius (ft) | Radius (m) | Capacity (lb) | Capacity (t) |
| --- | --- | --- | --- |
| 82 | 24.9936 | 39,700 | 18.0076 |
| 98 | 29.8704 | 39,700 | 18.0076 |
| 115 | 35.0520 | 32,600 | 14.7871 |
| 131 | 39.9288 | 25,800 | 11.7027 |
| 148 | 45.1104 | 20,300 | 9.2079 |
| 164 | 49.9872 | 15,900 | 7.2121 |
| 180 | 54.8640 | 12,300 | 5.5792 |
| 197 | 60.0456 | 9,300 | 4.2184 |
| 213 | 64.9224 | 6,600 | 2.9937 |

The catalogue stores the converted metres and tonnes, with the chart point's own p. 2 provenance. The
maximum capacity is the first chart value: **16.0118 t** for TD and **18.0076 t** for 2R. The first
published radius is **24.9936 m (82 ft)** and is stored as `minRadiusM`. The imperial labels remain
the authoritative source; the metric values are conversions, not a second manufacturer table.

### 6.2 Luffing-jib safeguard

A luffing jib changes radius by changing the jib angle, not by moving a trolley along a fixed jib.
The current capacity engine models a trolley-jib crane and cannot represent that geometry. The
catalogue therefore marks both entries `craneType: "luffing-jib"`, and:

- `capacityAt` returns a structured `UNSUPPORTED` result with issue `unsupported-crane-type`
  immediately for a luffing-jib model, even for a jib/radius pair that appears in the published
  chart, and exposes no successful capacity;
- `evaluatePick` returns status `UNSUPPORTED` with issue `unsupported-crane-type`, and no capacity or
  utilisation;
- the dialog reports "not evaluated" and does not apply the trolley-jib capacity method;
- the selection matrix lists the entries but excludes them from `evaluatedCraneCount`, never counts
  them as passing, and shows a `no-supported-cranes` state when every catalogue entry is luffing-jib.

This is deliberately conservative. It prevents a luffing-jib chart from being read through a
trolley-jib formula and presented as an equivalent capacity result. Evaluating these entries needs a
luffing-geometry capacity model that is not part of this task.

### 6.3 Heights, dimensions and components

- **Height under hook:** `notStated`. The only height printed on p. 1 is **H = 237 ft**, labelled
  "Maximum height under hook without fastening". That is a without-fastening/freestanding height, not
  an overall height under hook, so it is not copied into `heightUnderHookM`.
- **Freestanding height:** **237 ft = 72.2376 m** (p. 1), stored in `freestandingHeightM` with that
  p. 1 provenance.
- **Mast width, base width, counter-jib structural length, counter-jib radius:** all `notStated` with
  a reason. The p. 1 drawing labels jib sections and heights but no mast or base width. The p. 6
  packing list's 21.7 ft length is a combined transport package, not a bare counter-jib structural
  length.
- **Heaviest erection component:** `notStated`. The pp. 6-7 packing list is a transport list, not an
  erection-component schedule, so it does not establish the heaviest single lift.
- **Combined transport package:** the packing-list line "Counterjib + Mechanisms + Reeving block +
  Auxiliary jib" is **45,310 lb = 20.5523 t**. It is stored separately in `combinedTransportPackage`
  and is **not** used as the heaviest erection component. A combined package mass is not the mass of
  any one item that has to be lifted during erection. The same packing list separately prints a
  **26,150 lb** line described as "Counterjib + Luffing mechanisms + Reeving block + Auxiliary jib".
  That is a different transport package and is not added as a catalogue entry because the schema
  stores only one combined package. Do not apply the 45,310 lb description to the 26,150 lb line or
  vice versa.

The `notStated` entries are not gaps to be filled with plausible numbers. They record that the
inspected document does not publish the value; a later source can replace them with a sourced value
and a page reference.

## 7. Validation and tests

`validateCatalogue` fails when:

- a crane number is not wrapped in `{ value, provenance }`;
- a `source` provenance names an undefined source id;
- a document source is missing a document name or a positive integer page, or an issue-comment source
  is missing a positive issue or comment ID or its attribution, or carries `document`/`page` fields;
- an `indicative` provenance has no basis;
- a `notStated` value has no reason, or a `notStated` value also carries a numeric value;
- required crane fields, dimensions or the heaviest component are missing;
- a trolley-jib crane's heaviest component is `notStated`, except for the Issue #33 models
  `potain-mc-85a` and `potain-mci85-a-b`; the JASO luffing model's documented `notStated` exception is
  also preserved;
- `standard` is `notStated`, except for the Issue #33 models `potain-mc-85a` and
  `potain-mci85-a-b`;
- the catalogue has fewer than 4 or more than 6 entries, the default crane is not
  `potain-mct-88`, or the first entry is not `potain-mct-88`;
- `craneType`, `modelId`, `modelName` or `configuration` is missing, and the JASO model is not
  `luffing-jib`;
- a model group has inconsistent names or duplicate configurations, or the JASO model does not have
  exactly two configurations;
- the tip-load table is empty, non-ascending, non-positive, increases as the jib gets longer, or
  extends beyond the maximum jib;
- a load chart is empty, malformed, non-ascending in jib or radius, has a radius beyond its jib, has a
  capacity above the crane maximum, or has a capacity that increases with radius;
- a chart row is missing `minRadiusM`, has a non-positive minimum radius, has a minimum radius beyond
  the jib length, or has a first point below the declared minimum radius;
- a chart row's jib does not match a tip-load row, or the default jib is not a published chart
  configuration;
- a combined transport package has no name, no mass, or a non-positive mass;
- crane ids are duplicated or the schema version is unsupported.

The tip-load monotonicity check allows only `1e-9 t` of floating-point noise. Equal adjacent values
are allowed; a larger tolerance would hide a real increase between published rows.

The real catalogue is validated when `src/catalogue.ts` is imported. Invalid data stops the plugin
from loading instead of producing a plausible-looking but unsourced capacity.

Tests cover all six catalogue entries, the chart lookup and its conservative step-down, the 2.7 m
minimum radius, out-of-range and invalid jibs, filtering, the `SIMULATED` wind rule (including invalid
wind), the tip-load monotonicity check, and the metre-to-millimetre boundary. The MCT 88 test values
are taken from p. 4 and the MCT 85 F5 values from p. 3, with the page noted in the test comments.
Issue #33 tests check both new model identities, exact issue-comment provenance, all 70 MC 85A and
74 MCi85 A/B source points, ascending unique radii, non-increasing capacities, endpoint tip loads,
the indicative 30 m default and the explicitly `notStated` specifications. They also cover downward
jib resolution and out-of-range rejection, exact/next-larger radius lookup without interpolation,
4-fall versus derived 2-fall fields and provenance, wind applied once after 2-fall derivation,
unsupported 2-fall rejection for MCT 88, MCT 85 F5 and both JASO configurations, requested versus
effective jib reporting and suppression of unresolved-jib height lookup and geometry.
Luffing-jib tests assert that
`capacityAt` refuses the chart, that picks are `UNSUPPORTED`, that the matrix never counts those rows
as passing or in the evaluated denominator, and that `no-supported-cranes` is reported when every
entry is luffing-jib. A guard test checks the `.gitignore` rule and confirms that no PDF under the
plugin is tracked.

### Height-check application inputs

The app's height-clearance field is optional. The sample-site prefill of **5 m** is an **INDICATIVE**
illustrative demo value: it is not a manufacturer recommendation, a site requirement, or a verified
clearance. Required hook height is `building height + clearance` only when a clearance value is
provided. If clearance is missing, the check is `NOT_CHECKED` unless the known crane hook height is
already below a known building height; that case is a definite `FAIL` because clearance would only
increase the required hook height. Missing clearance never makes a height check pass.

Height under hook and freestanding height are different values. Height under hook (Potain `Ho`) is
the crane hook level for a configuration; freestanding height is the maximum height without tie-ins.
The checked Potain datasheets state `Ho` but do not state freestanding height, so `freestandingHeightM`
remains `notStated` for those catalogue entries. Jaso J140.6.A and J160.10.A state "Maximum height
under hook without fastening" (237 ft / 72.2376 m, Jaso load-chart documents p. 1), which is treated
as freestanding height; their overall height under hook remains `notStated`.

With the 5 m sample clearance, the sample high-rise check is expected to **FAIL** by design: Tower A
is 75 m, so the required hook height is 80 m, while the sourced MCT 88 height under hook is 43.1 m
(Potain MCT 88 technical documentation, 2006 edition, p. 2 P12D mast table). No real catalogue crane
can currently `PASS` this check: the Potain cranes have no stated freestanding height, and the Jaso
entries have no stated overall height under hook. The `PASS` path is exercised only with explicitly
INDICATIVE test-crane values.

Tie-in spacing is also optional and has no sample value. If supplied, it is an **INDICATIVE** level
generation rule, not a manufacturer tie-in position or a structural design. The `0.1 m` minimum
spacing and `100` generated-level cap are software safety limits to avoid excessive calculation,
not engineering limits. Generated levels are strictly above the freestanding height and strictly
below the required hook height; for 50 m freestanding, 80 m required and 20 m spacing, the only
level is 60 m.

Unknown building heights within the slew circle never hide a definite `FAIL`, but they prevent
`PASS` and `REVIEW` because they could increase the governing requirement.

### Reconstructed validation document

`BACKLOG.md` refers to `docs/validation-calculation.txt`. No original file was present in the working
tree or in Git history. [`validation-calculation.txt`](validation-calculation.txt) is a clearly
labelled **reconstruction** created on 2026-10-28 and revised on 2026-11-10 for the corrected p. 4
chart model. It is not the recovered original and must not be cited as one. It records the MCT 88
chart lookup, step checks, the two page-4 hook tables, source discrepancies and the separate MCT 85 F5
chart spot checks. The MCT 88 PDF is present in `plugins/tower-planner/docs/` but is ignored by Git and
untracked; its SHA-256 is recorded in §2.

## 8. Reproduction

```bash
npx rstest plugins/tower-planner/test
npm run build -w tower-planner
```

The hand calculations used by the tests are written in the test comments and, for Issue #33, in
A4A.3 and [`validation-calculation.txt`](validation-calculation.txt). For the MCT 88 head-line
case: 4 t at 30 m on the 30 m jib returns 2.50 t from the p. 4 upper 5 t chart, so
`4 / 2.50 × 100 = 160 %` and the pick fails. The same arithmetic applies to the MCT 85 F5 p. 3
chart, which also returns 2.50 t at 30 m.
The JASO entries are not given a capacity head-line case because the trolley-jib engine deliberately
returns no capacity for them; their tests assert the `UNSUPPORTED` result instead.

> **Planning aid, not a certified lift plan.**

### Base ring on the plan

The **20 m** ring around the mast is an **INDICATIVE** display value from the project backlog. No
manufacturer document or standard in this file states it. It is not a safety distance, and no check
uses it. The other rings (minimum and maximum hook radius, counter-jib radius) use catalogue values.
