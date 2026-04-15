import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { main, parseArgs } from '../src/main.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures');

describe('parseArgs', () => {
  it('defaults to mermaid format when only a path is given', () => {
    const opts = parseArgs(['schema.prisma']);
    expect(opts.format).toBe('mermaid');
    expect(opts.schemaPath).toBe('schema.prisma');
  });

  it('parses include and exclude as comma-separated lists', () => {
    const opts = parseArgs(['s.prisma', '--include', 'A,B,C', '--exclude', 'D']);
    expect(opts.include).toEqual(['A', 'B', 'C']);
    expect(opts.exclude).toEqual(['D']);
  });

  it('rejects invalid --format values', () => {
    expect(() => parseArgs(['s.prisma', '--format', 'xml'])).toThrow(/invalid --format/);
  });

  it('rejects unknown options', () => {
    expect(() => parseArgs(['s.prisma', '--bogus'])).toThrow(/unknown option/);
  });
});

describe('main', () => {
  let stdout: string;
  let stderr: string;
  const origStdout = process.stdout.write.bind(process.stdout);
  const origStderr = process.stderr.write.bind(process.stderr);

  beforeEach(() => {
    stdout = '';
    stderr = '';
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => {
      stdout += String(chunk);
      return true;
    }) as typeof process.stdout.write);
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderr += String(chunk);
      return true;
    }) as typeof process.stderr.write);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.stdout.write = origStdout;
    process.stderr.write = origStderr;
  });

  it('returns 0 and emits mermaid for a valid schema', async () => {
    const code = await main([join(FIXTURES, 'blog.prisma')]);
    expect(code).toBe(0);
    expect(stdout).toContain('erDiagram');
    expect(stdout).toContain('User {');
  });

  it('returns 2 when no arguments are given', async () => {
    const code = await main([]);
    expect(code).toBe(2);
    expect(stderr).toContain('missing schema file argument');
  });

  it('returns 2 on unreadable file path', async () => {
    const code = await main([join(FIXTURES, 'does-not-exist.prisma')]);
    expect(code).toBe(2);
    expect(stderr).toContain('cannot read');
  });

  it('returns 1 on a parse error', async () => {
    const { writeFile, mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const dir = await mkdtemp(join(tmpdir(), 'prisma-erd-'));
    const bad = join(dir, 'bad.prisma');
    await writeFile(bad, 'model X {\n  name 42\n}', 'utf8');
    const code = await main([bad]);
    expect(code).toBe(1);
    expect(stderr).toContain('parse error');
    await rm(dir, { recursive: true, force: true });
  });

  it('--help prints usage and returns 0', async () => {
    const code = await main(['--help']);
    expect(code).toBe(0);
    expect(stdout).toContain('USAGE');
  });

  it('--version prints version and returns 0', async () => {
    const code = await main(['--version']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/prisma-erd \d+\.\d+\.\d+/);
  });

  it('emits valid JSON when --format json is used', async () => {
    const code = await main([join(FIXTURES, 'blog.prisma'), '--format', 'json']);
    expect(code).toBe(0);
    const parsed = JSON.parse(stdout);
    expect(parsed.models.length).toBe(4);
  });

  it('--include filters models in output', async () => {
    const code = await main([
      join(FIXTURES, 'blog.prisma'),
      '--include',
      'User,Post',
    ]);
    expect(code).toBe(0);
    expect(stdout).toContain('User {');
    expect(stdout).toContain('Post {');
    expect(stdout).not.toContain('Profile {');
    expect(stdout).not.toContain('Tag {');
  });
});
