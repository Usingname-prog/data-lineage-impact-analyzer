import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { analyze, markdown } from "./analyze.js";

const REPORT_FILES = ["impact.json", "impact.md"] as const;
const USAGE = `Usage
  npm run demo -- [--output PATH]
  npm start -- analyze --catalog FILE --proposal FILE [--output PATH] [--fail-on-breaking]`;

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      catalog: { type: "string" },
      proposal: { type: "string" },
      output: { type: "string" },
      help: { type: "boolean", short: "h" },
      "fail-on-breaking": { type: "boolean" },
    },
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [command] = positionals;
  if (positionals.length !== 1 || (command !== "demo" && command !== "analyze")) {
    throw new Error(USAGE);
  }
  if (command === "demo" && (values.catalog !== undefined || values.proposal !== undefined)) {
    throw new Error("Demo uses bundled synthetic fixtures.");
  }
  const input = command === "demo"
    ? [new URL("../../fixtures/catalog.json", import.meta.url), new URL("../../fixtures/proposal.json", import.meta.url)]
    : [values.catalog, values.proposal];
  const [catalogPath, proposalPath] = input;
  if (!catalogPath || !proposalPath) throw new Error("Supply --catalog and --proposal.");
  const output = resolve(values.output ?? `artifacts/${command}`);
  const targets = REPORT_FILES.map(filename => join(output, filename));
  if (input.some(path => typeof path === "string" && targets.includes(resolve(path)))) {
    throw new Error("A report would overwrite an input file.");
  }

  const catalog = JSON.parse(await readFile(catalogPath, "utf8")) as unknown;
  const proposal = JSON.parse(await readFile(proposalPath, "utf8")) as unknown;
  const report = analyze(catalog, proposal);
  await mkdir(output, { recursive: true });
  const staging = await mkdtemp(join(output, ".impact-"));
  try {
    await writeFile(join(staging, "impact.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
    await writeFile(join(staging, "impact.md"), markdown(report), "utf8");
    for (const filename of REPORT_FILES) {
      await rename(join(staging, filename), join(output, filename));
    }
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  console.log(JSON.stringify(report.summary));
  if (values["fail-on-breaking"] && report.summary.breaking_changes > 0) process.exitCode = 2;
}

main().catch((error: unknown) => {
  console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
