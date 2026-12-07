/**
 * Which creatures a world has, for the creatures (creatures.ts): a place's brought to life where its map says or as its table kept
 * them, remade as its map is saved again, taken away with their level, and kept with the table, with those gone, which stay gone.
 */
import type { CreatureDef } from '../../types/creature.ts'
import type { Disposition } from '../../types/disposition.ts'
import type { Space } from '../../types/footprint.ts'
import type { Vec } from '../../types/grid.ts'
import type { KeptCreature } from '../../types/kept.ts'
import { standsOn } from '../../utils/footprint.ts'
import { whereOf } from '../kept.ts'
import { makeOf, type Creature } from '../live-creature.ts'
import { standing, type Place } from '../places.ts'
import type { Fighter } from '../verbs.ts'
import type { CreatureHost } from './creatures.ts'

type SpawnsHost = CreatureHost & {
  all(): Iterable<Creature>
  creature(id: string): Creature | undefined
  has(id: string): boolean
  add(creature: Creature): void
  /** A creature leaves the world, its map told; whoever played it lets it go. */
  takeAway(creature: Creature): void
  spaceOf(creature: Creature): Space
  roomAt(place: Place, at: Vec, except: unknown, size: number): Vec
}

export class Spawns {
  readonly #host: SpawnsHost
  /** What its table kept of each creature, until it is spawned; and those gone, dead or sent away, which do not come back. */
  readonly #kept: Map<string, KeptCreature>
  readonly #gone = new Set<string>()

  constructor(host: SpawnsHost, kept: Readonly<Record<string, KeptCreature>>) {
    this.#host = host
    this.#kept = new Map(Object.entries(kept))
  }

  /**
   * Brings a place's creatures to life where its map says they start, or as its table kept them:
   * with their states, where each stood (on the nearest open square to it if that is walled now, or
   * where the map says if its level is gone), the character each followed and what each had selected.
   * One its table kept as gone stays gone, and one alive already is left be.
   */
  spawn(place: Place): void {
    for (const def of place.map.creatures) {
      const id = `${place.map.world}/${place.map.id}/${def.id}`
      const kept = this.#kept.get(id)
      this.#kept.delete(id)
      if (this.#host.has(id) || (kept && 'gone' in kept)) {
        if (kept && 'gone' in kept) this.#gone.add(id)
        continue
      }
      const left = kept?.where
      const there = left ? this.#host.placeAt(left.world, left.scene, left.level) : undefined
      // One its map moved or turned since its table kept it stands as the map says now, as a scene saved in play does.
      const placed = kept?.placed
      const moved = placed && (placed.x !== def.x || placed.y !== def.y)
      const turned = placed && placed.facing !== def.facing
      const state = kept?.state ?? this.#stateOf(def, place)
      const size = this.#host.system.movement.space(state)
      const stood = there && left && !moved ? standing(this.#host.roomAt(there, left.at, null, size), turned ? def.facing : left.facing) : null
      const body = stood && left
        ? { ...stood, elevation: left.elevation ?? 0, action: left.action ?? 'walk' }
        : standing(this.#host.roomAt(place, { x: def.x, y: def.y }, null, size), def.facing)
      const fighter: Fighter = { id, state, selected: { ...kept?.selected }, target: null, verbsSent: '' }
      const leader = kept?.leader ?? null
      this.#gone.delete(id)
      this.#host.add({
        id, def, place: there ?? place, home: place, leader, body, stepEndsAt: 0, goal: leader ? { kind: 'follow', target: leader } : null,
        noticed: new Map(), controller: null, commander: null, rider: null, riddenHard: 0, workedAt: null, spokeAt: [], fighter,
        disposition: (kept?.disposition as Disposition | null | undefined) ?? null, hidden: kept?.hidden ?? def.hidden ?? false,
      })
    }
  }

