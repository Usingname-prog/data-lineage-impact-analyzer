# Data Lineage Impact Analyzer

Review source schema changes before they propagate into models and dashboards. This AI-assisted portfolio project uses TypeScript to compare a proposed source schema against a current catalog and trace the affected columns through declared lineage. It returns a Markdown report for review and JSON for automation.

## Example results

The synthetic shipment and product catalog contains six proposed column changes. The analyzer found three breaking changes, one risk and two informational changes. The breaking changes and risk reach **10 unique downstream columns** in **two models and two dashboards**.

Removing the promised delivery timestamp reaches the dashboard through the following dependency chain.

```mermaid
flowchart LR
    Source["raw.shipments.promised_at"]
    Base["model.shipment_base.delay_hours"]
    Daily["model.carrier_daily.late_rate"]
    Dashboard["dashboard.operations.late_share"]
    Source --> Base --> Daily --> Dashboard
```

The change to `raw.shipments.units` has two paths to the capacity dashboard. Its throughput column is counted once, and the report records the shortest path. Removal of `raw.shipments.legacy_batch` is reported as breaking even though the catalog has no consumers for it.

[Example Markdown report](docs/example-impact.md) · [Example JSON report](docs/example-impact.json)

## Installation and usage

Use Node.js 22 or 24 and npm. Development dependencies are pinned in the lockfile. The compiled CLI has no runtime npm dependencies.

```bash
npm ci
npm test
npm run demo
```

Analyze the included fixtures or substitute compatible files.

```bash
npm start -- analyze \
  --catalog fixtures/catalog.json \
  --proposal fixtures/proposal.json \
  --output artifacts/release-review
```

The demo writes `artifacts/demo/impact.json` and `artifacts/demo/impact.md`. With `--fail-on-breaking`, the CLI still writes the reports and then exits with status 2 when it finds a breaking change. Invalid input or an I/O error exits with status 1. A completed analysis without a policy violation exits with status 0.

## Input contracts

- The [catalog](fixtures/catalog.json) defines current datasets as `source`, `model` or `dashboard`. Each column has a name, type and nullability. Model and dashboard columns also declare their inputs in `dependsOn`, using fully qualified column references such as `raw.shipments.units`.
- The [proposal](fixtures/proposal.json) lists existing source IDs and their complete proposed column lists. A listed source's omitted columns count as removals. An unlisted source is outside the change set.
- Supported types are `boolean`, `date`, `decimal`, `integer`, `text` and `timestamp`. IDs and column names use lowercase letters, digits and underscores. Dataset IDs may contain dots between segments.

## Classification

| Source column change | Severity |
| --- | --- |
| Removed column | Breaking |
| Changed type | Breaking |
| Non-nullable to nullable | Risk |
| Added column | Informational |
| Nullable to non-nullable | Informational |

The project uses a conservative compatibility policy for type changes. A column can produce more than one change record. Breaking changes and risks are traced through current lineage. The traversal visits each reachable column once per change and records one shortest path with deterministic tie-breaking. The summary deduplicates affected columns and assets across changes.

## Architecture and testing

[Contract validation](src/catalog.ts) parses the two inputs. [Lineage](src/lineage.ts) indexes column dependencies, rejects missing references and cycles, and traces impacts with breadth-first search. [Analysis and reporting](src/analyze.ts) classify the differences and build the report. [GitHub Actions](.github/workflows/tests.yml) compiles the project, runs the tests and generates the synthetic reports on both supported Node.js versions.

The tests cover reference errors, cyclic lineage, multiple paths, stable ordering, classification, impacted-column counts and CLI exit codes.

## Limitations

The analyzer depends on the supplied current lineage and does not extract dependencies from SQL or BI tools. A rename appears as a removal and addition. Type compatibility details such as decimal precision and dialect-specific casts are outside the model. The catalog contains synthetic schema metadata only.
