# Crane Planner v2: rebuild brief (Cycle 5)

**Demo: Fri 8 Jan 2027.** Planning aid, not a certified lift plan.

## Scope

Rebuild the whole Crane Planner from scratch:

- Every item in the old `BACKLOG.md`, with the same acceptance tests and owners: site model S1-S8, tower T1-T10 and mobile M1-M9.
- Five base items (B1-B5 below) that Chili3D used to provide.

The old repo `aidgoc/crane-planner` and craneplan.dgoc.in stay up, unchanged, until this build passes validation.

**What you may reuse:**

- The sourced data in `data/`, with its citations kept intact:
  - the sample site
  - the tower crane catalogue and its SOURCES
  - the mobile crane SOURCES
- The old acceptance tests, which you may read and restate.

**What you may not reuse:** any code. That covers Chili3D and the old repo, including your own plugin code.

## Base items (owner / backup)

| Item | Owner | Backup |
|---|---|---|
| B1 3D viewport, camera, orbit/pan/zoom | Puja | Abhishek |
| B2 Scene and units model. Site data and all tests use metres; the renderer may scale internally | Ajit | Namya |
| B3 Document save/load and undo | Sujal | Ajit |
| B4 2D top plan view and measurement | Anjali | Namya |
| B5 App shell, panels, ribbon | Rushikesh | Puja |

The backlog items keep their old owners:

- **Ajit:** S1-S8, M8 and M9.
- **Anjali:** T1-T3 and T10.
- **Puja:** T4 and T5.
- **Namya:** T6-T9.
- **Rushikesh:** M1 and M2.
- **Sujal:** M3 and M4.
- **Abhishek:** M5-M7.

## Priority if time runs short

- **P1, never cut:** units, capacity at radius, oversail/power-line clearance, minimum distance, pad reactions, disclaimer.
- **P2:** reports, motion sim, swing sweep.
- **P3:** underlay calibration and stretch items.

Fri 11 Dec is the go/no-go point. If that check-in misses its bar, Harsh decides whether to cut P3.

## Milestones (Fridays unless noted)

Dates moved on 24 Nov for end-semester exams (last paper 3 Dec). The demo date is unchanged.

### Fri 4 Dec: start

- This repo has `architecture.md`, giving the module boundaries and the B1-B5 owners.
- `npm run license:check` passes, and fails on any GPL/AGPL/LGPL dependency.
- A live build opens a 3D viewport that you can orbit (B1).

### Fri 11 Dec: check-in 1 (site, base and calculation cores; go/no-go)

- **S1:** `data/sample-site/sample-site.dxf` loads. The 90 x 72 m boundary closes as a loop, the NE corner is a true R10 arc, and the area is within 0.5% of the value worked out by hand.
- **S2:** a 40 m edge reads back as 40.000 m.
- **S3:** Tower A gives a volume of 66,000 m³ before the podium.
- **B2, B5:** skeletons working.
- **T1:** the catalogue validator passes, and the cited MCT 88 lookup is correct.
- **T2:** a pick of 4 t at 30 m gives FAIL.
- **T6:** the clearance kernel passes its edge cases.
- **M1:** the radius and capacity hand cases pass.
- **M3:** the symmetric W/4 case and the offset moment case pass.

### Fri 18 Dec: check-in 2

- **Site:**
  - S4: project save then load returns identical data.
  - S6: a 10 x 10 m polygon gives 100 m², vertex edit works, and undo works (needs B3).
  - S7: report skeleton in place.
  - S8: one example validates against the schema.
- **Tower:**
  - T5: the velocity hand case passes.
  - T7: rings update live.
  - T8: oversail messages appear.
  - T9: the 75 m height check and the tie-in list work.
- **Mobile:**
  - M2: the lift check matches the hand calculation.
  - M4: pad pressure and the stability verdict work.
  - M6: minimum distance is within 0.1 m.
  - M7: the worst point along the swing is reported.
  - M8: placement updates live across shared state.
- **Base:**
  - B4: the plan view measures distances.

### Fri 25 Dec

Holiday. No live build that week.

### Tue 29 Dec: feature freeze

- Every P1 and P2 acceptance test passes.
- Both reports (T10, M9) show the plan, results, sources, assumptions and disclaimer.
- After this date, only bug fixes and report polish.

### Mon 4 to Wed 6 Jan: validation

- Rerun every acceptance test on the release candidate.
- Check the INDICATIVE labels and the unit round trips.

### Fri 8 Jan: demo

Harsh decides whether this build replaces craneplan.dgoc.in.

## Rules

- **Language:** TypeScript.
- **Licences:** only MIT, BSD, Apache-2.0 or ISC dependencies. No OpenCascade. The licence check runs in CI on every PR.
- **Proposed stack:** Vite, Three.js and dxf-parser (all MIT).
- **No invented numbers.** Every crane spec, load value, standards clause or clearance distance needs either:
  - a cited source (document and page), or
  - the label `INDICATIVE` in both the data and the UI.
- **Disclaimer:** "Planning aid, not a certified lift plan." appears on every screen and in every report.
- **Tests:** every calculation has tests, including at least one case worked out by hand in a test comment.
- **PRs:** every PR needs one approval from someone in the *other* team, on the latest commit. `main` is protected.
- **Live builds:** one every Friday.
- **Data:** no production or client data.
- **Commits:** commit under your own name.
