// Turn the parsed Schema into an ER-diagram-ready graph:
//
//   - Each model becomes a node with displayed fields (scalar + FK columns).
//   - Each relation becomes an edge between two models with a cardinality.
//
// Relation detection rules (matching Prisma's conventions):
//
//   Given a field `f: OtherModel` or `f: OtherModel[]` or `f: OtherModel?`:
//     - list → "many"
//     - optional, non-list → "zero-or-one"
//     - required, non-list → "exactly-one"
//
//   The side that carries the @relation(fields: [...]) attribute is the
//   "owner" (holds the foreign key). The opposite side is the "inverse".
//
//   We dedupe edges so a 1:N relation yields one edge, not two.

import type { Attribute, Field, Model, Schema } from './parser.js';

export type Cardinality = 'one' | 'zero-or-one' | 'many';

export interface RelationEdge {
  from: string; // model that holds the FK (owner) — rendered on the "one" side visually
  to: string;   // model being referenced
  fromCardinality: Cardinality;
  toCardinality: Cardinality;
  label: string;
  manyToMany: boolean;
}

export interface ErField {
  name: string;
  type: string;
  modifier: string; // '' | 'NULL' | 'PK' | 'FK' | 'PK,FK' etc
}

export interface ErModel {
  name: string;
  fields: ErField[];
}

export interface ErGraph {
  models: ErModel[];
  edges: RelationEdge[];
  enums: { name: string; values: string[] }[];
}

const SCALAR_TYPES = new Set([
  'String',
  'Int',
  'BigInt',
  'Float',
  'Decimal',
  'Boolean',
  'DateTime',
  'Json',
  'Bytes',
]);

export interface AnalyzeOptions {
  include?: string[]; // if set, only these models
  exclude?: string[];
}

export function analyze(schema: Schema, options: AnalyzeOptions = {}): ErGraph {
  const modelNames = new Set(schema.models.map((m) => m.name));
  const enumNames = new Set(schema.enums.map((e) => e.name));

  const keep = (name: string): boolean => {
    if (options.include && options.include.length > 0) {
      if (!options.include.includes(name)) return false;
    }
    if (options.exclude && options.exclude.includes(name)) return false;
    return true;
  };

  const keptModels = schema.models.filter((m) => keep(m.name));
  const keptNames = new Set(keptModels.map((m) => m.name));

  const erModels: ErModel[] = keptModels.map((m) => ({
    name: m.name,
    fields: m.fields
      .filter((f) => isScalarLike(f, modelNames, enumNames))
      .map((f) => ({
        name: f.name,
        type: f.type + (f.list ? '[]' : f.optional ? '?' : ''),
        modifier: fieldModifier(m, f),
      })),
  }));

  // Collect raw relation candidates (one per model-side field that references
  // another model).
  interface RawRelation {
    modelName: string;
    field: Field;
    relationName: string | null;
    owns: boolean; // true if this side has @relation(fields: [...])
  }

  const raw: RawRelation[] = [];
  for (const m of schema.models) {
    for (const f of m.fields) {
      if (!modelNames.has(f.type)) continue;
      if (enumNames.has(f.type)) continue;
      const relation = findAttribute(f.attributes, 'relation');
      const relationName = extractRelationName(relation);
      const owns = relation !== undefined && /\bfields\s*:/.test(relation.args);
      raw.push({ modelName: m.name, field: f, relationName, owns });
    }
  }

  // Pair up raw relations by (sorted model pair, relationName). Produce one
  // edge per pair.
  type Pair = { a: RawRelation; b?: RawRelation };
  const pairs: Pair[] = [];
  const used = new Set<number>();
  for (let i = 0; i < raw.length; i++) {
    if (used.has(i)) continue;
    const a = raw[i]!;
    let matched = -1;
    for (let j = i + 1; j < raw.length; j++) {
      if (used.has(j)) continue;
      const b = raw[j]!;
      if (b.field.type !== a.modelName) continue;
      if (a.field.type !== b.modelName) continue;
      if (a.relationName !== b.relationName) continue;
      matched = j;
      break;
    }
    used.add(i);
    if (matched >= 0) {
      used.add(matched);
      pairs.push({ a, b: raw[matched]! });
    } else {
      pairs.push({ a });
    }
  }

  const edges: RelationEdge[] = [];
  for (const { a, b } of pairs) {
    const leftModel = a.modelName;
    const rightModel = a.field.type;
    if (!keptNames.has(leftModel) || !keptNames.has(rightModel)) continue;

    const leftCard = fieldCardinality(a.field);
    const rightCard = b ? fieldCardinality(b.field) : 'one';

    // Prisma implicit many-to-many: both sides are lists.
    const manyToMany = leftCard === 'many' && rightCard === 'many';

    // Owner is whichever side has `fields: [...]`. When neither is marked
    // (implicit m:m) we just use alphabetical order for stable output.
    let from: string;
    let to: string;
    let fromCard: Cardinality;
    let toCard: Cardinality;
    let label: string;
    if (a.owns) {
      from = leftModel;
      to = rightModel;
      fromCard = leftCard;
      toCard = rightCard;
      label = a.field.name;
    } else if (b && b.owns) {
      from = b.modelName;
      to = b.field.type;
      fromCard = rightCard;
      toCard = leftCard;
      label = b.field.name;
    } else {
      // Implicit m:m or unresolved — order alphabetically for determinism.
      if (leftModel <= rightModel) {
        from = leftModel;
        to = rightModel;
        fromCard = leftCard;
        toCard = rightCard;
        label = a.field.name;
      } else {
        from = rightModel;
        to = leftModel;
        fromCard = rightCard;
        toCard = leftCard;
        label = b?.field.name ?? a.field.name;
      }
    }
    edges.push({
      from,
      to,
      fromCardinality: fromCard,
      toCardinality: toCard,
      label,
      manyToMany,
    });
  }

  // Sort for deterministic output.
  erModels.sort((a, b) => a.name.localeCompare(b.name));
  edges.sort((a, b) => {
    if (a.from !== b.from) return a.from.localeCompare(b.from);
    if (a.to !== b.to) return a.to.localeCompare(b.to);
    return a.label.localeCompare(b.label);
  });

  const enums = schema.enums
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ name: e.name, values: e.values.slice() }));

  return { models: erModels, edges, enums };
}

