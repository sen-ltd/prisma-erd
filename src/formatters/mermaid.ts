// Emit a Mermaid ER diagram from the analyzer graph.
//
// Mermaid ER syntax reference:
//
//   erDiagram
//     ModelA {
//       type name PK
//       type name "comment"
//     }
//     ModelA ||--o{ ModelB : has
//
// Cardinality cheatsheet:
//   ||  exactly one
//   o|  zero or one
//   o{  zero or many (Prisma's "many" — lists can be empty)
//   |{  one or many (we don't produce this; Prisma lists are unbounded)

import type { Cardinality, ErGraph, RelationEdge } from '../analyzer.js';

export interface MermaidOptions {
  noTypes?: boolean;
}

export function formatMermaid(graph: ErGraph, options: MermaidOptions = {}): string {
  const lines: string[] = ['erDiagram'];

  for (const model of graph.models) {
    lines.push(`  ${model.name} {`);
    for (const f of model.fields) {
      // Mermaid rejects identifiers with '?' or '[]'. Strip them for rendering
      // and encode nullability via the modifier column instead.
      const cleanType = f.type.replace(/\[\]$/, '').replace(/\?$/, '');
      if (options.noTypes) {
        const line = f.modifier ? `    ${f.name} ${f.modifier}` : `    ${f.name}`;
        lines.push(line);
      } else {
        const modifier = f.modifier ? ' ' + f.modifier : '';
        lines.push(`    ${cleanType} ${f.name}${modifier}`);
      }
    }
    lines.push('  }');
  }

  if (graph.edges.length > 0) lines.push('');
  for (const edge of graph.edges) {
    lines.push(formatEdge(edge));
  }

  return lines.join('\n') + '\n';
}

function formatEdge(edge: RelationEdge): string {
  const left = leftSymbol(edge.fromCardinality);
  const right = rightSymbol(edge.toCardinality);
  return `  ${edge.from} ${left}--${right} ${edge.to} : ${edge.label}`;
}

function leftSymbol(card: Cardinality): string {
  switch (card) {
    case 'one':
      return '||';
    case 'zero-or-one':
      return '|o';
    case 'many':
      return '}o';
  }
}

function rightSymbol(card: Cardinality): string {
  switch (card) {
    case 'one':
      return '||';
    case 'zero-or-one':
      return 'o|';
    case 'many':
      return 'o{';
  }
}
