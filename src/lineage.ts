import type { Catalog, DatasetKind } from "./catalog.js";

interface Node {
  dataset: string;
  kind: DatasetKind;
  inputs: string[];
  consumers: string[];
}

export interface Impact {
  column: string;
  dataset: string;
  kind: DatasetKind;
  path: string[];
}

export function graphOf(catalog: Catalog): Map<string, Node> {
  const graph = new Map<string, Node>();
  for (const dataset of catalog.values()) {
    for (const [name, column] of dataset.columns) {
      graph.set(`${dataset.id}.${name}`, {
        dataset: dataset.id, kind: dataset.kind, inputs: column.dependsOn, consumers: [],
      });
    }
  }
  const degrees = new Map<string, number>();
  const ready: string[] = [];
  for (const [name, node] of graph) {
    degrees.set(name, node.inputs.length);
    if (node.inputs.length === 0) ready.push(name);
    for (const input of node.inputs) {
      const dependency = graph.get(input);
      if (!dependency) throw new Error(`Unknown dependency ${input} used by ${name}.`);
      dependency.consumers.push(name);
    }
  }

  for (const node of graph.values()) node.consumers.sort();
  for (let cursor = 0; cursor < ready.length; cursor++) {
    for (const consumer of graph.get(ready[cursor]!)!.consumers) {
      const remaining = degrees.get(consumer)! - 1;
      degrees.set(consumer, remaining);
      if (remaining === 0) ready.push(consumer);
    }
  }
  if (ready.length !== graph.size) {
    const blocked = [...degrees].filter(([, degree]) => degree > 0).map(([name]) => name).sort();
    throw new Error(`Lineage contains a cycle. Unresolved columns: ${blocked.join(", ")}.`);
  }
  return graph;
}

export function downstream(root: string, graph: Map<string, Node>): Impact[] {
  const queue = [root];
  const previous = new Map<string, string | undefined>([[root, undefined]]);
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const column = queue[cursor]!;
    for (const consumer of graph.get(column)!.consumers) {
      if (previous.has(consumer)) continue;
      previous.set(consumer, column);
      queue.push(consumer);
    }
  }

  return queue.slice(1).sort().map(column => {
    const path = [column];
    for (let parent = previous.get(column); parent !== undefined; parent = previous.get(parent)) {
      path.push(parent);
    }
    const { dataset, kind } = graph.get(column)!;
    return { column, dataset, kind, path: path.reverse() };
  });
}
