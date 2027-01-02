# v1 release status

Audit of `main` at 7772fcb on 30 Dec 2026 against the BRIEF.md acceptance tests (detailed wording from the old BACKLOG).

Planning aid, not a certified lift plan.

**Checks run on 7772fcb:** `npx tsc --noEmit` clean; `npx vitest run` 1,123 of 1,123 tests in 38 files pass; `npm run license:check` passes (65 packages, all MIT/BSD/Apache-2.0/ISC); `npm run build` passes (one 918 kB JS bundle, Vite chunk-size warning).

Status key:
- **PASS**: implemented, tested, and reachable in the app (or the acceptance is test-only).
- **PARTIAL**: the calculation is tested, but the app does not use it, or part of the acceptance is missing.
- **MISSING**: no implementation.

## Summary

- 33 items: 19 PASS, 11 PARTIAL, 3 MISSING (S5, M2, M9).
- **P1 gaps:** mobile capacity at radius and pad reactions are tested modules that the app never calls (`src/mobile/capacity.ts`, `outriggers.ts`, `groundBearing.ts`, `placementState.ts`). The mobile lift check (M2) does not exist.
- **P2 gaps:** no mobile report (M9); save, open and undo are not wired, so a page refresh loses the plan.
- **Freeze bar (29 Dec):** missed. The tower report (T10) is done; the mobile report (M9) is not.

## Acceptance items

