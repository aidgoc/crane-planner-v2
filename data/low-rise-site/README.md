# Low-rise sample site (synthetic)

**Not a real project.** Every size, load and clearance is an INDICATIVE sample value. No client data.

The 75 m tower on `data/sample-site` is taller than any crane in the catalogue with a published height under hook.
This site has buildings of 16 m and lower, so it can show a lift that fits.

| File | Use |
|---|---|
| `low-rise-site.dxf` | The site plan: DXF R2000, metres, origin at the south-west plot corner, +x east, +y north. |
| `low-rise-site.json` | Example lift and power-line clearance. |
| `generate.py` | Writes both files: `uv run --with ezdxf python generate.py` |

## What to expect with the default crane and a 30 m jib

The mast is at (40, 36), so the 30 m slew circle covers x 10–70 and y 6–66. Worked by hand:

| Item | Clear distance from the slew circle |
|---|---|
| Clinic, east, from x = 84 | 84 − 40 − 30 = 14 m |
| Houses, north, from y = 78 | 78 − 36 − 30 = 12 m |
| Road, south, edge at y = −4 | 36 + 4 − 30 = 10 m |
| Power line, x = −12 | 40 + 12 − 30 = 22 m (6 m entered as the sample clearance) |
| Borewell at (8, 64), radius 2 m | √(32² + 28²) − 30 − 2 = 10.52 m |

The height check is not part of the app yet, so it reads NOT CHECKED here too.
