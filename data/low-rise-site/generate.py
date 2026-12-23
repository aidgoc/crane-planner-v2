"""Synthetic low-rise sample site. Not a real project.

Writes low-rise-site.dxf (R2000, metres, origin = SW plot corner) and low-rise-site.json
(example lift and power-line clearance, which the DXF cannot hold).
Run: uv run --with ezdxf python generate.py
"""
import json
from pathlib import Path

import ezdxf

OUT = Path(__file__).parent
PLOT_W, PLOT_D = 80.0, 72.0
ROAD_Y = (-16.0, -4.0)
POWER_X = -12.0

LAYERS = {
    "SITE_BOUNDARY": 1, "BUILDING_PROPOSED": 5, "NEIGHBOUR": 9, "ROAD": 3, "POWER_LINE": 6,
    "NO_GO": 1, "SUPPLY_ZONE": 2, "TEMP_WORKS": 4, "ANNOTATION": 7,
}

# layer, label (the importer reads the trailing height), x from, y from, x to, y to
FOOTPRINTS = [
    ("BUILDING_PROPOSED", "BLOCK A  G+4  16.0 m", 14, 20, 32, 52),
    ("BUILDING_PROPOSED", "BLOCK B  G+3  13.0 m", 48, 24, 66, 48),
    ("TEMP_WORKS", "SITE OFFICE  3.0 m", 66, 62, 76, 68),
    ("NEIGHBOUR", "NEIGHBOUR - CLINIC  9.0 m  (NO OVERSAIL)", 84, 22, 104, 46),
    ("NEIGHBOUR", "NEIGHBOUR - HOUSES  7.0 m", 20, 78, 60, 88),
    ("SUPPLY_ZONE", "S1 REBAR YARD", 34, 10, 46, 18),
]


def label(msp, text, xy, h=1.0):
    msp.add_text(text, height=h, dxfattribs={"layer": "ANNOTATION"}).set_placement(xy)


def build():
    # Fixed metadata, so the same input always writes the same file.
    ezdxf.options.write_fixed_meta_data_for_testing = True
    doc = ezdxf.new("R2000", setup=True)
    doc.header["$INSUNITS"] = 6  # metres
    for name, color in LAYERS.items():
        doc.layers.add(name, color=color)
    msp = doc.modelspace()

    corners = [(0, 0), (PLOT_W, 0), (PLOT_W, PLOT_D), (0, PLOT_D)]
    for start, end in zip(corners, corners[1:] + corners[:1]):
        msp.add_line(start, end, dxfattribs={"layer": "SITE_BOUNDARY"})
    label(msp, "SITE BOUNDARY (plot 80 x 72 m)", (1, PLOT_D + 1.5))

    for layer, text, x0, y0, x1, y1 in FOOTPRINTS:
        msp.add_lwpolyline([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], close=True, dxfattribs={"layer": layer})
        label(msp, text, (x0 + 0.5, (y0 + y1) / 2), h=0.7)

    msp.add_circle((8, 64), 2, dxfattribs={"layer": "NO_GO"})
    label(msp, "NO-GO: BOREWELL", (4, 67))

    for y in ROAD_Y:
        msp.add_line((-30, y), (120, y), dxfattribs={"layer": "ROAD"})
    label(msp, "12 m DP ROAD (public, keep loads off the carriageway)", (20, -10))

    msp.add_line((POWER_X, -25), (POWER_X, 100), dxfattribs={"layer": "POWER_LINE"})
    for y in range(-20, 101, 30):
        msp.add_circle((POWER_X, y), 0.6, dxfattribs={"layer": "POWER_LINE"})
    label(msp, "11 kV OVERHEAD LINE (poles at 30 m)", (POWER_X - 1.5, 94))
    label(msp, "SAMPLE SITE - SYNTHETIC, NOT A REAL PROJECT - DGOC", (-28, -30), h=1.6)

    doc.saveas(OUT / "low-rise-site.dxf")


META = {
    "name": "DGOC low-rise sample site (synthetic)",
    "disclaimer": "Synthetic teaching site. Not a real project. Loads and clearances are INDICATIVE sample values, not sourced data.",
    "example_lift": {"mast_x": 40, "mast_y": 36, "load_t": 2, "radius_m": 20, "height_clearance_m": 5},
    "power_line": {
        "clearance_m": 6,
        "clearance_note": "INDICATIVE sample value; the real figure comes from the local electricity authority",
    },
}

if __name__ == "__main__":
    build()
    (OUT / "low-rise-site.json").write_text(json.dumps(META, indent=2) + "\n")
