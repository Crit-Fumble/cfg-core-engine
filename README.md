# cfg-core-engine

The rule-free engine behind Crit-Fumble's games, published as `@crit-fumble/core-engine`. It holds what a game and its game
system speak to each other:

- `system`: the `GameSystem` interface a game system implements (its movement, actions, creatures, characters, travel and
  documents), which the engine plays without knowing a rule;
- `models/`: the shapes they exchange, from maps and creatures to the wire protocol, verbs and sheets;
- `constants/` and `utils/`: plain data and functions over those shapes (grids, footprints, cover, scales, facing);
- `utils/dice`, `utils/formula`: dice and a dice-formula roller in the grammar of FoundryVTT's `Roll` (these use Node).

Games built on it include PlayTable (`cfg-server-playtable`); game systems built for it include Realms of the Fifth System
(`cfg-system-rotfs`).

## Use

```sh
npm install @crit-fumble/core-engine
```

```ts
import type { GameSystem } from '@crit-fumble/core-engine/system'
import { rollFormula } from '@crit-fumble/core-engine/utils/formula'
```

Each module is its own entry point, by its path under `src/` without its ending. The package is published to GitHub
Packages, which asks for a GitHub login to install any package: name the registry for the `@crit-fumble` scope (this
repo's `.npmrc`) and give npm a token, for example
`env "npm_config_//npm.pkg.github.com/:_authToken=$(gh auth token)" npm install`.

## Develop

Node 24 or later. `npm ci`, then `npm run typecheck`, `npm test` and `npm run build`. Tests run the TypeScript sources
directly with Node's test runner. A `v*` tag publishes a release (`.github/workflows/release.yml`).

## License

AGPL-3.0-only (`LICENSE`).
