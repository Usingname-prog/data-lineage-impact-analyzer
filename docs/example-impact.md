# Source schema impact

| Metric | Count |
| --- | ---: |
| Breaking changes | 3 |
| Risks | 1 |
| Informational changes | 2 |
| Affected downstream columns | 10 |
| Affected models | 2 |
| Affected dashboards | 2 |

| Column | Change | Severity | Downstream columns |
| --- | --- | --- | ---: |
| `raw.products.category` | nullability_tightened | info | 0 |
| `raw.products.temperature_class` | added | info | 0 |
| `raw.shipments.carrier_code` | nullability_relaxed | risk | 3 |
| `raw.shipments.legacy_batch` | removed | breaking | 0 |
| `raw.shipments.promised_at` | removed | breaking | 3 |
| `raw.shipments.units` | type_changed | breaking | 4 |

## Affected dashboards

- `dashboard.capacity`
- `dashboard.operations`

Column-level paths and both schema values are available in the JSON report.
