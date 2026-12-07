# Contributing

Changes come in as pull requests into `next`: one review, squashed. Before opening one, run `npm run typecheck`,
`npm test` and `npm run build`, and add tests for what you change. The engine knows no game's rules: anything that is a
rule belongs in a game system, behind the `GameSystem` interface.

Where each file goes, and where its tests sit, is in `docs/layout.md`.
