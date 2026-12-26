import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { analyze } from "../src/analyze.js";

const catalogFile = fileURLToPath(new URL("../../fixtures/catalog.json", import.meta.url));
const proposalFile = fileURLToPath(new URL("../../fixtures/proposal.json", import.meta.url));
const cli = fileURLToPath(new URL("../src/cli.js", import.meta.url));
const catalog = JSON.parse(await readFile(catalogFile, "utf8"));
const proposal = JSON.parse(await readFile(proposalFile, "utf8"));
const field = (name: string, type = "integer", nullable = false) => ({ name, type, nullable });

test("demo classifies source changes and deduplicates downstream assets", () => {
  const result = analyze(catalog, proposal);
  assert.deepEqual(result.summary, {
    breaking_changes: 3, risks: 1, informational_changes: 2, affected_columns: 10,
    affected_models: ["model.carrier_daily", "model.shipment_base"],
    affected_dashboards: ["dashboard.capacity", "dashboard.operations"],
  });
  const unreferenced = result.changes.find(change => change.column === "raw.shipments.legacy_batch");
  assert.equal(unreferenced?.severity, "breaking");
  assert.deepEqual(unreferenced?.downstream, []);
});

test("multiple paths to the same dashboard yield one shortest path", () => {
  const change = analyze(catalog, proposal).changes.find(value => value.column === "raw.shipments.units")!;
  const dashboard = change.downstream.filter(hit => hit.column === "dashboard.capacity.throughput");
  assert.equal(dashboard.length, 1);
  assert.deepEqual(dashboard[0]?.path, [
    "raw.shipments.units", "model.shipment_base.units", "dashboard.capacity.throughput",
  ]);
  const late = analyze(catalog, proposal).changes.find(value => value.column === "raw.shipments.promised_at")!;
  assert.deepEqual(late.downstream.find(hit => hit.column === "dashboard.operations.late_share")?.path, [
    "raw.shipments.promised_at", "model.shipment_base.delay_hours",
    "model.carrier_daily.late_rate", "dashboard.operations.late_share",
  ]);
});

test("input order leaves the report stable", () => {
  const reversed = structuredClone(catalog);
  const reversedProposal = structuredClone(proposal);
  reversed.datasets.reverse();
  reversedProposal.sources.reverse();
  for (const dataset of reversed.datasets) {
    dataset.columns.reverse();
    for (const column of dataset.columns) column.dependsOn?.reverse();
  }
  for (const source of reversedProposal.sources) source.columns.reverse();
  assert.deepEqual(analyze(reversed, reversedProposal), analyze(catalog, proposal));
});

test("one column can carry two hazards while aggregate impact counts one column", () => {
  const source = { id: "source", kind: "source", columns: [field("units")] };
  const dashboard = { id: "dashboard", kind: "dashboard",
    columns: [{ ...field("total"), dependsOn: ["source.units"] }] };
  const report = analyze({ datasets: [source, dashboard] },
    { sources: [{ id: "source", columns: [field("units", "decimal", true)] }] });
  assert.deepEqual(report.changes.map(change => change.severity), ["breaking", "risk"]);
  assert.equal(report.summary.affected_columns, 1);
});

test("unspecified sources stay outside the change set and unchanged sources report zero", () => {
  const report = analyze(catalog, { sources: [] });
  assert.deepEqual(report.changes, []);
  assert.equal(report.summary.affected_columns, 0);
  const source = { id: "base", columns: [field("count")] };
  assert.deepEqual(analyze({ datasets: [{ ...source, kind: "source" }] }, { sources: [source] }).changes, []);
});

test("downstream cycles and missing references fail validation", () => {
  const schema = (id: string, ref: string) => ({ id, kind: "model",
    columns: [{ ...field("count"), dependsOn: [ref] }] });
  assert.throws(() => analyze({ datasets: [schema("left", "right.count"), schema("right", "left.count")] },
                             { sources: [] }), /cycle.*left.count.*right.count/);
  assert.throws(() => analyze({ datasets: [schema("left", "missing.count")] },
                             { sources: [] }), /Unknown dependency/);
});

test("proposals reject duplicate sources and non-source targets", () => {
  const source = { id: "source", columns: [field("units")] };
  assert.throws(() => analyze({ datasets: [{ ...source, kind: "source" }] },
                             { sources: [source, source] }), /Duplicate proposed source/);
  assert.throws(() => analyze({ datasets: [] }, { sources: [source] }), /known source/);
  assert.throws(() => analyze(catalog, { sources: [{ id: "model.product_mix", columns: [] }] }), /known source/);
});

test("invalid catalog fields and duplicate columns are rejected", () => {
  assert.throws(() => analyze({ datasets: [{ id: "x", kind: "source",
    columns: [field("units"), field("units")] }] }, { sources: [] }), /Duplicate column/);
  assert.throws(() => analyze({ datasets: [{ id: "x", kind: "source",
    columns: [{ ...field("units"), nullable: "false" }] }] }, { sources: [] }), /nullable must be a boolean/);
});

test("CLI writes both reports before exiting with a breaking-change status", async t => {
  const root = await mkdtemp(join(tmpdir(), "lineage-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const args = ["analyze", "--catalog", catalogFile, "--proposal", proposalFile, "--output", root];
  const strict = spawnSync(process.execPath, [cli, ...args, "--fail-on-breaking"], { encoding: "utf8" });
  assert.equal(strict.status, 2, strict.stderr);
  assert.equal(JSON.parse(strict.stdout).breaking_changes, 3);
  const before = await readFile(join(root, "impact.json"), "utf8");
  assert.match(await readFile(join(root, "impact.md"), "utf8"), /dashboard\.operations/);
  const relaxed = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
  assert.equal(relaxed.status, 0, relaxed.stderr);
  assert.equal(await readFile(join(root, "impact.json"), "utf8"), before);
  await writeFile(join(root, "bad.json"), "not JSON");
  const invalid = spawnSync(process.execPath, [cli, "analyze", "--catalog", join(root, "bad.json"),
    "--proposal", proposalFile, "--output", root], { encoding: "utf8" });
  assert.equal(invalid.status, 1);
  assert.equal(await readFile(join(root, "impact.json"), "utf8"), before);
});

test("CLI demo is reproducible", async t => {
  const root = await mkdtemp(join(tmpdir(), "lineage-demo-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const demo = spawnSync(process.execPath, [cli, "demo", "--output", root], { encoding: "utf8" });
  assert.equal(demo.status, 0, demo.stderr);
  const exported = JSON.parse(await readFile(join(root, "impact.json"), "utf8"));
  assert.deepEqual(exported, analyze(catalog, proposal));
});
