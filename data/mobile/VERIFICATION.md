# Grove GMK5250L-1 capacity chart verification

## Manufacturer source and method

- **Document:** Grove GMK5250L-1 Product Guide, published by Manitowoc.
- **Official source URL:** <https://www.manitowoc.com/media/15016/download>
- **Retrieved PDF filename:** `01-GMK5250L-1-00February2025.pdf`
- **PDF metadata title:** `2025-02-11_KB_MTW_PG_GMK5250L-1_V2.indd`
- **Page checked:** printed page 17; PDF page 17 of 48.
- **PDF SHA-256 at verification:** `766AE5B099E465892A00EE8E18B017374DDD2CB00B72EFBA060CC9A2B0C75F1F`

For reproducibility, retrieve the PDF from the official URL, confirm its filename and SHA-256, then open PDF page 17. The printed footer on that page also reads 17. Read the chart's boom-length column headings and working-radius row labels, then compare each populated intersection below. The chart heading identifies the supported configuration as 80 t counterweight, 7.8 m outrigger width, full outriggers, 360° working sector, and EN 13000.

Each capacity below was read directly from the manufacturer's page 17 chart and compared cell-by-cell with the corresponding entry in `gmk5250l-1-load-chart.json`. The JSON is shown only as the comparison target, not as evidence for the manufacturer value.

| Boom length (m) | Working radius (m) | Manufacturer printed capacity (t) | JSON capacity (t) | Comparison |
| ---: | ---: | ---: | ---: | :--- |
| 13.3 | 5 | 121.0 | 121.0 | Match |
| 13.3 | 8 | 84.5 | 84.5 | Match |
| 13.3 | 10 | 64.5 | 64.5 | Match |
| 23.6 | 5 | 111.0 | 111.0 | Match |
| 23.6 | 8 | 83.5 | 83.5 | Match |
| 23.6 | 10 | 68.0 | 68.0 | Match |
| 23.6 | 11 | 62.0 | 62.0 | Match |
| 23.6 | 12 | 57.0 | 57.0 | Match |
| 23.6 | 15 | 45.0 | 45.0 | Match |
| 23.6 | 20 | 27.0 | 27.0 | Match |
| 38.0 | 5 | 59.0 | 59.0 | Match |
| 38.0 | 8 | 58.5 | 58.5 | Match |
| 38.0 | 10 | 53.0 | 53.0 | Match |
| 38.0 | 11 | 50.5 | 50.5 | Match |
| 38.0 | 12 | 47.5 | 47.5 | Match |
| 38.0 | 15 | 40.0 | 40.0 | Match |
| 38.0 | 20 | 30.5 | 30.5 | Match |
| 38.0 | 30 | 17.2 | 17.2 | Match |
| 52.4 | 10 | 31.0 | 31.0 | Match |
| 52.4 | 11 | 31.0 | 31.0 | Match |
| 52.4 | 12 | 31.0 | 31.0 | Match |
| 52.4 | 15 | 28.5 | 28.5 | Match |
| 52.4 | 20 | 23.5 | 23.5 | Match |
| 52.4 | 30 | 15.0 | 15.0 | Match |
| 70.0 | 12 | 14.5 | 14.5 | Match |
| 70.0 | 15 | 14.5 | 14.5 | Match |
| 70.0 | 20 | 14.5 | 14.5 | Match |
| 70.0 | 30 | 12.1 | 12.1 | Match |

## Result

All 28 nonblank values listed above were independently checked against the manufacturer's printed page 17. No discrepancies were found. In particular, the 70.0 m boom row reads 14.5 t at 12 m, 14.5 t at 15 m, 14.5 t at 20 m, and 12.1 t at 30 m. No chart values or lookup behavior were changed for this verification.