  /**
   * A place's map was saved again: each creature it still has keeps what play made of it and takes its
   * new make (one whose stat block or Speeds changed, the state they give, with what play made of it
   * carried over), standing where it stood, or on the nearest open square if that is walled now; one
   * it no longer has goes, unless it follows a player's character; one it gains comes to life.
   */
  refresh(place: Place): void {
    const prefix = `${place.map.world}/${place.map.id}/`
    const defs = new Map(place.map.creatures.map(def => [`${prefix}${def.id}`, def]))
    for (const creature of [...this.#host.all()]) {
      if (creature.home !== place) continue
      const def = defs.get(creature.id)
      if (!def) {
        if (!creature.leader) this.#host.takeAway(creature)
        continue
      }
      const remade = makeOf(def) !== makeOf(creature.def)
      const moved = def.x !== creature.def.x || def.y !== creature.def.y
      const turned = def.facing !== creature.def.facing
      // Hidden or shown in its Token window and saved, it is so now, as a Foundry token's `hidden` changed is.
      if ((def.hidden ?? false) !== (creature.def.hidden ?? false)) creature.hidden = def.hidden ?? false
      creature.def = def
      if (remade) creature.fighter.state = this.#host.system.carry(creature.fighter.state, this.#stateOf(def, place))
      if (creature.place !== place || creature.leader) continue
      // Moved or turned in the builder, it stands as the map now says, as a Foundry token moved does; else where play left it.
      const [{ size }, { squeezes }] = [this.#host.spaceOf(creature), this.#host.system.grid]
      if (moved) Object.assign(creature, { body: standing(this.#host.roomAt(place, { x: def.x, y: def.y }, creature, size), def.facing), goal: null })
      else if (turned) creature.body.facing = def.facing
      // One the map now leaves no room for, not even squeezed, is nudged to where its space fits.
      if (!standsOn(place.map, this.#host.spaceOf(creature), squeezes)) creature.body.at = this.#host.roomAt(place, creature.body.at, creature, size)
    }
    this.spawn(place)
  }

  /** Every creature's state, where it stands and its disposition, and those gone, for its table to keep (kept.ts); those on a level not made yet, as kept. */
  keep(): Record<string, KeptCreature> {
    const kept: Record<string, KeptCreature> = Object.fromEntries(this.#kept)
    for (const id of this.#gone) kept[id] = { gone: true }
    for (const creature of this.#host.all()) {
      kept[creature.id] = {
        state: creature.fighter.state, disposition: creature.disposition, where: whereOf(creature.place.map, creature.body),
        placed: { x: creature.def.x, y: creature.def.y, facing: creature.def.facing },
        ...(creature.leader ? { leader: creature.leader } : {}),
        ...(Object.keys(creature.fighter.selected).length ? { selected: { ...creature.fighter.selected } } : {}),
        ...(creature.hidden !== (creature.def.hidden ?? false) ? { hidden: creature.hidden } : {}),
      }
    }
    return kept
  }

  /** Takes a level's creatures away as the level goes, but for those following a player's character, and whoever played one lets it go. */
  clear(place: Place): void {
    for (const creature of [...this.#host.all()]) if (creature.place === place && !creature.leader) this.#host.takeAway(creature)
  }

  /** Forgets what play made of creatures, by their ids, so their scene places them again as it next spawns them (resets.ts). */
  forget(ids: readonly string[]): void {
    for (const id of ids) {
      const creature = this.#host.creature(id)
      if (creature) this.#host.takeAway(creature)
      for (const each of [this.#kept, this.#gone]) each.delete(id)
    }
  }

  /** A creature's state, as its map makes it: from its stat block, at its map's Speeds. */
  #stateOf(def: CreatureDef, place: Place): unknown {
    return this.#host.system.creatures.state(def.statBlock ?? null, {
      speeds: { ...def.speeds, walk: def.speed }, rng: this.#host.rng, settings: this.#host.settings(place),
    })
  }

  /** A creature died: its table keeps it gone, until its scene is saved again and brings it back. */
  gone(id: string): void {
    this.#gone.add(id)
  }
}
