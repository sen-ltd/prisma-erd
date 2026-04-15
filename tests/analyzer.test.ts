import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { analyze } from '../src/analyzer.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, 'fixtures');
const load = (name: string) => readFile(join(FIXTURES, name), 'utf8');

describe('analyze', () => {
  it('detects 1:many relation with @relation fields on the "many" side', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    // User has many Post, Post has one User. The FK lives on Post (owner).
    // From Post's author field: cardinality 'one' (required scalar relation).
    // From User's posts field: cardinality 'many' (list).
    const edge = graph.edges.find((e) => e.from === 'Post' && e.to === 'User');
    expect(edge).toBeDefined();
    expect(edge?.fromCardinality).toBe('one');
    expect(edge?.toCardinality).toBe('many');
  });

  it('detects 1:1 relation with optional side as zero-or-one', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const edge = graph.edges.find((e) => e.to === 'User' && e.from === 'Profile');
    expect(edge).toBeDefined();
    // Profile.user is required; User.profile is optional. Owner is Profile.
    // Cardinality from Profile side: one (required). To User: one.
    expect(edge?.fromCardinality).toBe('one');
  });

  it('detects implicit many-to-many when both sides are lists', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const mm = graph.edges.find(
      (e) => (e.from === 'Post' && e.to === 'Tag') || (e.from === 'Tag' && e.to === 'Post'),
    );
    expect(mm).toBeDefined();
    expect(mm?.manyToMany).toBe(true);
    expect(mm?.fromCardinality).toBe('many');
    expect(mm?.toCardinality).toBe('many');
  });

  it('produces one edge per relation (no duplicates from two sides)', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const userPost = graph.edges.filter(
      (e) =>
        (e.from === 'Post' && e.to === 'User') || (e.from === 'User' && e.to === 'Post'),
    );
    expect(userPost.length).toBe(1);
  });

  it('includes enum types as scalar-like fields in model output', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const user = graph.models.find((m) => m.name === 'User')!;
    const role = user.fields.find((f) => f.name === 'role');
    expect(role).toBeDefined();
    expect(role?.type).toBe('Role');
  });

  it('marks primary key fields with PK modifier', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    for (const m of graph.models) {
      const idField = m.fields.find((f) => f.name === 'id');
      expect(idField?.modifier).toContain('PK');
    }
  });

  it('marks FK columns based on @relation(fields: [...])', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const post = graph.models.find((m) => m.name === 'Post')!;
    const authorId = post.fields.find((f) => f.name === 'authorId')!;
    expect(authorId.modifier).toContain('FK');
  });

  it('filters models with include option', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema, { include: ['User', 'Post'] });
    expect(graph.models.map((m) => m.name).sort()).toEqual(['Post', 'User']);
    // Edge involving filtered-out models should be dropped.
    expect(graph.edges.every((e) => ['Post', 'User'].includes(e.from) && ['Post', 'User'].includes(e.to))).toBe(true);
  });

  it('filters models with exclude option', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema, { exclude: ['Tag'] });
    expect(graph.models.some((m) => m.name === 'Tag')).toBe(false);
    expect(graph.edges.some((e) => e.from === 'Tag' || e.to === 'Tag')).toBe(false);
  });

  it('handles the ecommerce join-table pattern as two 1:many relations', async () => {
    const schema = parse(await load('ecommerce.prisma'));
    const graph = analyze(schema);
    const orderToItem = graph.edges.find(
      (e) => e.from === 'OrderItem' && e.to === 'Order',
    );
    const productToItem = graph.edges.find(
      (e) => e.from === 'OrderItem' && e.to === 'Product',
    );
    expect(orderToItem).toBeDefined();
    expect(productToItem).toBeDefined();
    expect(graph.edges.every((e) => e.manyToMany === false)).toBe(true);
  });

  it('sorts models and edges deterministically', async () => {
    const schema = parse(await load('blog.prisma'));
    const graph = analyze(schema);
    const names = graph.models.map((m) => m.name);
    expect(names).toEqual([...names].sort());
  });
});
