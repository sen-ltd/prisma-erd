// Recursive descent parser for a pragmatic subset of the Prisma schema language.
//
// What we understand:
//   - `datasource Name { ... }`       (body skipped)
//   - `generator Name { ... }`        (body skipped)
//   - `enum Name { VALUE VALUE ... }` (enum values captured)
//   - `model Name { <fields> }`       (primary target)
//
// Inside a model:
//   - <name> <type>[?|[]] <attributes...>
//   - attributes: @name, @name(args), @@name(args), ...
//
// Attribute arguments are captured as a flat token string so we can pattern
// match on relation(...) without implementing full expression evaluation.

import { type Token, type TokenKind, tokenize } from './lexer.js';

export interface Attribute {
  kind: 'field' | 'block'; // @ vs @@
  name: string;
  args: string; // raw text between parens, or '' if bare
}

export interface Field {
  name: string;
  type: string;
  optional: boolean;
  list: boolean;
  attributes: Attribute[];
  line: number;
}

export interface Model {
  name: string;
  fields: Field[];
  attributes: Attribute[];
  line: number;
}

export interface EnumDecl {
  name: string;
  values: string[];
  line: number;
}

export interface Schema {
  models: Model[];
  enums: EnumDecl[];
}

export class ParseError extends Error {
  constructor(message: string, public readonly line: number, public readonly col: number) {
    super(`line ${line}:${col}: ${message}`);
  }
}

class Cursor {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  peek(offset = 0): Token {
    return this.tokens[Math.min(this.pos + offset, this.tokens.length - 1)]!;
  }

  next(): Token {
    const t = this.tokens[this.pos]!;
    if (t.kind !== 'eof') this.pos++;
    return t;
  }

  eatNewlines(): void {
    while (this.peek().kind === 'newline') this.pos++;
  }

  expect(kind: TokenKind, hint?: string): Token {
    const t = this.peek();
    if (t.kind !== kind) {
      throw new ParseError(
        `expected ${hint ?? kind} but got ${t.kind} ${JSON.stringify(t.value)}`,
        t.line,
        t.col,
      );
    }
    return this.next();
  }
}

export function parse(source: string): Schema {
  const cursor = new Cursor(tokenize(source));
  const models: Model[] = [];
  const enums: EnumDecl[] = [];

  while (cursor.peek().kind !== 'eof') {
    cursor.eatNewlines();
    const t = cursor.peek();
    if (t.kind === 'eof') break;
    if (t.kind !== 'ident') {
      throw new ParseError(`unexpected token ${t.kind} at top level`, t.line, t.col);
    }
    const keyword = t.value;
    switch (keyword) {
      case 'model':
        models.push(parseModel(cursor));
        break;
      case 'enum':
        enums.push(parseEnum(cursor));
        break;
      case 'datasource':
      case 'generator':
      case 'type':
      case 'view':
        skipNamedBlock(cursor);
        break;
      default:
        throw new ParseError(`unknown top-level keyword "${keyword}"`, t.line, t.col);
    }
  }

  return { models, enums };
}

function parseModel(cursor: Cursor): Model {
  const kw = cursor.next(); // 'model'
  const nameTok = cursor.expect('ident', 'model name');
  cursor.expect('lbrace');
  const model: Model = {
    name: nameTok.value,
    fields: [],
    attributes: [],
    line: kw.line,
  };
  for (;;) {
    cursor.eatNewlines();
    const t = cursor.peek();
    if (t.kind === 'rbrace') {
      cursor.next();
      return model;
    }
    if (t.kind === 'eof') {
      throw new ParseError('unexpected end of file inside model', t.line, t.col);
    }
    if (t.kind === 'double_at') {
      model.attributes.push(parseAttribute(cursor));
      continue;
    }
    if (t.kind === 'ident') {
      model.fields.push(parseField(cursor));
      continue;
    }
    throw new ParseError(`unexpected ${t.kind} inside model body`, t.line, t.col);
  }
}