function isScalarLike(field: Field, models: Set<string>, enums: Set<string>): boolean {
  if (models.has(field.type)) return false;
  if (enums.has(field.type)) return true;
  return SCALAR_TYPES.has(field.type);
}

function fieldCardinality(f: Field): Cardinality {
  if (f.list) return 'many';
  if (f.optional) return 'zero-or-one';
  return 'one';
}

function fieldModifier(model: Model, field: Field): string {
  const parts: string[] = [];
  const hasAttr = (name: string): boolean => findAttribute(field.attributes, name) !== undefined;
  if (hasAttr('id')) parts.push('PK');
  // Block-level composite @@id
  for (const ba of model.attributes) {
    if (ba.name === 'id' && isInCompositeArgs(ba.args, field.name)) {
      if (!parts.includes('PK')) parts.push('PK');
    }
  }
  // FK columns are referenced by some other field's @relation(fields: [...]).
  for (const other of model.fields) {
    const rel = findAttribute(other.attributes, 'relation');
    if (!rel) continue;
    const fieldsList = extractArrayArg(rel.args, 'fields');
    if (fieldsList.includes(field.name)) {
      parts.push('FK');
      break;
    }
  }
  if (hasAttr('unique')) parts.push('UK');
  if (field.optional && parts.length === 0) parts.push('NULL');
  return parts.join(',');
}

function findAttribute(attrs: Attribute[], name: string): Attribute | undefined {
  return attrs.find((a) => a.name === name);
}

function extractRelationName(attr: Attribute | undefined): string | null {
  if (!attr) return null;
  // First positional string arg is the relation name if present.
  // Matches: `"name" , fields : [ ... ]` or just `"name"`.
  const m = /^\s*"([^"]*)"/.exec(attr.args);
  return m ? m[1]! : null;
}

function extractArrayArg(raw: string, key: string): string[] {
  const re = new RegExp(key + '\\s*:\\s*\\[([^\\]]*)\\]');
  const m = re.exec(raw);
  if (!m) return [];
  return m[1]!
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function isInCompositeArgs(raw: string, fieldName: string): boolean {
  const m = /^\s*\[([^\]]*)\]/.exec(raw);
  if (!m) return false;
  return m[1]!
    .split(',')
    .map((s) => s.trim())
    .includes(fieldName);
}
