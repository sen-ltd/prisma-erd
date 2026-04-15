import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { analyze } from '../src/analyzer.js';
import { formatMermaid } from '../src/formatters/mermaid.js';
import { formatDot } from '../src/formatters/dot.js';
import { formatJson } from '../src/formatters/json.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures');
const load = async (name: string) => {
  const src = await readFile(join(FIXTURES, name), 'utf8');
  return analyze(parse(src));
};

describe('formatMermaid', () => {
  it('emits an erDiagram header and one block per model', async () => {
    const out = formatMermaid(await load('blog.prisma'));
    expect(out.startsWith('erDiagram')).toBe(true);
    expect(out).toContain('User {');
    expect(out).toContain('Post {');
    expect(out).toContain('Profile {');
    expect(out).toContain('Tag {');
  });

  it('renders 1:many Post->User relation as ||--o{ (one required, many)', async () => {
    const out = formatMermaid(await load('blog.prisma'));
    // Post.author is required (one), User.posts is a list (many).
    expect(out).toMatch(/Post \|\|--o\{ User : author/);
  });

  it('renders implicit m:m with }o--o{', async () => {
    const out = formatMermaid(await load('blog.prisma'));
    expect(out).toMatch(/\}o--o\{/);
  });

  it('omits field types when noTypes is set', async () => {
    const out = formatMermaid(await load('blog.prisma'), { noTypes: true });
    // Type column absent; PK marker still present.
    expect(out).toMatch(/    id PK/);
  });

  it('strips list and optional punctuation from types (mermaid does not accept them)', async () => {
    const out = formatMermaid(await load('blog.prisma'));
    expect(out).not.toMatch(/String\?/);
    expect(out).not.toMatch(/\[\]/);
  });
});

describe('formatDot', () => {
  it('produces a digraph with record nodes', async () => {
    const out = formatDot(await load('blog.prisma'));
    expect(out).toContain('digraph ERD {');
    expect(out).toContain('rankdir=LR');
    expect(out).toContain('"User" [label=');
  });

  it('labels m:m edges with "m:n"', async () => {
    const out = formatDot(await load('blog.prisma'));
    expect(out).toContain('m:n');
  });
});

describe('formatJson', () => {
  it('is valid JSON containing models and edges', async () => {
    const out = formatJson(await load('blog.prisma'));
    const parsed = JSON.parse(out);
    expect(Array.isArray(parsed.models)).toBe(true);
    expect(Array.isArray(parsed.edges)).toBe(true);
    expect(parsed.models.length).toBe(4);
    expect(parsed.enums.length).toBe(1);
  });
});
