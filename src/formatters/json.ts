// Emit the analyzer graph as pretty-printed JSON, ready for programmatic
// consumption (docs generators, custom diagram renderers, test fixtures).

import type { ErGraph } from '../analyzer.js';

export function formatJson(graph: ErGraph): string {
  return JSON.stringify(graph, null, 2) + '\n';
}
