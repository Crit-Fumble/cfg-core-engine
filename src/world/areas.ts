/**
 * Regions and scenes as they hold events, for the world (events.ts; owner, 2026-11-26). A region is a
 * box of squares on a level of a scene; a character stepping into it sets off its events that wait for
 * one to enter, stepping out those that wait for one to leave, and each round its events set off each round
 * once for each character in it, as Foundry's token round events are (owner, 2026-11-27), so an event may
 * be a trap that catches everyone it holds. A scene's own events are set off as a
 * character comes onto any level of it or goes off it, and each round while anyone is on it; a page of
 * either that comes into force runs once. What a region or a scene says or does is told in the game log
 * of the level the character is on, as a narrator tells it.
 *
 * Who is where is looked at as the clock ticks, so a step, a way taken, a shove and a Game Master's hand
 * all count alike.
 *
 * A thing holds events too (owner, 2026-11-26), told as a region's are: set off as a character uses it,
 * one of what may be done with it done, and each round while anyone is on its level.
 *
 * A region may carry a hazard (owner, 2026-11-27), which the game system judges on every character and
 * creature in it (5e: the SRD's Environmental Effects): as one comes into it for the first time on a turn,
 * and as each of its turns starts there, an encounter's member on its own turn and everyone else as each
 * round of the world's clock ends. The rounds each has spent in each region are kept with the table, so a
 * hazard's hours go on counting though one steps out and back, or the table closes and opens again.
 */
import type { Space } from '../types/footprint.ts'
import { cellsOf } from '../utils/footprint.ts'
import type { GameMap, Region, Thing } from '../types/map/map.ts'
import type { HazardAt } from '../types/system/system.ts'
import type { Events, Holder } from './events/events.ts'
import type { Place, Player } from './places.ts'
import type { Scenes } from './scenes.ts'
import { thingName } from '../utils/map.ts'
import { eventsOf } from '../utils/thing-uses.ts'

type AreasHost = {
  /** Everyone at the table, connected or away. */
  players(): Iterable<Player>
  scenes(): Scenes
  events(): Events
  /** Every character and creature on a map, as a hazard needs it. */
  bodies(): Iterable<HazardBody>
  /** Whether one takes turns in an encounter, so its turns start as the encounter says (`turnStarts`), not as the world's rounds end. */
  onTurns(id: string): boolean
  /** One in a region with a hazard, by its fighter's id: the game system judges it. */
  hazard(id: string, hazard: string, at: HazardAt): void
}

/** One on a map as a hazard needs it: its fighter's id, its space (where it stands, how many squares across), and whether it swims. */
export type HazardBody = Space & { id: string; place: Place; swimming: boolean }

/** A region's id as its events know it, and a scene's. */
const regionId = (map: { world: string; id: string }, region: Region): string => `region:${map.world}/${map.id}/${region.id}`
const sceneId = (map: { world: string; id: string }): string => `scene:${map.world}/${map.id}`
/** A thing's id as its events know it: its scene's, its level and its own id there. */
export const thingHolderId = (map: { world: string; id: string; level: number }, thing: string): string => `thing:${map.world}/${map.id}/${map.level}/${thing}`

/** The middle of a region's box, a point in squares. */
const middleOf = ({ area }: Region): { x: number; y: number } => ({ x: area.x + area.width / 2, y: area.y + area.height / 2 })

/** Whether a square lies in a region's box. */
const inside = (region: Region, at: { x: number; y: number }): boolean =>
  at.x >= region.area.x && at.y >= region.area.y && at.x < region.area.x + region.area.width && at.y < region.area.y + region.area.height

export class Areas {
  readonly #host: AreasHost
  /** The regions each character stood in when last looked, by the player's id, each by its id. */
  readonly #inside = new Map<string, Set<string>>()
  /** The scene each character was on when last looked, by the player's id: its world's id and its own. */
  readonly #on = new Map<string, { world: string; id: string }>()
  /** The rounds each character and creature has spent in each region with a hazard, by its id and the region's. */
  readonly #exposed = new Map<string, Map<string, number>>()
  /** The regions with hazards each stood in when last looked, and those it came into this turn, by its id. */
  readonly #inHazards = new Map<string, Set<string>>()
  readonly #enteredThisTurn = new Map<string, Set<string>>()

