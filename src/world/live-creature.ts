/**
 * A creature as the world keeps it while it lives on a map (creatures.ts): what it is doing, who plays, commands or leads
 * it, and how it fights; and what is made of it for its events, its table and everyone who sees it.
 */
import { KIND_DISPOSITION } from '../config/creatures.ts'
import type { CreatureDef } from '../types/creature.ts'
import type { Disposition } from '../types/disposition.ts'
import type { Vec } from '../types/grid.ts'
import type { ActorView } from '../types/protocol/server.ts'
import type { Holder } from './events/events.ts'
import { heightView, lyingView, type Body, type Place } from './places.ts'
import type { Fighter } from './verbs.ts'
import type { Space } from '../types/footprint.ts'
import { centerOf } from '../utils/footprint.ts'

/**
 * What a creature is doing: walking up to a player's character or a creature (to within so many
 * squares, 1 unless it says), keeping away from one, following its leader, going home, or walking to
 * a square one who directs the scene sent it to.
 */
type Goal = { kind: 'approach' | 'flee' | 'follow'; target: string; within?: number } | { kind: 'go-home' } | { kind: 'go-to'; at: Vec }

/** A creature no player plays, brought to life from its map's content. */
export type Creature = {
  /** How the world names it to everyone: its world's id, its scene's and its own. */
  id: string
  def: CreatureDef
  place: Place
  /** The place its map puts it in, which it goes back to when it is let go. */
  home: Place
  /** The player whose character it follows, or null. */
  leader: string | null
  body: Body
  /** When the step it is taking ends by the world's clock. */
  stepEndsAt: number
  goal: Goal | null
  /** The players each event whose page in force is set off by coming near found within reach when it last looked, by the event's id. */
  noticed: Map<string, Set<string>>
  /** The player who plays it now, or null. */
  controller: string | null
  /** The player who commands it, a bot or a person, or null. */
  commander: string | null
  /** The player whose character rides it (owner, 2026-11-30; mounts.ts), or null. */
  rider: string | null
  /** How long it has been ridden hard since it last rested, in seconds of game time, and when it last carried a rider anywhere. */
  riddenHard: number
  workedAt: number | null
  /** When it last said or did something its commander sent, for the limit on how often. */
  spokeAt: number[]
  /** It as it fights (verbs.ts): its state from its stat block, what is selected for it, and its target. */
  fighter: Fighter
  /** How it stands toward the players' characters now, when a fight has changed it from its map's. */
  disposition: Disposition | null
  /** Hidden by a Game Master now (owner, 2026-11-28): as its map starts it, until one shows it or hides it. */
  hidden: boolean
}

/** What a creature is made from, its stat block and its map's Speeds, to tell one made afresh by a map saved again. */
export const makeOf = (def: CreatureDef): string => JSON.stringify([def.statBlock ?? null, def.speed, def.speeds ?? {}])

/** A creature as its events know it, at the middle of the squares it takes up (utils/footprint.ts). */
export const holderOf = (creature: Creature, taken: Space = { at: creature.body.at, size: 1 }): Holder => ({
  id: creature.id, name: creature.def.name, events: creature.def.events, place: creature.place, at: centerOf(taken),
})

/** How a creature stands toward the players' characters: as a fight turned it, as its map sets it, or as its kind is. */
export const dispositionOf = (creature: Creature): Disposition => creature.disposition ?? creature.def.disposition ?? KIND_DISPOSITION[creature.def.kind]

/** A creature as everyone on its map sees it, taking so many of a square's places, its space so many squares across. */
export const view = (creature: Creature, places: number, size = 1): ActorView => {
  const { id, def, body, leader } = creature
  return {
    id, x: body.at.x, y: body.at.y, facing: body.facing, name: def.name, kind: def.kind, ...heightView(body), ...lyingView(body),
    disposition: dispositionOf(creature), ...(leader ? { leader } : {}), ...(def.hireable ? { hireable: true } : {}),
    ...(def.rideable ? { rideable: true } : {}), ...(places === 1 ? {} : { places }),
    ...(creature.hidden ? { hidden: true } : {}), ...(size > 1 ? { size } : {}),
  }
}
