# Mobile planner sources

> Planning aid, not a certified lift plan.

The source for the chart is the official **Grove GMK5250L-1 Product Guide,
printed page 17**:
<https://www.manitowoc.com/media/15016/download>.

The official PDF metadata identify the document as
`2025-02-11_KB_MTW_PG_GMK5250L-1_V2.indd`, created on 2025-03-04 08:59:40
+01:00 by Adobe InDesign 20.1 and produced by Adobe PDF Library 17.0. The
page-17 chart heading confirms the configuration: 80 t counterweight, 7.8 m
outrigger width, 360° working sector, and EN 13000.

The M1 data file transcribes the 28 non-blank cells across the listed boom
lengths and radii below. These cells were checked against the manufacturer
chart. Null cells remain unavailable; lookup is exact-cell only and does not
interpolate, extrapolate, round, or select a nearby radius. The PDF is not
bundled with this project.

| Number | Use | Source | Status |
| --- | --- | --- | --- |
| Grove GMK5250L-1 | Crane name | Grove GMK5250L-1 load chart, page 17 | VERIFIED |
| 2025-02-11_KB_MTW_PG_GMK5250L-1_V2.indd | PDF title | Manufacturer PDF metadata, page 17 | VERIFIED |
| 0.8 m | Pivot offset (horizontal distance from slew centre to boom foot; not used in M1) | Legacy Cycle 3 `craneModel.js` KIT; default in M6 | INDICATIVE, not used in M1 |
| 2.5 m | Boom pivot height above ground `z = 0` (carrier chassis height; not a manufacturer dimension) | Assumed carrier chassis height, not from a manufacturer data sheet or other cited document; default in M6 (`INDICATIVE_BOOM_PIVOT_HEIGHT_M`) | INDICATIVE / ASSUMPTION |
| 1e-9 m (`MOBILE_CRANE_RADIUS_MATCH_TOLERANCE_M`) | Solver floating-point matching tolerance only; not a manufacturer chart value or engineering allowance; not for interpolation or general radius rounding | M1 exact chart-radius matching | INDICATIVE |
| 13.3 m, 23.6 m, 38.0 m, 52.4 m, 70.0 m | Boom length rows | Grove GMK5250L-1 load chart, p. 17 | VERIFIED |
| 5 m, 8 m, 10 m, 11 m, 12 m, 15 m, 20 m, 30 m | Radius columns | Grove GMK5250L-1 load chart, p. 17 | VERIFIED |
| 121.0, 84.5, 64.5 t | 13.3 m boom, radii 5/8/10 m | Grove GMK5250L-1 Product Guide, Manitowoc, printed p. 17 | VERIFIED |
| 111.0, 83.5, 68.0, 62.0, 57.0, 45.0, 27.0 t | 23.6 m boom, radii 5/8/10/11/12/15/20 m | Grove GMK5250L-1 Product Guide, Manitowoc, printed p. 17 | VERIFIED |
| 59.0, 58.5, 53.0, 50.5, 47.5, 40.0, 30.5, 17.2 t | 38.0 m boom, radii 5/8/10/11/12/15/20/30 m | Grove GMK5250L-1 Product Guide, Manitowoc, printed p. 17 | VERIFIED |
| 31.0, 31.0, 31.0, 28.5, 23.5, 15.0 t | 52.4 m boom, radii 10/11/12/15/20/30 m | Grove GMK5250L-1 Product Guide, Manitowoc, printed p. 17 | VERIFIED |
| 14.5, 14.5, 14.5, 12.1 t | 70.0 m boom, radii 12/15/20/30 m | Grove GMK5250L-1 Product Guide, Manitowoc, printed p. 17 | VERIFIED |
| User inputs | Total weight W, length spread L, width spread B, eccentricity | Backlog item M3 specification (no invented crane dimensions) | USER INPUT / PARAMETER |
| Rigid plate statics: R_i = W/4 ± W*e_x/(2L) ± W*e_y/(2B) | Pad reaction equilibrium model | Classical statics equilibrium: sum F_z = W, sum M_x = W*e_y, sum M_y = W*e_x | STANDARD STATICS |
| Outrigger footprint coordinates (FL, FR, RL, RR) | 4-pad positions and bounding polygon (M3) | getOutriggerFootprint analytical transformation: cx ± L/2, cy ± B/2 | STANDARD GEOMETRY |
| Pad plate thickness (0.1 m), beam cross-section (0.3 m x 0.4 m) | 3D visual geometry for outrigger pads & beams | Indicative structural proportions for CAD site visualization | INDICATIVE |
| Ground bearing pressure p = R / A | Pad bearing pressure (M4) | Standard contact pressure: reaction R (tonnes) divided by pad area A (m²) | STANDARD STATICS |
| Allowable bearing capacity q_allow | User-entered allowable soil bearing capacity (t/m²) for PASS/FAIL comparison | Backlog item M4 specification: user input, not an invented soil value | USER INPUT / PARAMETER |
| Standard gravity g = 9.80665 kN/t | Conversion factor t/m² to kPa | BIPM / SI definition of standard gravity | VERIFIED |
| Tipping: any pad reaction < 0 | Uplift / stability detection (M4) | Classical statics: negative reaction = loss of contact = incipient overturning | STANDARD STATICS |
| Tower A: [25,20]..[65,42], 75 m; Tower B: [50,54]..[70,68], 45 m; Podium: [15,12]..[75,50], 9 m | Site building obstacles | public/sample-site/sample-site.json | SYNTHETIC / SAMPLE SITE |
| Power line at x = -9.0 m, 22 kV, clearance limit 6.0 m | Overhead power line hazard | public/sample-site/sample-site.json, "clearance_note" | INDICATIVE |
| Power line vertical wall extents (Y ±200 m about the crane slew centre, Z 0–200 m) | Geometric model for power line hazard | Conservative large bounding extent (wire height not in sample data) | INDICATIVE / ASSUMPTION |
| Building solid = bounding box of the footprint, z 0 to `heightM` | Geometric model for buildings in M6/M7 | Simplification: conservative for L-shaped or rotated buildings (a boom in the empty notch of an L reports a gap to the box, so a FAIL there may not be a real collision) | ASSUMPTION |
| Only the boom (a flat-ended cylinder) is checked | Scope of M6/M7 | Carrier body, counterweight and load are not modelled | ASSUMPTION |
| Building clearance limit (default 2.0 m in tests) | Minimum safe distance to buildings | User-supplied parameter / test input (not from standard) | USER INPUT / PARAMETER |
| Boom radius (e.g. 0.5 m in tests) | Boom cylinder geometry | User-supplied parameter (not in crane load chart) | USER INPUT / PARAMETER |
| Swing sweep step 2 deg to 5 deg; 10 cm tolerance between steps | M7 sampling step and acceptance tolerance | BACKLOG.md, item M7 | PROJECT REQUIREMENT |
| MAX_SWEEP_SAMPLES = 5000 | Largest number of slew angles in one sweep (guard against a tiny step) | Project limit, chosen so 360 deg at 0.1 deg is allowed; not from a standard | INDICATIVE / ASSUMPTION |
| Refinement target allowance 0.01 m (`REFINEMENT_TARGET_ALLOWANCE_M`) | M7: interval bisection stops once candidate intervals have between-sample allowance ≤ 0.01 m (< 10 cm M7 bar) | M7 solver setting in `src/mobile/swingSweep.ts`; not crane or site data | INDICATIVE |
| Touch tolerance 1e-9 m (`TOUCH_TOLERANCE_M`) | M5: a gap at or below this is reported as touching (`distance` 0, `collides` true) | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Convergence tolerance 1e-9 m (`CONVERGENCE_TOLERANCE_M`) | M5: the distance search stops when its upper and lower bounds agree within this | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Iteration cap 200 (`MAX_ITERATIONS`) | M5: guard against an endless loop; if it is reached, the lower bound is returned (it can under-report the gap, never over-report it) | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Weight tolerance 1e-12 (`WEIGHT_TOLERANCE`) | M5: numerical tolerance on barycentric weights when testing whether the closest point lies inside a sub-simplex | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Linear solver pivot threshold 1e-14 | M5: `solveLinear` treats a pivot smaller in magnitude than this as singular (`undefined`) | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Repeated-support threshold 1e-24 m² | M5: squared-distance guard in `distanceCylinderBox` (`1e-12 m` apart) treating a new support point as already in the simplex | M5 solver setting in `src/geometry/distance.ts`; not crane or site data; not from a standard | INDICATIVE |
| Between-samples allowance 2 sqrt(L^2 + r^2) sin(gap / 4) | Largest distance a boom point moves between a sampled slew angle and the angle halfway to the next sample; lower bound for the whole swing | Plane geometry: rotation about the vertical line through the boom foot (chord 2 d sin(delta / 2)); distance between solids is 1-Lipschitz in point movement | STANDARD GEOMETRY |
| M7 acceptance pose: pivot (10, 10, 0) m, boom 12 m, radius 0.5 m, Tower A corner (25, 20) m | Hand-calculated 6.017 m minimum (D - sqrt(L^2 + r^2)) | Test inputs; Tower A from public/sample-site/sample-site.json | USER INPUT / SAMPLE SITE |

Blank cells on page 17 remain `null` in the implementation and are not treated as
fabricated values. The exact chart configuration is full outriggers, 7.8 m track
width, 360 degrees, 80 t counterweight, EN 13000.

## M1 capacity and radius limitations

The working radius is the horizontal distance from the crane rotation axis to
the load line. M1 does not apply the legacy 0.8 m offset. The radius calculation
only measures between caller-supplied plan coordinates; it does not determine
the load-line position, so callers must supply the correct coordinates.

The Product Guide is general reference information, not a replacement for the
actual crane's operating load chart and operating instructions. Capacity lookup
uses exact cells only: blank cells, unlisted boom lengths, unlisted radii, and
unsupported chart configurations return not available.
