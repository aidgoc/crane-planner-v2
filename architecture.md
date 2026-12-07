# Crane Planner v2 — Architecture Note (Cycle 5)

## A. Project Overview

Cycle 5 is an independent rebuild of the Crane Planner application. No code from the previous Cycle 4 repository, Chili3D, or any third-party CAD base is reused. Only the sourced data in `data/` (sample site, tower crane catalogue, mobile crane sources) may be carried forward. Existing acceptance tests may be consulted and independently restated where appropriate. No Cycle 4 implementation code may be reused.

**Planning aid, not a certified lift plan.**

This disclaimer must appear on every screen and in every report.

---

## B. Proposed Technology Stack

| Technology | Role | Licence | Status |
|------------|------|---------|--------|
| TypeScript | Application language | — | Required by BRIEF |
| Vite | Build tool & dev server | MIT | Agreed (Ajit confirmed) |
| Three.js | 3D rendering & viewport | MIT | Agreed (Ajit confirmed) |
| dxf-parser | DXF import for site model | MIT | Agreed (Ajit confirmed) |

**Note:** The stack above is proposed in the BRIEF (line 118) and confirmed by Ajit for B1/B2 integration. No additional frameworks or dependencies may be introduced without licence verification (MIT, BSD, Apache-2.0, or ISC only; GPL/AGPL/LGPL and OpenCascade prohibited). Licence labels must be verified against the actual dependency versions selected before adoption. The required licence check (`npm run license:check`) must pass in CI.

---

## C. High-Level Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    Application Shell (B5)                    │
│  Panels, ribbon, navigation, composition                     │
└──────────────────────────┬──────────────────────────────────┘
                           │
        ┌──────────────────┼──────────────────┐
        ▼                  ▼                  ▼
┌───────────────┐  ┌───────────────┐  ┌───────────────┐
│ 3D Viewport   │  │ Scene & Site  │  │ 2D Plan View  │
│ (B1)          │  │ Model (B2)    │  │ (B4)          │
│ Camera, orbit,│  │ Units (metres),│  │ Measurement,  │
│ pan, zoom,    │  │ DXF import,   │  │ overlay       │
│ scene render  │  │ coordinate sys│  │               │
└───────┬───────┘  └───────┬───────┘  └───────────────┘
        │                  │
        ▼                  ▼
┌───────────────┐  ┌───────────────┐
│ Crane Geometry│  │ Planning &    │
│ (T4)          │  │ Analysis      │
│ Procedural    │  │ Capacity,     │
│ solids,       │  │ clearance,    │
│ parametric    │  │ oversail,     │
│ dimensions    │  │ ground-bearing,│
└───────┬───────┘  │ lift checks   │
        │          └───────┬───────┘
        ▼                  ▼
