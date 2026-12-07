/**
 * Props as Actors (owner, 2026-11-28: things are Actors, called props): a prop a scene places is made from an Actor of PlayTable's own type,
 * `playtable.prop`, as a Foundry module adds a document sub-type. Such an Actor holds what every one placed from it is:
 * its name, the catalog tile it is played as, and the interactions and events each has, under `flags.playtable`, which a
 * placed one may override. It is drawn as its tile's art unless its prototype token's texture names a picture or a 3D model,
 * as Foundry keeps a token's image (owner, 2026-11-28), which a placed one may override too. The engine ships one for each
 * thing of its catalog, in a pack of its own.
 */
import type { WorldDocument } from '../types/documents.ts'
import type { Thing } from '../types/map/map.ts'
import { isArtSource } from './models.ts'

/** The Actor type of a prop, and the pack of those the engine ships. */
export const PROP_TYPE = 'playtable.prop'
export const PROPS_PACK = 'playtable.props'

/** Whether an Actor is a prop's. */
export const isPropActor = (actor: Pick<WorldDocument, 'type'>): boolean => actor.type === PROP_TYPE

type Bag = Record<string, unknown>
const bag = (value: unknown): Bag => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {})

/** What a prop Actor keeps under `flags.playtable`, unchecked: its tile, and its interactions and events, as they are. */
export const propFlags = (actor: WorldDocument): Bag => bag(bag(actor.flags).playtable)

/** The catalog tile a prop Actor is played as, and drawn as unless it names art of its own; null for none. */
export const propTile = (actor: WorldDocument): string | null => {
  const tile = propFlags(actor).tile
  return typeof tile === 'string' ? tile : null
}

/** What a prop Actor's prototype token draws it as in place of its tile's art, a picture standing or not, or a model; none for none. */
export function propLook(actor: WorldDocument): Pick<Thing, 'src' | 'standing'> {
  const token = bag(actor.prototypeToken)
  const src = bag(token.texture).src
  if (!isArtSource(src)) return {}
  return { src, ...(bag(bag(token.flags).playtable).standing === true ? { standing: true } : {}) }
}
