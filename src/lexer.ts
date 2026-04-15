// Lexer for a pragmatic subset of the Prisma schema language.
//
// We don't need every nuance of the real Prisma grammar — just enough to find
// models, fields, relations, and enums. Attribute arguments are captured as
// opaque token streams so the parser can decide whether to interpret them.

export type TokenKind =
  | 'ident'
  | 'string'
  | 'number'
  | 'lbrace'
  | 'rbrace'
  | 'lbracket'
  | 'rbracket'
  | 'lparen'
  | 'rparen'
  | 'comma'
  | 'colon'
  | 'equals'
  | 'question'
  | 'at'
  | 'double_at'
  | 'dot'
  | 'newline'
  | 'eof';

export interface Token {
  kind: TokenKind;
  value: string;
  line: number;
  col: number;
}

export class LexError extends Error {
  constructor(message: string, public readonly line: number, public readonly col: number) {
    super(`line ${line}:${col}: ${message}`);
  }
}

const SINGLE_CHAR: Record<string, TokenKind> = {
  '{': 'lbrace',
  '}': 'rbrace',
  '[': 'lbracket',
  ']': 'rbracket',
  '(': 'lparen',
  ')': 'rparen',
  ',': 'comma',
  ':': 'colon',
  '=': 'equals',
  '?': 'question',
  '.': 'dot',
};

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let line = 1;
  let col = 1;
  const n = source.length;

  const push = (kind: TokenKind, value: string, startLine: number, startCol: number): void => {
    tokens.push({ kind, value, line: startLine, col: startCol });
  };

  while (i < n) {
    const ch = source[i]!;

    // Line comments
    if (ch === '/' && source[i + 1] === '/') {
      while (i < n && source[i] !== '\n') i++;
      continue;
    }

    // Newlines are significant: they terminate a field declaration.
    if (ch === '\n') {
      push('newline', '\n', line, col);
      i++;
      line++;
      col = 1;
      continue;
    }

    // Whitespace (not newline)
    if (ch === ' ' || ch === '\t' || ch === '\r') {
      i++;
      col++;
      continue;
    }

    // @@attribute vs @attribute
    if (ch === '@') {
      const startLine = line;
      const startCol = col;
      if (source[i + 1] === '@') {
        push('double_at', '@@', startLine, startCol);
        i += 2;
        col += 2;
      } else {
        push('at', '@', startLine, startCol);
        i++;
        col++;
      }
      continue;
    }

    // String literals (double quoted, with basic escape support)
    if (ch === '"') {
      const startLine = line;
      const startCol = col;
      let j = i + 1;
      let out = '';
      while (j < n && source[j] !== '"') {
        const c = source[j]!;
        if (c === '\n') {
          throw new LexError('unterminated string', startLine, startCol);
        }
        if (c === '\\' && j + 1 < n) {
          const nx = source[j + 1]!;
          if (nx === 'n') out += '\n';
          else if (nx === 't') out += '\t';
          else out += nx;
          j += 2;
          continue;
        }
        out += c;
        j++;
      }
      if (j >= n) throw new LexError('unterminated string', startLine, startCol);
      push('string', out, startLine, startCol);
      col += j - i + 1;
      i = j + 1;
      continue;
    }

    // Numeric literal (very loose — we don't really care about numeric semantics)
    if ((ch >= '0' && ch <= '9') || (ch === '-' && source[i + 1] !== undefined && source[i + 1]! >= '0' && source[i + 1]! <= '9')) {
      const startLine = line;
      const startCol = col;
      let j = i;
      if (source[j] === '-') j++;
      while (j < n && ((source[j]! >= '0' && source[j]! <= '9') || source[j] === '.')) j++;
      push('number', source.slice(i, j), startLine, startCol);
      col += j - i;
      i = j;
      continue;
    }

    // Identifier
    if (isIdentStart(ch)) {
      const startLine = line;
      const startCol = col;
      let j = i;
      while (j < n && isIdentCont(source[j]!)) j++;
      push('ident', source.slice(i, j), startLine, startCol);
      col += j - i;
      i = j;
      continue;
    }

    // Single-char punctuation
    const singleKind = SINGLE_CHAR[ch];
    if (singleKind) {
      push(singleKind, ch, line, col);
      i++;
      col++;
      continue;
    }

    throw new LexError(`unexpected character ${JSON.stringify(ch)}`, line, col);
  }

  push('eof', '', line, col);
  return tokens;
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentCont(ch: string): boolean {
  return isIdentStart(ch) || (ch >= '0' && ch <= '9');
}
