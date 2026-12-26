/**
 * Things on a map a character may do something with (types/map/map.ts `Interaction`), for the world. A
 * character beside a thing (within a square of its square) is offered each of its interactions that goes with how it
 * stands, closed or open, as a verb, `thing:<thing>:<interaction>`, at the cost its game system gives how it is done, one
 * done with the free object interaction with the Utilize action too, for once that is spent; none that opens it while its
 * events have locked it (its self flag `locked`). Taken at a round's end, the game log says so, and the thing's events say
 * what comes of it (owner, 2026-11-27): a check, words, the thing becoming another tile or being removed, for everyone on its
 * map. Its table keeps what became of it (kept.ts), and a map saved again keeps it too, by the things' ids: its tile, a thing
 * play put down where the map had none, and what a thing holds (owner, 2026-11-29; loot.ts).
 */
import type { KeptThing, KeptThings } from '../types/kept.ts'
import type { Verb } from '../types/actions.ts'
import type { Vec } from '../types/grid.ts'
import type { HeldItem, Interaction, InteractionKind, Thing } from '../types/map/map.ts'
import type { ServerMessage, ThingChange } from '../types/protocol/server.ts'
import type { GridRules } from '../types/system/info.ts'
import type { Space } from '../types/footprint.ts'
import { squaresApart } from '../utils/footprint.ts'
import { cellOf, floorKey, isOpen, terrainOf, thingName, thingsChanged } from '../utils/map.ts'
import { usesNow } from '../utils/thing-uses.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Loot } from './loot.ts'
import type { Place } from './places.ts'

const PREFIX = 'thing:'
const UTILIZE_PREFIX = 'thing-utilize:'
/** Board Game Icons for how each is done. */
const ICON: Readonly<Record<InteractionKind, string>> = { utilize: 'hand_card', interact: 'card_lift', search: 'dice_question', study: 'cards_seek' }

type ThingHost = {
  system: GameSystem
  grid: GridRules
  tellPlace(place: Place, message: ServerMessage): void
  /** Whether a thing's events have locked it (its self flag `locked`). */
  locked(place: Place, thing: string): boolean
}

/**
 * A verb done with the free object interaction, by its id and its name, and again with the Utilize action, by `utilizing`, for
 * once that is spent, where the game system tells the two apart. `source` is the thing it is done with.
 */
export function freeOrUtilized(
  { interactionCost }: Pick<GameSystem['actions'], 'interactionCost'>, id: string, utilizing: string, does: string, source: string, options?: Verb['options'],
): Verb[] {
  const [free, utilize] = [interactionCost('interact'), interactionCost('utilize')]
  const verb = (each: Pick<Verb, 'id' | 'label' | 'cost'> & { short: string }): Verb =>
    ({ ...each, icon: ICON.interact, target: 'none', repeats: false, source, ...(options ? { options } : {}) })
  return [
    verb({ id, label: `${does} (${source})`, short: does, cost: free }),
    ...(utilize === free ? [] : [verb({ id: utilizing, label: `${does} with the Utilize action (${source})`, short: `${does} (Utilize)`, cost: utilize })]),
  ]
}

export class Things {
  readonly #host: ThingHost
  /** What has become of things, by the place they are on and their ids. */
  readonly #changed = new Map<Place, Map<string, KeptThing>>()
  /** What takes Items off the map and puts them on it (loot.ts), whose Take is offered beside the things that hold them. */
  loot: Loot | null = null

  constructor(host: ThingHost) {
    this.#host = host
  }

