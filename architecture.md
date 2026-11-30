# Crane Planner V2 — Initial Team Architecture Draft

**Status:** Initial draft, not approved. **Confirmed** items cite `BRIEF.md`; **Proposed** items require agreement.

## Architecture principles

- **Confirmed:** clean-slate browser TypeScript application; no V1 implementation code or Chili3D/third-party CAD base.
- **Proposed:** separation of domain calculations, site model, application state, visualization and reporting.
- **Confirmed:** source-backed values, consistent metres, conservative calculations, and exact disclaimer "Planning aid, not a certified lift plan." on every screen and report.

## Base module ownership

| Item | Description | Owner | Backup |
|---|---|---|---|
| B1 | 3D viewport, camera, orbit/pan/zoom | Puja | Abhishek |
| B2 | Scene and units model. Site data and all tests use metres; the renderer may scale internally | Ajit | Namya |
| B3 | Document save/load and undo | Sujal | Ajit |
| B4 | 2D top plan view and measurement | Anjali | Namya |
| B5 | App shell, panels, ribbon | Rushikesh | Puja |

## Tower and 2D plan — Anjali

T1/T3 own schema-v1 catalogue, source registry, validator; preserve per-field provenance; separate catalogue from capacity logic. T2 owns conservative chart-based capacity: exact published jib selection, documented radius limits, no interpolation or extrapolation, SIMULATED wind assumption, and explicit INVALID, OUT_OF_RANGE, UNSUPPORTED, PASS and FAIL results. B4 uses shared B2 site model as geometry source for top-down visualization and distance measurement, exports plan snapshot for T10; it does not duplicate DXF parsing or clearance calculations. T10 assembles plan, results, sources, assumptions, disclaimer without recalculation. Depends on B2 Ajit, B3 Sujal, B5 Rushikesh, T6–T9 Namya. Confirmed ownership covers T1–T3, T10 and B4; boundaries and interfaces remain proposed.

## Data flow (Proposed)

Catalogue → T1/T3 → T2 → T10. B2 → B4. B3 document state supplies selection/placement; B5 hosts modules/print. T6–T9 clearance/placement feed B4 overlays and T10. T10 consumes B4 snapshot/results; no recalculation. Interfaces pending team agreement.

## Testing and licences

- **Confirmed:** every calculation has a hand-worked test. T2 must return FAIL for 4 t at 30 m: MCT 88, 30 m installed jib, 30 m hook radius, 2.50 t rated, 160% utilisation (MCT 88 2006 datasheet p. 4, upper 5 t hook chart, per `data/tower/SOURCES.md`).
- **Proposed:** validator-negative, radius/wind boundary, source/provenance, report/disclaimer, plan-measurement tests.
- **Confirmed:** dependencies are MIT, BSD, Apache-2.0 or ISC only; GPL/AGPL/LGPL and OpenCascade excluded. `npm run license:check` runs in CI on every PR. Every PR needs other-team approval on the latest commit; `main` is protected.
- No test/licence pass claimed (no scaffold).

## Open decisions

- Ratify proposed Vite/Three.js/dxf-parser stack.
- Assign scaffold/licence-check ownership.
- Agree shared B2/B3/B4/B5 site/state interfaces.
- Assign hook-radius calculation ownership.
- Decide B4 tower-only or shared tower/mobile scope.
- Agree shared T10/M9 report conventions.
