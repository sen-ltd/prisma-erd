// Emit a Graphviz DOT diagram from the analyzer graph. Not an ER notation per
// se — just a directed graph of model → model edges with a simple node label
// listing the fields. Convenient when a user wants to `dot -Tpng | open`.

import type { ErGraph } from '../analyzer.js';

export function formatDot(graph: ErGraph): string {
  const lines: string[] = [];
  lines.push('digraph ERD {');
  lines.push('  rankdir=LR;');
  lines.push('  node [shape=record, fontname="Helvetica"];');
  for (const model of graph.models) {
    const fieldLabels = model.fields.map((f) => {
      const mod = f.modifier ? ` (${f.modifier})` : '';
      return escapeLabel(`${f.name}: ${f.type}${mod}`);
    });
    const body = [model.name, ...fieldLabels].join('|');
    lines.push(`  "${model.name}" [label="{${body}}"];`);
  }
  for (const edge of graph.edges) {
    const label = edge.manyToMany
      ? `${edge.label} (m:n)`
      : `${edge.label} (${short(edge.fromCardinality)}:${short(edge.toCardinality)})`;
    lines.push(`  "${edge.from}" -> "${edge.to}" [label="${escapeLabel(label)}"];`);
  }
  lines.push('}');
  return lines.join('\n') + '\n';
}

function short(card: string): string {
  if (card === 'many') return 'N';
  if (card === 'zero-or-one') return '0..1';
  return '1';
}

function escapeLabel(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\|/g, '\\|')
    .replace(/</g, '\\<')
    .replace(/>/g, '\\>')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}');
}