function parseField(cursor: Cursor): Field {
  const nameTok = cursor.expect('ident', 'field name');
  const typeTok = cursor.expect('ident', 'field type');
  let list = false;
  let optional = false;
  // Type modifiers: can appear in either order syntactically but Prisma uses
  // `Type[]` for list and `Type?` for optional. Both together is disallowed by
  // Prisma but we accept it permissively.
  for (;;) {
    const p = cursor.peek();
    if (p.kind === 'lbracket') {
      cursor.next();
      cursor.expect('rbracket');
      list = true;
      continue;
    }
    if (p.kind === 'question') {
      cursor.next();
      optional = true;
      continue;
    }
    break;
  }
  const attributes: Attribute[] = [];
  for (;;) {
    const p = cursor.peek();
    if (p.kind === 'at') {
      attributes.push(parseAttribute(cursor));
      continue;
    }
    if (p.kind === 'newline' || p.kind === 'rbrace' || p.kind === 'eof') {
      break;
    }
    throw new ParseError(
      `unexpected ${p.kind} in field "${nameTok.value}"`,
      p.line,
      p.col,
    );
  }
  return {
    name: nameTok.value,
    type: typeTok.value,
    optional,
    list,
    attributes,
    line: nameTok.line,
  };
}

function parseAttribute(cursor: Cursor): Attribute {
  const marker = cursor.next(); // @ or @@
  const kind: 'field' | 'block' = marker.kind === 'double_at' ? 'block' : 'field';
  const nameTok = cursor.expect('ident', 'attribute name');
  let name = nameTok.value;
  // Allow dotted attribute names like @db.VarChar
  while (cursor.peek().kind === 'dot') {
    cursor.next();
    const more = cursor.expect('ident', 'attribute name part');
    name += '.' + more.value;
  }
  let args = '';
  if (cursor.peek().kind === 'lparen') {
    args = captureBalanced(cursor);
  }
  return { kind, name, args };
}

// Capture everything from the next '(' through its matching ')' as raw text.
// Handles nested parens and string literals. Returns the content *between* the
// outermost parens (without the parens themselves).
function captureBalanced(cursor: Cursor): string {
  const open = cursor.expect('lparen');
  let depth = 1;
  const parts: string[] = [];
  while (depth > 0) {
    const t = cursor.next();
    if (t.kind === 'eof') {
      throw new ParseError('unterminated attribute arguments', open.line, open.col);
    }
    if (t.kind === 'lparen') {
      depth++;
      parts.push('(');
      continue;
    }
    if (t.kind === 'rparen') {
      depth--;
      if (depth === 0) break;
      parts.push(')');
      continue;
    }
    if (t.kind === 'newline') {
      parts.push(' ');
      continue;
    }
    if (t.kind === 'string') {
      parts.push(JSON.stringify(t.value));
      continue;
    }
    parts.push(t.value);
  }
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

function parseEnum(cursor: Cursor): EnumDecl {
  const kw = cursor.next(); // 'enum'
  const nameTok = cursor.expect('ident', 'enum name');
  cursor.expect('lbrace');
  const values: string[] = [];
  for (;;) {
    cursor.eatNewlines();
    const t = cursor.peek();
    if (t.kind === 'rbrace') {
      cursor.next();
      return { name: nameTok.value, values, line: kw.line };
    }
    if (t.kind === 'eof') {
      throw new ParseError('unexpected end of file inside enum', t.line, t.col);
    }
    if (t.kind === 'at' || t.kind === 'double_at') {
      // Enum value attributes and block attributes — ignore.
      parseAttribute(cursor);
      continue;
    }
    if (t.kind === 'ident') {
      values.push(cursor.next().value);
      // Consume inline attributes on the value (e.g. @map("foo"))
      while (cursor.peek().kind === 'at') parseAttribute(cursor);
      continue;
    }
    throw new ParseError(`unexpected ${t.kind} inside enum body`, t.line, t.col);
  }
}

function skipNamedBlock(cursor: Cursor): void {
  cursor.next(); // keyword
  cursor.expect('ident', 'block name');
  cursor.expect('lbrace');
  let depth = 1;
  while (depth > 0) {
    const t = cursor.next();
    if (t.kind === 'eof') {
      throw new ParseError('unterminated block', t.line, t.col);
    }
    if (t.kind === 'lbrace') depth++;
    else if (t.kind === 'rbrace') depth--;
  }
}
