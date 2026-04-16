# prisma-erd

A tiny CLI that parses a `schema.prisma` file and emits a **Mermaid ER diagram**
that renders natively inside GitHub READMEs, PR comments, dev.to articles, and
any Markdown host that speaks Mermaid.

- Zero runtime dependencies (hand-written recursive descent parser, ~300 lines).
- Outputs **Mermaid**, **Graphviz DOT**, or **JSON**.
- Detects 1:1 / 1:N / implicit M:N relations, primary keys, foreign keys, and unique columns.
- Ships as a multi-stage Docker image (~136 MB, non-root user, Node 20 Alpine).
- No Puppeteer, no headless browser, no image generation. The output is text — paste it anywhere Mermaid renders.

## Why this exists

Prisma's official generators don't ship an ER diagram. The popular third-party
option (`prisma-erd-generator`) works, but it pulls Puppeteer to render a PNG.
That's heavy for a CI step whose job is to keep a single SVG in sync with
`schema.prisma`. If you just want a diagram you can paste into a README, what
you want is **Mermaid text**, not a rasterised image.

## Install & run

The easiest way to try it is Docker:

```bash
docker build -t prisma-erd .
docker run --rm -v "$PWD:/work" prisma-erd /work/prisma/schema.prisma
```

Or locally with Node 20+:

```bash
npm install
npm run build
node dist/main.js prisma/schema.prisma
```

## Usage

```
prisma-erd <schema.prisma> [options]

OPTIONS
  --format <mermaid|dot|json>   output format (default: mermaid)
  --include Model,Model         only include listed models
  --exclude Model,Model         exclude listed models
  --no-types                    omit field types (compact diagrams)
  -h, --help                    show help
  -v, --version                 print version

EXIT CODES
  0  success
  1  parse error
  2  bad args
```

## Example

Given the standard Prisma blog schema:

```prisma
model User {
  id      Int      @id @default(autoincrement())
  email   String   @unique
  posts   Post[]
  profile Profile?
}

model Post {
  id       Int    @id @default(autoincrement())
  title    String
  author   User   @relation(fields: [authorId], references: [id])
  authorId Int
  tags     Tag[]
}

model Profile {
  id     Int  @id @default(autoincrement())
  user   User @relation(fields: [userId], references: [id])
  userId Int  @unique
}

model Tag {
  id    Int    @id @default(autoincrement())
  name  String @unique
  posts Post[]
}
```

`prisma-erd schema.prisma` emits:

```mermaid
erDiagram
  Post {
    Int id PK
    String title
    Int authorId FK
  }
  Profile {
    Int id PK
    Int userId FK,UK
  }
  Tag {
    Int id PK
    String name UK
  }
  User {
    Int id PK
    String email UK
  }

  Post }o--o{ Tag : tags
  Post ||--o{ User : author
  Profile ||--o| User : user
```

Paste that block (with the triple-backtick `mermaid` fence) into a GitHub README
and the diagram renders inline.

## Relation detection

- **1:N** — one side is a list (`posts Post[]`), the other is a scalar reference.
  The side with `@relation(fields: [...])` owns the foreign key.
- **1:1** — same shape but the scalar side is `@unique`. Zero-or-one is expressed
  via `?`.
- **Implicit M:N** — both sides are lists. Rendered with `}o--o{`.

Field modifiers shown in the output:

| Modifier | Meaning                          |
|----------|----------------------------------|
| `PK`     | Primary key (`@id` or `@@id`)    |
| `FK`     | Foreign key column                |
| `UK`     | Unique column                     |
| `NULL`   | Nullable (`?`) scalar             |

## Formats

- `--format mermaid` — Mermaid ER diagram (default).
- `--format dot` — Graphviz DOT (`dot -Tpng erd.dot -o erd.png`).
- `--format json` — Structured dump for custom renderers or doc generators.

## Non-goals

- No evaluation of attribute expressions. `@default(autoincrement())` is parsed
  as an opaque attribute; we don't care what it means.
- No multi-file schema (the preview `prisma.schema.folder` feature) — point the
  CLI at a single file.
- No referential action annotations (`onDelete`, `onUpdate`) in the rendered
  diagram. They're in the JSON output if you need them for custom rendering.
- Not a linter. We accept permissively and only hard-fail on truly unparseable
  input.

## Development

```bash
npm install
npm run typecheck
npm test          # vitest, 45 tests across lexer, parser, analyzer, formatters, main
```

The parser is split into four small modules you can read in one sitting:

- `src/lexer.ts` — token stream with line/column tracking.
- `src/parser.ts` — recursive descent over models, enums, fields, attributes.
- `src/analyzer.ts` — AST → ER graph with relation pairing.
- `src/formatters/` — mermaid / dot / json.

## License

MIT.

<!-- sen-publish:links -->
## Links

- 📝 記事: https://sen.ltd/portfolio/articles/prisma-erd/
- 📝 dev.to: https://dev.to/sendotltd/parsing-prisma-schema-by-hand-a-300-line-cli-that-emits-mermaid-er-diagrams-599
<!-- /sen-publish:links -->