  constructor(host: AreasHost, kept: Readonly<Record<string, Record<string, number>>> = {}) {
    this.#host = host
    for (const [id, regions] of Object.entries(kept)) this.#exposed.set(id, new Map(Object.entries(regions)))
  }

  /** A region or a scene as its events know it, by its id; null for one there is no longer. */
  holder(id: string): Holder | null {
    const [kind, path] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)]
    const [world, scene, region] = path.split('/')
    const map = world && scene ? this.#host.scenes().scene(world, scene) : undefined
    if (!map) return null
    if (kind === 'thing') {
      const [, , level, thingId] = path.split('/')
      const place = this.#host.scenes().placeAt(map.world, map.id, Number(level))
      const thing = place?.map.things.find(each => each.id === thingId)
      return place && thing ? this.#thingHolder(place, thing) : null
    }
    if (kind === 'scene') return this.#sceneHolder(map, this.#host.scenes().arrivalPlace(map.world, map.id))
    const found = map.regions.find(each => each.id === region)
    const place = found ? this.#host.scenes().placeAt(map.world, map.id, found.level) : undefined
    return found && place ? { id, name: found.name, events: found.events, place, kind: 'region', at: middleOf(found) } : null
  }

  /** Looks at where every character stands, and sets off what entering and leaving set off; then runs each page come into force. */
  tick(): void {
    const events = this.#host.events()
    const here = new Set<Player>()
    for (const player of this.#host.players()) {
      if (!player.body) continue
      here.add(player)
      const { map } = player.place
      const was = this.#on.get(player.id)
      if (!was || was.world !== map.world || was.id !== map.id) {
        const left = was ? this.holder(sceneId(was)) : null
        if (left) events.fire(left, 'leaves', player)
        this.#on.set(player.id, { world: map.world, id: map.id })
        events.fire(this.#sceneHolder(map, player.place), 'enters', player)
      }
      const now = new Set(map.regions.filter(region => region.level === map.level && inside(region, player.body!.at)).map(region => regionId(map, region)))
      const before = this.#inside.get(player.id) ?? new Set()
      this.#inside.set(player.id, now)
      for (const id of before) if (!now.has(id)) this.#fire(id, 'leaves', player)
      for (const id of now) if (!before.has(id)) this.#fire(id, 'enters', player)
    }
    for (const id of [...this.#on.keys()]) {
      if (![...here].some(player => player.id === id)) {
        this.#on.delete(id)
        this.#inside.delete(id)
      }
    }
    this.#lookForHazards()
    for (const holder of this.#present(here)) events.autorun(holder)
  }

  /** The regions on a level, its scene, and its things with events of their own, as their events know them: not one that does only what its tile comes with. */
  holdersOn(place: Place): Holder[] {
    const { map } = place
    const regions = map.regions.filter(region => region.level === map.level)
    const holders = regions.map((region): Holder => ({
      id: regionId(map, region), name: region.name, events: region.events, place, kind: 'region', at: middleOf(region),
    }))
    return [this.#sceneHolder(map, place), ...holders, ...this.#thingsOn(place).filter(({ thing }) => thing.events).map(each => each.holder)]
  }

  /**
   * A round ended: each scene and thing anyone is on runs its events set off each round, once, and each region once for each
   * character in it, set off by that one; and everyone not taking turns in an encounter starts a turn of the world's clock,
   * so a hazard where it stands is judged.
   */
  endRound(): void {
    const here = new Set([...this.#host.players()].filter(player => player.body))
    const events = this.#host.events()
    for (const holder of this.#present(here)) if (holder.kind !== 'region') events.fire(holder, 'round', null)
    for (const player of here) {
      for (const id of this.#inside.get(player.id) ?? []) {
        const region = this.holder(id)
        if (region) events.fire(region, 'round', player)
      }
    }
    for (const body of this.#host.bodies()) if (!this.#host.onTurns(body.id)) this.#turnStarts(body)
  }

  /** One's turn starts in an encounter: a hazard where it stands is judged. */
  turnStarts(id: string): void {
    const body = [...this.#host.bodies()].find(each => each.id === id)
    if (body) this.#turnStarts(body)
  }

  /** What its table keeps: the rounds each has spent in each region with a hazard. */
  keep(): Record<string, Record<string, number>> {
    return Object.fromEntries([...this.#exposed].filter(([, regions]) => regions.size).map(([id, regions]) => [id, Object.fromEntries(regions)]))
  }

  /** The regions with hazards that any square of a space on a level lies in (owner, 2026-11-28: a large creature with a foot in one is in it). */
  #hazardsAt(place: Place, space: Space): Region[] {
    const { map } = place
    return map.regions.filter(region => region.hazard && region.level === map.level && cellsOf(space).some(cell => inside(region, cell)))
  }

  /**
   * Looks at where everyone stands: one come into a region with a hazard for the first time this turn is judged. One first
   * seen in a region it has spent rounds in already (as its table opens again) was there, and is not.
   */
  #lookForHazards(): void {
    const seen = new Set<string>()
    for (const body of this.#host.bodies()) {
      seen.add(body.id)
      const regions = this.#hazardsAt(body.place, body)
      const now = new Set(regions.map(region => regionId(body.place.map, region)))
      const before = this.#inHazards.get(body.id)
      this.#inHazards.set(body.id, now)
      const entered = this.#enteredThisTurn.get(body.id) ?? new Set<string>()
      this.#enteredThisTurn.set(body.id, entered)
      for (const region of regions) {
        const id = regionId(body.place.map, region)
        if (before ? before.has(id) : this.#exposed.get(body.id)?.has(id)) continue
        if (entered.has(id)) continue
        entered.add(id)
        const rounds = this.#exposed.get(body.id)?.get(id) ?? 0
        this.#host.hazard(body.id, region.hazard!, { rounds, from: rounds, entering: true, swimming: body.swimming })
      }
    }
    for (const id of [...this.#inHazards.keys()]) {
      if (seen.has(id)) continue
      this.#inHazards.delete(id)
      this.#enteredThisTurn.delete(id)
    }
  }

  /** One's turn starts where it stands: each region with a hazard there counts a round more of it, and is judged. */
  #turnStarts(body: HazardBody): void {
    this.#enteredThisTurn.delete(body.id)
    this.#spend(body, 1)
  }

  /** So many rounds pass at once in a world (its clock skipping ahead): each there in a region with a hazard spends them there, and is judged. */
  passTime(rounds: number, world: string): void {
    for (const body of this.#host.bodies()) if (body.place.map.world === world) this.#spend(body, rounds)
  }

  /** One spends so many rounds where it stands: each region with a hazard there counts them, and is judged. */
  #spend(body: HazardBody, more: number): void {
    const exposed = this.#exposed.get(body.id) ?? new Map<string, number>()
    for (const region of this.#hazardsAt(body.place, body)) {
      const id = regionId(body.place.map, region)
      const from = exposed.get(id) ?? 0
      exposed.set(id, from + more)
      this.#exposed.set(body.id, exposed)
      this.#host.hazard(body.id, region.hazard!, { rounds: from + more, from, entering: false, swimming: body.swimming })
    }
  }

  /** The scenes and the regions with a character on them or in them now, each once. */
  #present(here: ReadonlySet<Player>): Holder[] {
    const holders = new Map<string, Holder>()
    for (const player of here) {
      const { map } = player.place
      if (map.events.length) holders.set(sceneId(map), this.#sceneHolder(map, player.place))
      for (const { holder } of this.#thingsOn(player.place)) holders.set(holder.id, holder)
      for (const id of this.#inside.get(player.id) ?? []) {
        const holder = this.holder(id)
        if (holder) holders.set(id, holder)
      }
    }
    return [...holders.values()]
  }

  #fire(id: string, on: 'enters' | 'leaves', player: Player): void {
    const holder = this.holder(id)
    if (holder) this.#host.events().fire(holder, on, player)
  }

  /** The things on a level that have events, their own or their tile's, each with itself as its events know it. */
  #thingsOn(place: Place): { thing: Thing; holder: Holder }[] {
    const { things, tiles } = place.map
    return things.flatMap(thing => (thing.id && eventsOf(thing, tiles).length ? [{ thing, holder: this.#thingHolder(place, thing) }] : []))
  }

  #thingHolder(place: Place, thing: Thing): Holder {
    const name = thingName(thing, place.map.tiles)
    const events = [...eventsOf(thing, place.map.tiles)]
    return { id: thingHolderId(place.map, thing.id ?? ''), name, events, place, kind: 'thing', at: { x: thing.x, y: thing.y } }
  }

  #sceneHolder(map: GameMap, place: Place | undefined): Holder {
    return { id: sceneId(map), name: map.name, events: map.events, place: place ?? this.#host.scenes().arrivalPlace(map.world, map.id)!, kind: 'scene' }
  }
}