  /** What one whose space stands on a map may do with the things beside it, as verbs: their interactions, and taking what they hold. */
  verbs(place: Place, space: Space): Verb[] {
    const { actions } = this.#host.system
    const uses = place.map.things.flatMap(thing => {
      if (!thing.id || squaresApart(space, { at: cellOf(thing), size: 1 }) > 1) return []
      const source = this.nameOf(place, thing)
      return this.#usesNow(place, thing).flatMap(({ id, name, kind }): Verb[] => {
        const does = `${thing.id}:${id}`
        if (kind === 'interact') return freeOrUtilized(actions, `${PREFIX}${does}`, `${UTILIZE_PREFIX}${does}`, name, source)
        return [{
          id: `${PREFIX}${does}`, label: `${name} (${source})`, short: name, icon: ICON[kind], cost: actions.interactionCost(kind), target: 'none',
          repeats: false, source,
        }]
      })
    })
    return [...uses, ...(this.loot?.verbs(place, space) ?? [])]
  }

  /** What may be done with a thing as it stands: nothing that opens it while it is locked. */
  #usesNow(place: Place, thing: Thing): Interaction[] {
    const uses = usesNow(thing, place.map.tiles)
    return thing.id && this.#host.locked(place, thing.id) ? uses.filter(each => each.when !== 'closed') : uses
  }

  /** The thing and its interaction a verb names, on a map, if it is one that may be done with it now. */
  find(place: Place, verb: string): { thing: Thing & { id: string }; interaction: Interaction } | null {
    const prefix = [PREFIX, UTILIZE_PREFIX].find(each => verb.startsWith(each))
    if (!prefix) return null
    const [thingId, interactionId] = verb.slice(prefix.length).split(':')
    const thing = place.map.things.find(each => each.id === thingId)
    const interaction = thing && this.#usesNow(place, thing).find(each => each.id === interactionId)
    return thing && interaction ? { thing: thing as Thing & { id: string }, interaction } : null
  }

  /** The square a thing would fill by becoming another tile, as a door does as it is closed; null where it fills none open now. */
  filling(place: Place, id: string, tile: string): Vec | null {
    const thing = place.map.things.find(each => each.id === id)
    const at = thing && cellOf(thing)
    return at && isOpen(place.map, at) && !isOpen(thingsChanged(place.map, [{ id, tile }]), at) ? at : null
  }

  /** Whether a thing's events have locked it. */
  locked(place: Place, id: string): boolean {
    return this.#host.locked(place, id)
  }

  /** A thing's name, as its tile's. */
  nameOf(place: Place, thing: Thing): string {
    return thingName(thing, place.map.tiles)
  }

  /** A thing becomes another tile, or with null is gone: kept with its table (kept.ts), and everyone on its map is told. */
  change(place: Place, id: string, tile: string | null): void {
    const was = this.#of(place).get(id)
    // One play put down and now gone is forgotten whole.
    if (tile === null && was?.thing) this.#of(place).delete(id)
    else this.#of(place).set(id, { ...was, tile })
    this.apply(place)
    this.#host.tellPlace(place, { t: 'thing', id, tile })
  }

  /** Puts down a thing where the map had none (an Item dropped, loot.ts): kept with its table, and everyone on its map is told. */
  add(place: Place, thing: Thing & { id: string }): void {
    this.#of(place).set(thing.id, { thing })
    this.apply(place)
    this.#host.tellPlace(place, { t: 'thing', id: thing.id, tile: thing.tile, thing })
  }

  /** What a thing holds now: what play left in it, else what it was built holding. */
  held(place: Place, thing: Thing & { id: string }): HeldItem[] {
    return this.#changed.get(place)?.get(thing.id)?.items ?? thing.items ?? []
  }

  /** What a thing holds is now `items`, kept with its table. */
  hold(place: Place, id: string, items: readonly HeldItem[]): void {
    const was = this.#of(place).get(id)
    this.#of(place).set(id, { ...was, items: [...items] })
  }

  /** Whether a thing's hoard has been opened in play (loot.ts), since its table kept it or its scene was last reset. */
  opened(place: Place, id: string): boolean {
    return this.#changed.get(place)?.get(id)?.opened === true
  }

  /** A thing's hoard is opened, holding `items` now: kept with its table, so it rolls no more until its scene is reset. */
  open(place: Place, id: string, items: readonly HeldItem[]): void {
    const was = this.#of(place).get(id)
    this.#of(place).set(id, { ...was, items: [...items], opened: true })
  }

  /** A map, given again or first made: what became of its things is put back, and how it is walked is worked out again. */
  apply(place: Place): void {
    const changes = this.changes(place)
    if (!changes.length) return
    place.map = thingsChanged(place.map, changes)
    place.terrain = terrainOf(place.map, this.#host.grid)
    place.walkable = terrainOf(place.map, this.#host.grid, new Set(place.exits.keys()))
  }

  /** What became of every thing, by its level's floorKey and its id, for its table to keep (kept.ts): a tile changed alone, as that tile. */
  keep(): Record<string, KeptThings> {
    const kept = (each: KeptThing): KeptThings[string] => (each.thing || each.items || each.opened ? each : (each.tile ?? null))
    return Object.fromEntries([...this.#changed].map(([{ map }, changed]) => [
      floorKey(map.world, map.id, map.level), Object.fromEntries([...changed].map(([id, each]) => [id, kept(each)])),
    ]))
  }

  /** What a table kept of a map's things put back, as its map is made. */
  restore(place: Place, kept: Readonly<KeptThings> | undefined): void {
    if (!kept) return
    this.#changed.set(place, new Map(Object.entries(kept).map(([id, each]) => [id, each && typeof each === 'object' ? each : { tile: each }])))
    this.apply(place)
  }

  /** Forgets what became of a map's things, those named or every one, as a reset does (resets.ts): its map is to be given again. */
  forget(place: Place, ids: readonly string[] | null): void {
    const changed = this.#changed.get(place)
    if (!changed) return
    for (const id of ids ?? [...changed.keys()]) changed.delete(id)
    if (!changed.size) this.#changed.delete(place)
  }

  /** What has become of the things on a map, by id, as the zone is told: each one's tile, and a thing play put down, whole. */
  changes(place: Place): ThingChange[] {
    return [...(this.#changed.get(place) ?? [])].flatMap(([id, each]) => {
      if (each.thing) return [{ id, tile: each.tile === undefined ? each.thing.tile : each.tile, thing: each.thing }]
      return each.tile === undefined ? [] : [{ id, tile: each.tile }]
    })
  }

  #of(place: Place): Map<string, KeptThing> {
    const changed = this.#changed.get(place) ?? new Map<string, KeptThing>()
    this.#changed.set(place, changed)
    return changed
  }
}
