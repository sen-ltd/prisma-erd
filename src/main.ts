#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parse, ParseError } from './parser.js';
import { LexError } from './lexer.js';
import { analyze } from './analyzer.js';
import { formatMermaid } from './formatters/mermaid.js';
import { formatDot } from './formatters/dot.js';
import { formatJson } from './formatters/json.js';

export type Format = 'mermaid' | 'dot' | 'json';

export interface CliOptions {
  schemaPath: string | null;
  format: Format;
  include: string[];
  exclude: string[];
  noTypes: boolean;
  help: boolean;
  version: boolean;
}

const HELP = `prisma-erd — parse a Prisma schema and emit a Mermaid ER diagram.

USAGE
  prisma-erd <schema.prisma> [options]

OPTIONS
  --format <mermaid|dot|json>   output format (default: mermaid)
  --include Model,Model         only include listed models
  --exclude Model,Model         exclude listed models
  --no-types                    omit field types in output (compact diagrams)
  -h, --help                    show this help
  -v, --version                 print version

EXIT CODES
  0  success
  1  parse error
  2  bad args
`;

export async function main(argv: string[]): Promise<number> {
  let opts: CliOptions;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    process.stderr.write(`prisma-erd: ${(e as Error).message}\n`);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }
  if (opts.version) {
    process.stdout.write('prisma-erd 0.1.0\n');
    return 0;
  }
  if (!opts.schemaPath) {
    process.stderr.write('prisma-erd: missing schema file argument\n');
    process.stderr.write(HELP);
    return 2;
  }

  let source: string;
  try {
    source = await readFile(opts.schemaPath, 'utf8');
  } catch (e) {
    process.stderr.write(
      `prisma-erd: cannot read "${opts.schemaPath}": ${(e as Error).message}\n`,
    );
    return 2;
  }

  let graph;
  try {
    const schema = parse(source);
    graph = analyze(schema, {
      include: opts.include,
      exclude: opts.exclude,
    });
  } catch (e) {
    if (e instanceof ParseError || e instanceof LexError) {
      process.stderr.write(`prisma-erd: parse error: ${e.message}\n`);
      return 1;
    }
    process.stderr.write(`prisma-erd: ${(e as Error).message}\n`);
    return 1;
  }

  let output: string;
  switch (opts.format) {
    case 'json':
      output = formatJson(graph);
      break;
    case 'dot':
      output = formatDot(graph);
      break;
    case 'mermaid':
    default:
      output = formatMermaid(graph, { noTypes: opts.noTypes });
      break;
  }
  process.stdout.write(output);
  return 0;
}

export function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    schemaPath: null,
    format: 'mermaid',
    include: [],
    exclude: [],
    noTypes: false,
    help: false,
    version: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    switch (a) {
      case '-h':
      case '--help':
        opts.help = true;
        break;
      case '-v':
      case '--version':
        opts.version = true;
        break;
      case '--format': {
        const v = argv[++i];
        if (v !== 'mermaid' && v !== 'dot' && v !== 'json') {
          throw new Error(`invalid --format "${v}" (mermaid|dot|json)`);
        }
        opts.format = v;
        break;
      }
      case '--include': {
        const v = argv[++i];
        if (!v) throw new Error('--include requires a comma-separated list');
        opts.include.push(...splitList(v));
        break;
      }
      case '--exclude': {
        const v = argv[++i];
        if (!v) throw new Error('--exclude requires a comma-separated list');
        opts.exclude.push(...splitList(v));
        break;
      }
      case '--no-types':
        opts.noTypes = true;
        break;
      default:
        if (a.startsWith('-')) {
          throw new Error(`unknown option "${a}"`);
        }
        if (opts.schemaPath !== null) {
          throw new Error(`unexpected positional argument "${a}"`);
        }
        opts.schemaPath = a;
        break;
    }
  }
  return opts;
}

function splitList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

// Run when invoked as a script (via `node dist/main.js` or bin install)
const isEntry = process.argv[1] && /main\.(ts|js)$/.test(process.argv[1]);
if (isEntry) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((e) => {
      process.stderr.write(`prisma-erd: ${(e as Error).stack ?? e}\n`);
      process.exit(2);
    });
}
