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

**Resolved (Ajit confirmed for B1/B2):**
- **Coordinate convention:** Application world coordinates are X-East, Y-North, Z-Up. B2 provides coordinates in this convention. B1 owns the internal conversion to Three.js Y-Up.
- **Unit convention:** All shared positions, dimensions, and tests use metres (m). Inside the viewport, 1 Three.js unit = 1 metre. Any millimetre conversion required by a module must remain inside that module's boundary.

These decisions must be resolved by the relevant owners before dependent implementation begins.

---

*End of architecture note. This document reflects BRIEF.md as of commit 6d67c4e. It proposes architecture boundaries; it does not prescribe implementation details.*