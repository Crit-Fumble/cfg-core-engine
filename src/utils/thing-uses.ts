/**
 * What may be done with a thing on a map, and what comes of it: its own, a prop Actor's included as it is read through one
 * (props.ts), and where it says nothing, what its tile comes with, as a door comes with Open and Close. A list with nothing
 * in it is a thing's own too: a Game Master who takes away what its tile comes with leaves nothing to do.
 */
import type { GameEvent } from '../types/events.ts'
import type { Interaction, Thing, ThingState, Tile } from '../types/map/map.ts'

type Tiles = Readonly<Record<string, Tile>>

export const interactionsOf = (thing: Pick<Thing, 'tile' | 'interactions'>, tiles: Tiles): readonly Interaction[] =>
  thing.interactions ?? tiles[thing.tile]?.interactions ?? []

export const eventsOf = (thing: Pick<Thing, 'tile' | 'events'>, tiles: Tiles): readonly GameEvent[] => thing.events ?? tiles[thing.tile]?.events ?? []

export const thingState = (thing: Pick<Thing, 'tile'>, tiles: Tiles): ThingState => (tiles[thing.tile]?.openOf === undefined ? 'closed' : 'open')

/** What may be done with a thing as it stands now: a closed door is opened, and an open one closed. */
export function usesNow(thing: Pick<Thing, 'tile' | 'interactions'>, tiles: Tiles): Interaction[] {
  const state = thingState(thing, tiles)
  return interactionsOf(thing, tiles).filter(each => each.when === undefined || each.when === state)
}

/** Whether a thing stands closed and comes with a way to open it, so what it holds waits until it is opened. */
export const isShut = (thing: Pick<Thing, 'tile' | 'interactions'>, tiles: Tiles): boolean => usesNow(thing, tiles).some(each => each.when === 'closed')
