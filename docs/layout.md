# Where code lives

Every file in `src/` has one home, chosen by what the file is. When a file does two things, it is two files.

Each module is also an entry point of the package, by its path under `src/` without its ending
(`@crit-fumble/core-engine/utils/formula`). Moving a module changes what a game imports, so a move ships in a new minor
version, and its release notes list each old path beside its new one.

## The homes

| folder | what belongs |
|---|---|
| `src/types/` | every type another file imports, by domain, with the `GameSystem` interface a game system implements. A file's own types stay with it |
| `src/config/` | fixed data: tables, names and defaults. The engine reads no environment; a game passes it what it needs |
| `src/utils/` | pure functions over those types: no file system, network, DOM or module state. Name the file for what it does (`footprint.ts`), never `helpers.ts` |
| `src/protocol/` | the check of what a client sends on the socket |
| `src/content/` | what a world's files hold: their schemas, scene files, props and tokens, read and written without touching a disk |
| `src/clients/` | the engine's I/O: the folder a world's content is read from and saved to, and the file a table keeps of play in |
| `src/world/` | the world a table plays in: `world/world/world.ts`'s `World` and the parts it holds, and `world/handle.ts`, which does what a player asks |
| `src/dom/` | the small browser helpers the stage shares with a game's client |
| `src/stage/` | the map drawn in a browser with three.js |
| `src/testing/` | a stand-in game system with no rule of any real one, test maps and a test world, for the engine's tests and a game's own |

The engine knows no game's rules: anything that is a rule belongs in a game system, behind the `GameSystem` interface.

## Imports point down

```
types  <  config, utils  <  dom  <  protocol  <  content  <  clients  <  world  <  stage  <  testing
```

A file imports its own layer and the layers below it. A type-only import counts: it is still a dependency on the layer
it names. Code two layers share belongs in the lower one.

`stage/` and `dom/` run in a browser, so they import nothing of the engine that uses Node: `npm run typecheck` checks
them with the DOM's types and none of Node's (`tsconfig.stage.json`).

Import by a relative path with its `.ts` ending (`../utils/grid.ts`); the build writes each as `.js`.

## One file, one size

A file over 400 lines becomes a folder: `foo.ts` becomes `foo/foo.ts`, with its parts beside it (`foo/moves.ts`,
`foo/turns.ts`). There is no `index.ts` and no barrel: import a part by its own name. 800 lines is the hard cap.

A module exports only what it holds, never a name from another module, so each name has one path to import it by.

## Tests

Each kind of test has one home, and reaches only as far as its home allows.

- **A unit test** proves one file. It sits beside it: `foo.ts` is tested by `foo.test.ts`, and by `foo.<aspect>.test.ts`
  when it has more than one. It imports what `foo.ts` may import, its own layer and the layers below, and `testing/`: a
  test that plays the world through `testing/world.ts` sits beside the world file that holds what it tests, named for its
  aspect (`travel.ways.test.ts`), and one that spans the whole world is `world.<aspect>.test.ts`.
- **An integration test** proves several files together, through the highest of them. It sits beside that file, named
  `foo.integration.test.ts` (or `foo.<aspect>.integration.test.ts`).
- **End-to-end tests** drive a running process as its user does. The engine runs in no process of its own: a game that
  plays it tests it end to end.

`npm test` runs the layout check (below), then `node --test` over `src/**/*.test.ts`, integration tests included (they
need nothing outside the process), and the check's own test. The build leaves every test out of `dist/`, so none is
published.

## How it is enforced

- `scripts/check-layer-order.mjs` reads every file in `src/` and fails on:
  - an import that points up a layer, a test's included (a test may import `testing/`);
  - a util that does I/O, uses the DOM or three.js, imports above `utils/` or holds module state;
  - a `process.env` read anywhere;
  - a module that exports a name another module holds;
  - an `index.ts`;
  - a file over 400 lines, and any over 800;
  - a test whose name does not start with the name of the file beside it.

  It also fails on a top-level folder of `src/` that its layer list does not name, and on an import it cannot resolve.
- `scripts/check-layer-order.test.mjs` shows the check failing on each break.
- Every rule holds at zero: there is no list of exceptions. `npm test` runs the check first, in CI as well.

## Moving a file

Move it with its tests in one commit, and change nothing else in that commit, so `git diff -M` shows a rename and
import lines.