| Item | P | Status | Evidence | Gap / issue |
|---|---|---|---|---|
| S1 DXF import | P1 | PASS | `test/siteDxf.test.ts` "S1: loads sample-site.dxf ..."; Site panel DXF open | |
| S2 Units | P1 | PASS | `test/scene.test.ts` "S2 hand check: 40 m edge reads back as 40.000 m ..." | |
| S3 Buildings extruded | P2 | PASS | `test/siteDxf.test.ts` "S3: Tower A produces volume 66,000 m^3 ..." | |
| S4 Project file round trip | P2 | PARTIAL | `test/siteProjectS4S6S8.test.ts` "S4 ... save then load returns identical SiteScene data" | No Save / Open in the app. #51 |
| S5 Underlay and 2-point calibration | P3 | MISSING | no code | #56 |
| S6 Polygon draw, edit, undo | P2 | PARTIAL | `test/siteProjectS4S6S8.test.ts` "S6 - hand check: 10 x 10 m polygon ..." | No draw or edit tool in the app. #52 |
| S7 Shared report helper | P2 | PARTIAL | `test/reportS7.test.ts` | Used by the tower report only (mobile report missing, #50) |
| S8 Hand-off schema | P3 | PASS | `test/siteProjectS4S6S8.test.ts` "S8 ... example validates against S8 contract" | |
| T1 Catalogue and validator | P1 | PASS | `test/tower/catalogue.test.ts` "real catalogue acceptance", "rejects a missing indicative basis"; `test/tower/capacity.test.ts` "MCT 88 published-chart acceptance" | |
| T2 Pick engine | P1 | PARTIAL | `test/tower/pick.test.ts` "December 11 acceptance" (4 t at 30 m = FAIL) | App checks one pick; no pick list or passing-cranes list. #53 |
| T3 MCT 88 source discrepancy | P1 | PASS | `data/tower/validation-calculation.txt` section C; `data/tower/SOURCES.md` | |
| T4 Parametric crane solid | P2 | PASS | `test/craneLayer.test.ts` "a 40 m jib is exactly 10 m longer than a 30 m jib" | |
| T5 Motion sim | P2 | PARTIAL | `test/tower/simulation.test.ts` "T5 - stepSimulation: hand calculation case ..." | Not in the app; the BACKLOG 10 m to 30 m trolley case is not tested. #54 |
| T6 Clearance kernel | P1 | PASS | `test/geometry/clearance2d.test.ts` "T6 acceptance cases" | |
| T7 Rings, live update | P1 | PASS | `test/plannerController.test.ts` "moves the crane, its rings and the results while dragging on the plan" | |
| T8 Oversail messages | P1 | PASS | `test/planning/towerPlan.test.ts` "asks for permission, never fails, over a neighbour that allows it" | Wording differs slightly from BACKLOG ("by 2.00 m"); no issue |
| T9 Height and tie-ins | P1 | PASS | `test/planning/towerPlan.test.ts` "T9 ..." (three cases) | No catalogue crane states a freestanding height, so the check is REVIEW by design |
| T10 Tower report | P2 | PASS | `test/towerReport.test.ts`; "Open report" | |
| T11 Configurable lift load | P1 | PASS | `test/tower/liftLoad.test.ts`; `test/plannerController.test.ts` "checks the payload alone or the total suspended load, as chosen" | |
| M1 Mobile capacity and radius | P1 | PARTIAL | `test/mobile/capacity.test.ts` verified chart cells incl. 70 m / 30 m | App never looks up mobile capacity (#43); pivot offset defined twice (#49) |
| M2 Mobile lift check | P1 | MISSING | no code | #49 |
| M3 Pad reactions | P1 | PARTIAL | `test/mobile/outriggers.test.ts` "symmetric W/4 case ...", "offset moment case ..." | Not in the app. #43 |
| M4 Ground bearing verdict | P1 | PARTIAL | `test/mobile/groundBearing.test.ts` | Not in the app. #43 |
| M5 Distance dry run | P1 | PASS | `test/geometry/distance.test.ts` | |
| M6 Boom and load solids, min distance | P1 | PARTIAL | `test/mobile/minDistance.test.ts` "20 m boom on sample site matches hand-worked ..." | Min distance passes; no load solid is drawn or checked. #55 |
| M7 Swing sweep | P2 | PASS | `test/mobile/swingSweep.test.ts` "M7 hand-worked acceptance case ..." | |
| M8 Placement and shared state | P1 | PARTIAL | `test/mobilePlacementM8.test.ts` | Store never used by the app; only clearance updates live; no drag. #43, #55 |
| M9 Mobile report | P2 | MISSING | no code | #50 |
| B1 3D viewport | P1 | PASS | `src/viewport/tests/Viewport.test.ts` | |
| B2 Scene and units | P1 | PASS | `test/scene.test.ts` | |
| B3 Save, load, undo | P2 | PARTIAL | `test/document/b3Document.test.ts` | Not wired. #51 |
| B4 Plan view, measurement | P2 | PASS | `src/viewport/tests/measurement.test.ts` | |
| B5 App shell | P1 | PASS | `test/appShell.test.ts` | Explorer is a static placeholder (#36) |
| Disclaimer | P1 | PASS | `test/appShell.test.ts`, `test/reportS7.test.ts` | Constant defined twice (`app-shell.ts`, `scene/units.ts`) |

## Open work by owner

- **Interns:** #33 Anjali, #34 Puja, #35 Rushikesh, #36 Sujal, #37 Namya, #38 Ajit (PR #48, review posted 30 Dec), #40 and #43 Abhishek. #43 carries most of the mobile P1 gap.
- **Unowned, to build:** #49 M2 (P1), #39 (P1), #50 M9 (P2), #41, #42 (P2), #51 save/open/undo (P2), then #53, #54, #55, #52, #44, #45, #56.

## To sell

Recommendations only; nothing here is built without a decision.

| Item | Now | Recommendation |
|---|---|---|
| Load-chart data rights | `data/tower/SOURCES.md`: no redistribution licence verified; one tower PDF is a commercial document. Chart values ship in the public JS bundle | **Blocker.** Get written permission from each manufacturer, or ship without built-in charts and let the user enter or import their own (#34). Add a non-affiliation line for manufacturer names |
| Code licence | `package.json` says MIT; no LICENSE file; repo public | **Blocker.** Decide: keep public as open source, or make the repo private with a proprietary licence and EULA. Stop shipping source maps (3.9 MB) either way |
| Disclaimer and terms | One-line disclaimer on screen and in the tower report | Add terms of use (limit of liability, qualified person must approve every lift, verify against the manufacturer chart) and an accept screen on first use; same text in every report |
| INDICATIVE labels | Data carries SOURCED / INDICATIVE; UI shows it as free text | Consistent badges and a legend (#37); a Sources page listing each document and page |
| Saving work | None; a refresh loses the plan | Treat #51 as required for sale |
| Catalogue size | 3 tower crane models, 1 mobile crane | User-supplied charts (#34) before adding models |
| Branding | "WORKSPACE V2", "Not connected", "?" profile, "B1 viewport" text, a test cube, console banner | #36; add product name, version and support contact |
| Onboarding | Two sample sites; no guide or help | #35, plus a one-page user guide |
| Browser support | ES2022 build, WebGL required, no fallback message | State supported browsers (current Chrome, Edge, Firefox, Safari); show a clear message when WebGL is missing |
| Performance | 918 kB JS (225 kB gzip), one chunk | Acceptable; #45 to split the 3D viewer |
| Privacy | No network calls, analytics or storage; site plans never leave the browser | State this in a privacy note; it is a selling point |
| Accounts, login, payment | Static site, no backend | Cheapest path: sell a licensed build or per-seat licence key with local project files. Accounts need an auth provider, a project store, payments (Razorpay for INR invoices with GST) and a tenant admin; scope only after the first paying client |
