import { parseCatalog, parseProposal, type Column, type Shape } from "./catalog.js";
import { downstream, graphOf, type Impact } from "./lineage.js";

type ChangeKind = "removed" | "added" | "type_changed" | "nullability_relaxed" | "nullability_tightened";
type Severity = "breaking" | "risk" | "info";

interface Change {
  column: string;
  kind: ChangeKind;
  severity: Severity;
  before: Shape | null;
  after: Shape | null;
  downstream: Impact[];
}

function shape(column: Column | undefined): Shape | null {
  return column ? { type: column.type, nullable: column.nullable } : null;
}

export function analyze(catalogInput: unknown, proposalInput: unknown) {
  const catalog = parseCatalog(catalogInput);
  const graph = graphOf(catalog);
  const proposal = parseProposal(proposalInput, catalog);
  const changes: Change[] = [];

  for (const dataset of [...proposal.keys()].sort()) {
    const current = catalog.get(dataset)!.columns;
    const next = proposal.get(dataset)!;
    const names = [...new Set([...current.keys(), ...next.keys()])].sort();
    for (const name of names) {
      const column = `${dataset}.${name}`;
      const before = shape(current.get(name));
      const after = shape(next.get(name));
      const add = (kind: ChangeKind, severity: Severity) => changes.push({
        column, kind, severity, before, after,
        downstream: severity === "info" ? [] : downstream(column, graph),
      });

      if (before === null) add("added", "info");
      else if (after === null) add("removed", "breaking");
      else {
        if (before.type !== after.type) add("type_changed", "breaking");
        if (before.nullable !== after.nullable) {
          add(after.nullable ? "nullability_relaxed" : "nullability_tightened",
              after.nullable ? "risk" : "info");
        }
      }
    }
  }

  const affected = new Set<string>();
  const models = new Set<string>();
  const dashboards = new Set<string>();
  for (const change of changes) {
    for (const hit of change.downstream) {
      affected.add(hit.column);
      if (hit.kind === "model") models.add(hit.dataset);
      if (hit.kind === "dashboard") dashboards.add(hit.dataset);
    }
  }
  return {
    summary: {
      breaking_changes: changes.filter(change => change.severity === "breaking").length,
      risks: changes.filter(change => change.severity === "risk").length,
      informational_changes: changes.filter(change => change.severity === "info").length,
      affected_columns: affected.size,
      affected_models: [...models].sort(),
      affected_dashboards: [...dashboards].sort(),
    },
    changes,
  };
}

export type Report = ReturnType<typeof analyze>;

export function markdown(report: Report): string {
  const { summary } = report;
  const lines = [
    "# Source schema impact",
    "",
    "| Metric | Count |",
    "| --- | ---: |",
    `| Breaking changes | ${summary.breaking_changes} |`,
    `| Risks | ${summary.risks} |`,
    `| Informational changes | ${summary.informational_changes} |`,
    `| Affected downstream columns | ${summary.affected_columns} |`,
    `| Affected models | ${summary.affected_models.length} |`,
    `| Affected dashboards | ${summary.affected_dashboards.length} |`,
    "",
    "| Column | Change | Severity | Downstream columns |",
    "| --- | --- | --- | ---: |",
    ...report.changes.map(change =>
      `| \`${change.column}\` | ${change.kind} | ${change.severity} | ${change.downstream.length} |`),
    "",
    "## Affected dashboards",
    "",
    ...(summary.affected_dashboards.length
      ? summary.affected_dashboards.map(dashboard => `- \`${dashboard}\``)
      : ["No declared dashboard dependencies were reached."]),
    "",
    "Column-level paths and both schema values are available in the JSON report.",
  ];
  return lines.join("\n") + "\n";
}
