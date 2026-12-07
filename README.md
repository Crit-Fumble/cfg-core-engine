# cfg-core-engine

The rule-free engine behind Crit-Fumble's games, published as `@crit-fumble/core-engine`. It holds what a game and its game
system speak to each other:

- `types/system/`: the `GameSystem` interface a game system implements (its movement, actions, creatures, characters,
  travel and documents), which the engine plays without knowing a rule;
- `types/`: the shapes they exchange, from maps and creatures to the wire protocol, verbs and sheets;
- `config/` and `utils/`: fixed data and plain functions over those shapes (grids, footprints, cover, scales, facing);
- `utils/dice`, `utils/formula`: dice and a dice-formula roller in the grammar of FoundryVTT's `Roll` (these use Node);
- `world/`: the world a table plays in (Node): `world/world/world`'s `World` puts together seats, scenes, steps, heights,
  jumps, mounts, travel, vision, creatures and their minds, things and loot, fights in real time and in turns, chat and
  events, and `world/handle` does what a player asks of it. A game gives it its content, roles and documents
  (`world/content`, `world/roles`, `world/documents`), and may extend `World` and `handle` with its own;
- `clients/content` (Node): worlds and their scenes read from a folder of files and saved back to it, each checked as it
  is read against `content/`'s schemas; `clients/table-store`, what a table keeps of play, in a JSON file a table;
  `protocol/ws-messages`, the check of what a client sends on the socket;
- `stage/`: the map drawn in a browser with three.js (a peer dependency): levels, ground and walls, tiles and 3D models,
  tokens on pawns, 2D actors and 3D figures, rings, fog and light, the camera, the minimap and picking. It asks for its art
  under the page's address, as PlayTable serves it; `dom/` holds the small browser helpers it shares with a game's client;
- `testing/`: a stand-in game system with no rule of any real one, test maps, and a test world, for a game's own tests.

Games built on it include PlayTable (`cfg-server-playtable`); game systems built for it include Realms of the Fifth System
(`cfg-system-rotfs`).

## Use

```sh
npm install @crit-fumble/core-engine
```

```ts
import type { GameSystem } from '@crit-fumble/core-engine/types/system/system'
import { rollFormula } from '@crit-fumble/core-engine/utils/formula'
```

Each module is its own entry point, by its path under `src/` without its ending; `docs/layout.md` says where each kind
of module lives. The package is published to GitHub Packages, which asks for a GitHub login to install any package: name
the registry for the `@crit-fumble` scope (this repo's `.npmrc`) and give npm a token, for example
`env "npm_config_//npm.pkg.github.com/:_authToken=$(gh auth token)" npm install`.

## Develop

Node 24 or later. `npm ci`, then `npm run typecheck`, `npm test` and `npm run build`. `stage/` and `dom/` are checked and
built for a browser, with no Node (`tsconfig.stage.json`); everything else for Node. Tests run the TypeScript sources
directly with Node's test runner. A `v*` tag publishes a release (`.github/workflows/release.yml`).

## License

AGPL-3.0-only (`LICENSE`).
