import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse, ParseError } from '../src/parser.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures');

async function loadFixture(name: string): Promise<string> {
  return readFile(join(FIXTURES, name), 'utf8');
}

describe('parse', () => {
  it('extracts models and enums from the blog schema', async () => {
    const src = await loadFixture('blog.prisma');
    const schema = parse(src);
    expect(schema.models.map((m) => m.name).sort()).toEqual([
      'Post',
      'Profile',
      'Tag',
      'User',
    ]);
    expect(schema.enums.map((e) => e.name)).toEqual(['Role']);
    expect(schema.enums[0]!.values).toEqual(['USER', 'ADMIN']);
  });

  it('parses field type modifiers correctly', async () => {
    const schema = parse(await loadFixture('blog.prisma'));
    const user = schema.models.find((m) => m.name === 'User')!;
    const name = user.fields.find((f) => f.name === 'name')!;
    expect(name.optional).toBe(true);
    expect(name.list).toBe(false);
    const posts = user.fields.find((f) => f.name === 'posts')!;
    expect(posts.list).toBe(true);
    expect(posts.type).toBe('Post');
  });

  it('captures @relation attribute arguments as raw text', async () => {
    const schema = parse(await loadFixture('blog.prisma'));
    const post = schema.models.find((m) => m.name === 'Post')!;
    const author = post.fields.find((f) => f.name === 'author')!;
    const rel = author.attributes.find((a) => a.name === 'relation')!;
    expect(rel.args).toContain('fields : [ authorId ]');
    expect(rel.args).toContain('references : [ id ]');
  });

  it('captures dotted attribute names like @db.VarChar', () => {
    const schema = parse(`
      model T {
        id Int @id
        slug String @db.VarChar(255)
      }
    `);
    const slug = schema.models[0]!.fields.find((f) => f.name === 'slug')!;
    expect(slug.attributes.some((a) => a.name === 'db.VarChar')).toBe(true);
  });

  it('skips datasource and generator blocks entirely', () => {
    const schema = parse(`
      datasource db { provider = "sqlite" url = "file:./dev.db" }
      generator client { provider = "prisma-client-js" }
      model X { id Int @id }
    `);
    expect(schema.models.length).toBe(1);
  });

  it('reports line/col on parse error', () => {
    const bad = 'model User {\n  id Int\n  name 42\n}';
    try {
      parse(bad);
      expect.fail('expected ParseError');
    } catch (e) {
      expect(e).toBeInstanceOf(ParseError);
      expect((e as ParseError).line).toBe(3);
    }
  });
});
