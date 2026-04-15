import { describe, expect, it } from 'vitest';
import { LexError, tokenize } from '../src/lexer.js';

describe('tokenize', () => {
  it('lexes a simple model header', () => {
    const toks = tokenize('model User {\n}').map((t) => t.kind);
    expect(toks).toEqual(['ident', 'ident', 'lbrace', 'newline', 'rbrace', 'eof']);
  });

  it('separates @ and @@ attribute markers', () => {
    const toks = tokenize('@id @@index').filter((t) => t.kind !== 'eof');
    expect(toks.map((t) => t.kind)).toEqual(['at', 'ident', 'double_at', 'ident']);
  });

  it('recognises list and optional modifiers as punctuation', () => {
    const toks = tokenize('posts Post[]? ').map((t) => t.kind);
    expect(toks).toEqual(['ident', 'ident', 'lbracket', 'rbracket', 'question', 'eof']);
  });

  it('captures string literals with escapes', () => {
    const toks = tokenize('name "postgres\\n"');
    const str = toks.find((t) => t.kind === 'string');
    expect(str?.value).toBe('postgres\n');
  });

  it('skips // line comments', () => {
    const toks = tokenize('id Int // primary key\n').map((t) => t.kind);
    expect(toks).toEqual(['ident', 'ident', 'newline', 'eof']);
  });

  it('tracks line numbers across newlines', () => {
    const toks = tokenize('a\nb\nc').filter((t) => t.kind === 'ident');
    expect(toks.map((t) => t.line)).toEqual([1, 2, 3]);
  });

  it('throws LexError on unterminated string', () => {
    expect(() => tokenize('x "oops\n')).toThrow(LexError);
  });

  it('throws LexError on unexpected character', () => {
    expect(() => tokenize('model User { $ }')).toThrow(/unexpected character/);
  });
});
