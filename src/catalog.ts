const COLUMN = /^[a-z][a-z0-9_]{0,47}$/;
const DATASET = /^[a-z][a-z0-9_]{0,47}(?:\.[a-z][a-z0-9_]{0,47}){0,4}$/;
const KINDS = ["source", "model", "dashboard"] as const;
const TYPES = ["boolean", "date", "decimal", "integer", "text", "timestamp"] as const;

export type DatasetKind = typeof KINDS[number];
export type ColumnType = typeof TYPES[number];

export interface Shape {
  type: ColumnType;
  nullable: boolean;
}

export interface Column extends Shape {
  name: string;
  dependsOn: string[];
}

export interface Dataset {
  id: string;
  kind: DatasetKind;
  columns: Map<string, Column>;
}

export type Catalog = Map<string, Dataset>;
export type Proposal = Map<string, Map<string, Column>>;

function record(value: unknown, keys: readonly string[], label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  const fields = Object.keys(value);
  if (fields.length !== keys.length || fields.some(key => !keys.includes(key))) {
    throw new Error(`${label} needs exactly these fields: ${keys.join(", ")}.`);
  }
  return value as Record<string, unknown>;
}

function list(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
  return value;
}

function identifier(value: unknown, pattern: RegExp, label: string): string {
  if (typeof value !== "string" || !pattern.test(value)) throw new Error(`Invalid ${label}.`);
  return value;
}

function choice<T extends string>(value: unknown, options: readonly T[], label: string): T {
  const matched = options.find(option => option === value);
  if (matched === undefined) throw new Error(`Invalid ${label}. Expected ${options.join(", ")}.`);
  return matched;
}

function columns(value: unknown, id: string, kind: DatasetKind): Map<string, Column> {
  const result = new Map<string, Column>();
  for (const raw of list(value, `${id} columns`)) {
    const metadata = ["name", "type", "nullable"];
    const entry = record(raw, kind === "source" ? metadata : [...metadata, "dependsOn"], `${id} column`);
    const name = identifier(entry.name, COLUMN, `${id} column name`);
    const type = choice(entry.type, TYPES, `${id}.${name} type`);
    if (typeof entry.nullable !== "boolean") throw new Error(`${id}.${name} nullable must be a boolean.`);
    if (result.has(name)) throw new Error(`Duplicate column ${id}.${name}.`);
    const deps = kind === "source" ? [] : list(entry.dependsOn, `${id}.${name} dependencies`);
    if (deps.some(dependency => typeof dependency !== "string") || new Set(deps).size !== deps.length) {
      throw new Error(`Dependencies of ${id}.${name} must be distinct column references.`);
    }
    result.set(name, { name, type, nullable: entry.nullable, dependsOn: deps as string[] });
  }
  return result;
}

export function parseCatalog(raw: unknown): Catalog {
  const { datasets } = record(raw, ["datasets"], "Catalog");
  const result: Catalog = new Map();
  for (const value of list(datasets, "Datasets")) {
    const entry = record(value, ["id", "kind", "columns"], "Dataset");
    const id = identifier(entry.id, DATASET, "dataset id");
    const kind = choice(entry.kind, KINDS, `${id} kind`);
    if (result.has(id)) throw new Error(`Duplicate dataset ${id}.`);
    result.set(id, { id, kind, columns: columns(entry.columns, id, kind) });
  }
  return result;
}

export function parseProposal(raw: unknown, catalog: Catalog): Proposal {
  const { sources } = record(raw, ["sources"], "Proposal");
  const result: Proposal = new Map();
  for (const value of list(sources, "Proposed sources")) {
    const entry = record(value, ["id", "columns"], "Proposed source");
    const id = identifier(entry.id, DATASET, "proposed source id");
    if (catalog.get(id)?.kind !== "source") throw new Error(`Proposal must target a known source: ${id}.`);
    if (result.has(id)) throw new Error(`Duplicate proposed source ${id}.`);
    result.set(id, columns(entry.columns, id, "source"));
  }
  return result;
}