┌───────────────┐  ┌───────────────┐
│ Crane         │  │ Reports &     │
│ Simulation    │  │ Persistence   │
│ (T5)          │  │ (B3, T10, M9) │
│ Motion state, │  │ Save/load,    │
│ velocity,     │  │ undo, reports │
│ pose updates  │  │ with sources  │
└───────────────┘  └───────────────┘
```

**Note:** This diagram illustrates logical module groupings, not finalized dependency directions or runtime data flow. Interfaces and data flow will be agreed by the respective owners.

### Module Responsibilities

| Module | Key Responsibilities |
|--------|---------------------|
| **Application Shell (B5)** | Panel layout, ribbon, navigation, module composition; shared state mechanism to be agreed |
| **3D Viewport (B1)** | Camera (orbit/pan/zoom), Three.js scene, renderer, interaction, disclaimer overlay |
| **Scene & Site Model (B2)** | Coordinate system, units (metres), DXF-derived site objects, scene graph |
| **Crane Geometry (T4)** | Procedural tower crane solids (MCT 88, MCT 85 F5, Jaso J438PA.2R), parametric dimensions from catalogue |
| **Crane Simulation (T5)** | Slew/trolley/hoist kinematics, velocity/acceleration limits, pose state, time integration |
| **Planning & Analysis** | Capacity at radius (T1-T3), clearance/oversail (T6-T9), placement (M8), ground bearing (M3-M4), lift check (M1-M2), 3D distance/swing sweep (M5-M7) |
| **Reports & Persistence (B3, T10, M9)** | Save/load/undo, tower/mobile reports with plan, results, sources, assumptions, disclaimer |

---

## D. Ownership and Integration Boundaries

| Owner | Primary Responsibilities |
|-------|-------------------------|
| **Puja** | B1 (viewport/camera/orbit/pan/zoom), T4 (crane solid), T5 (motion simulation) |
| **Ajit** | S1-S8 (site model), M8, M9, B2 (scene/units) |
| **Anjali** | T1-T3 (tower catalogue, pick engine), T10 (tower report), B4 (2D plan view) |
| **Namya** | T6-T9 (clearance, oversail, placement, height checks) |
| **Rushikesh** | M1-M2 (mobile crane model, lift check), B5 (app shell) |
| **Sujal** | M3-M4 (outriggers, ground bearing), B3 (save/load/undo) |
| **Abhishek** | M5-M7 (3D distance, swing sweep) |

**Integration contracts** (shared interfaces, data types, coordinate conventions) must be agreed between owners before implementation. No module owns another's data; communication is through explicit interfaces.

### Tower and 2D Plan Detail (Anjali)

This subsection adds the Tower and 2D-plan detail for T1-T3, T10 and B4. It does not change another owner's responsibilities or approve a shared interface.

**T1 — Catalogue and provenance**
- Owns the schema-v1 tower catalogue contract, catalogue validation and source provenance.
- Runtime catalogue: `data/tower/crane-catalogue.json`.
- Structured source registries are contained within the catalogue entries. `data/tower/SOURCES.md` is human-readable source documentation, not the runtime registry.
- Preserve the sourced, `INDICATIVE` and `notStated` representations.
- Validate required fields, schema version, identifiers, source references, provenance, chart structure, monotonicity and documented model-specific requirements.
- Invalid catalogue data must not produce a valid capacity or a passing pick result.
- Preserve documented `notStated` exceptions, including the JASO heaviest-component exception.
- T1 does not calculate capacity.

**T2 — Capacity and pick engine**
- Independent domain calculation module; consumes validated catalogue data.
- Select an exact published jib configuration.
- Use conservative chart lookup: when the requested radius is between published points, use the next larger published radius.
- No interpolation, extrapolation or inverse-radius approximation.
- Apply minimum-radius and capacity-plateau rules only where supported by the selected model's documented data.
- Keep the MCT 88 and MCT 85 F5 charts separate.
- Retain the JASO luffing-jib catalogue entries, but mark them unsupported by the current trolley-jib capacity engine.
- Use a `SIMULATED`/`INDICATIVE` wind assumption; it is not a manufacturer-certified wind-load rule.
- Proposed result vocabulary: `INVALID`, `OUT_OF_RANGE`, `UNSUPPORTED`, `PASS` and `FAIL`. Unsupported and invalid results must never be presented as passing.
- Utilisation is load / available capacity. Exactly 100% passes; above 100% fails, subject to valid inputs and the supported capacity check.
- T2 does not render or assemble reports.

**T3 — Source resolution and validation evidence**
- Owns source-discrepancy resolution and hand-worked validation evidence. It is not a runtime calculation stage.
- The adopted MCT 88 capacity model is the upper 5 t hook table on datasheet PDF page 4. The 30 m tip capacity is 2.50 t. The 2.70 t and historical 2.54 t values are not inputs to the adopted model.
- Refer to `data/tower/SOURCES.md` and the separately prepared T3 validation evidence (`data/tower/validation-calculation.txt`, not yet on `main`) for detailed calculations.
- Preserve unresolved source issues, including the MCT 88 P12D/ZC 2030 pairing, edition metadata, erection-component confirmation, JASO gaps and exception, and PDF redistribution rights.
- Do not claim independent manufacturer PDF verification.

**T10 — Tower report**
- Assembles plan, results, sources, assumptions and the exact disclaimer: "Planning aid, not a certified lift plan."
- Consumes existing calculation results. It does not recalculate capacity or clearance.
- The proposed B4 plan output interface remains subject to owner agreement.
- Unsupported, invalid and unperformed checks must not be presented as passing.

**B4 — 2D top plan view and measurement**
- Owns top-down visualization and distance measurement in metres.
- Uses the shared B2 site model as the geometry source.
- Does not duplicate DXF parsing or clearance calculations.
- Provides a proposed plan output for T10.
- Proposed T6-T9 overlays remain subject to owner agreement.
- Tower-only versus shared tower/mobile scope remains unresolved.

**Proposed tower data flow**

```text
Catalogue JSON -> T1 validation -> T2 capacity/pick -> T10 report
B2 site model -> B4 plan/measurement -> proposed T10 plan output
B3 document state supplies selection/placement.
B5 hosts the relevant modules.
T6-T9 may supply clearance/placement results for B4 overlays and T10 reporting.
T3 provides source-resolution documentation, not a runtime calculation stage.
```

This flow is PROPOSED. It does not approve any cross-owner interface, snapshot format or dependency direction.

**Acceptance evidence**

These are expected acceptance results, not executed test results.

T1 cited MCT 88 lookups:
- 30 m jib, 20 m radius -> 3.90 t.
- 30 m jib, 28 m radius -> next larger 29 m -> 2.50 t.
- 52 m jib, 39.20 m radius -> next larger 40 m -> 1.55 t.

T2 explicit 11 December hand-worked case:
- MCT 88, 30 m installed jib, 30 m hook radius.
- 4.00 t requested load, 2.50 t available capacity without derating.
- 160% utilisation; expected FAIL.

Source attribution: MCT 88 2006 datasheet, PDF p. 4, upper 5 t hook table, as documented in `data/tower/SOURCES.md`.

Proposed tests cover catalogue and provenance validation, exact and conservative step lookup, radius and wind boundaries, unsupported crane configurations, utilisation and pick verdict boundaries, report contents and disclaimer, and B4 distance measurement in metres.

---

## E. Engineering Constraints

- **No code reuse** from Cycle 4, Chili3D, or previous plugins (BRIEF lines 12, 22).
- **No invented numbers.** Every planning value requires a cited source (document + page) or explicit `INDICATIVE` label in data and UI (BRIEF lines 119-121).
- **Disclaimer** on every screen and report: "Planning aid, not a certified lift plan." (BRIEF line 122).
- **Hand-worked test** for every calculation (BRIEF line 123).
- **Protected main branch.** Changes via feature branches and PRs (BRIEF line 124).
- **PR approval** must come from a member of a different team and must be against the latest commit (BRIEF line 124).
- **Licence policy:** MIT, BSD, Apache-2.0, ISC only. GPL/AGPL/LGPL and OpenCascade prohibited. `npm run license:check` in CI (BRIEF lines 117-118).
- **No production/client data** (BRIEF line 126).
- **Commits under own name** (BRIEF line 127).

---

## F. Milestones and Delivery Approach

| Date | Milestone |
|------|-----------|
| **Fri 4 Dec 2026** | `architecture.md` present; `license:check` passes; live build with orbitable 3D viewport (B1) |
| **Fri 11 Dec 2026** | Check-in 1 (go/no-go): S1-S3, B2/B5 skeletons, T1-T2, T6, M1, M3 hand cases pass |
| **Fri 18 Dec 2026** | Check-in 2: S4, S6-S8, T5 velocity hand case, T7-T9, M2, M4, M6-M8, B4 |
| **Fri 25 Dec 2026** | Holiday — no live build |
| **Tue 29 Dec 2026** | Feature freeze: all P1/P2 tests pass; reports (T10, M9) complete with disclaimer |
| **Mon 4–Wed 6 Jan 2027** | Validation: rerun all tests, verify INDICATIVE labels, unit round trips |
| **Fri 8 Jan 2027** | Final demo — Harsh decides on production replacement |

Priority if time runs short: P1 (never cut) → P2 → P3 (cut first).

---

## G. Open Architecture Decisions

| Decision | Description | Relevant Owners |
|----------|-------------|-----------------|
| **Crane pose interface** | Shared type for simulation pose (slew, trolley radius, hook height, timestamp) consumed by viewport, clearance, oversail. | Puja (T5, B1), Namya (T6-T9) |
| **Scene/site data contract** | Schema for DXF-derived objects (boundary, footprints, heights, hazards) shared between site model, viewport, and analysis. | Ajit (B2, S1-S8), Puja (B1), Namya (T6-T9) |
| **Catalogue limits representation** | Velocity/acceleration limits not in catalogue. Whether to use `INDICATIVE` defaults or extend schema. | Anjali (T1), Puja (T5) |
| **Mobile crane ↔ viewport integration** | Whether mobile crane (M1-M2) uses same viewport/renderer or separate; shared geometry base. | Rushikesh (M1-M2, B5), Puja (B1) |
| **T4 crane geometry scope** | Confirm whether T4 requires full procedural geometry for the Jaso luffing configuration, in addition to the two hammerhead cranes. | Puja (T4), Anjali (catalogue scope) |
| **Hook-radius calculation ownership** | Confirm which module owns hook-radius calculation and the shared coordinate-to-radius convention used by tower capacity, geometry and clearance. | Anjali (T2), Puja (T4), Ajit (B2) |
| **B4 plan scope and interfaces** | Decide whether B4 is tower-only or shared tower/mobile; agree the B2 geometry source, T6-T9 overlays and T10 plan-output interfaces. | Anjali (B4), Ajit (B2), Namya (T6-T9), Rushikesh (M1-M2) |
| **T10/M9 report conventions** | Agree shared report content and presentation for sources, assumptions, results, print/export and disclaimer. | Anjali (T10), Ajit (M9), Rushikesh (B5), Sujal (B3) |
| **B3/B5 integration** | Agree document selection/placement state and module composition interfaces between B3, B5 and the consuming modules. | Sujal (B3), Rushikesh (B5), Anjali (B4, T10), Ajit (B2, M8) |

**Resolved (Ajit confirmed for B1/B2):**
- **Coordinate convention:** Application world coordinates are X-East, Y-North, Z-Up. B2 provides coordinates in this convention. B1 owns the internal conversion to Three.js Y-Up.
- **Unit convention:** All shared positions, dimensions, and tests use metres (m). Inside the viewport, 1 Three.js unit = 1 metre. Any millimetre conversion required by a module must remain inside that module's boundary.

These decisions must be resolved by the relevant owners before dependent implementation begins.

---

*End of architecture note. This document reflects BRIEF.md as of commit 6d67c4e. It proposes architecture boundaries; it does not prescribe implementation details.*