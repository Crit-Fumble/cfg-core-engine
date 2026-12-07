/**
 * Encounters, for the world: a fight on a map, as Foundry's Encounter Tracker keeps one. One starts when
 * a hostile verb is taken on a character or a creature, or when a hostile creature sees a player's
 * character near it, or when one who directs the scene begins one by hand with those they chose
 * (muster.ts), who alone are in it; otherwise everyone of the party's side or a hostile one within sight of those who started
 * it joins, rolling Initiative (the game system's, surprised or not, by the world's settings), creatures
 * of one stat block joining together taking one roll where the system says so, and those in it take
 * turns in that order: highest first, then by Initiative bonus, then by id, unless one who directs the
 * scene orders them otherwise; or players their own characters among those tied with them, those yet
 * to take their turns this round (the SRD's Ties: the players order their characters, the GM the rest). Anyone of either side who comes into sight of it later
 * waits, and joins as
 * the next round begins. It ends after a turn when no hostile fighter still up can see one of the
 * party's still up (one begun by hand, when fewer than two in it are up), or when one who directs the
 * scene ends it, or its map is saved again. One who directs the scene may take one out of its order. Everyone on
 * the map is told its order, its round and whose turn it is as they change. How a turn goes is
 * turns.ts's; this keeps the order.
 *
 * A table keeps its fights whole (kept.ts), and one made again from it is held: its turns wait, the
 * timer stopped, until everyone in it is back or one who directs the scene goes on with it (turns.ts).
 */
import type { CombatantView, EncounterView, Side } from '../types/encounter.ts'
import type { Space } from '../types/footprint.ts'
import type { Rng } from '../types/dice.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { KeptFight } from '../types/kept.ts'
import type { Place } from './places.ts'
import { seer, type Notices } from './tactics.ts'
import type { Fighter } from './verbs.ts'

/** A fighter on a map, as an encounter needs it: where it stands, its name, its side, whether it is up and able to act, and whether it is hidden. */
/** One in a fight on a map: the squares it takes up (utils/footprint.ts), and how it stands. */
export type Present = Space & { fighter: Fighter; name: string; side: Side; up: boolean; able: boolean; hidden: boolean }

/** One in an encounter: its Initiative, and where it took another's, the Initiative it rolled (`rolled`). */
type Member = { id: string; initiative: number; bonus: number; surprised: boolean; rolled?: number }

/**
 * An encounter on a map: its round, counted from 1, those in it in order, whose turn it is by its
 * place in the order, when that turn runs out (null for no timer), and those waiting to join, each
 * with whether they were surprised; and, held as its table kept it, the time that turn had left.
 */
export type Encounter = {
  place: Place; round: number; members: Member[]; turn: number; endsAt: number | null; waiting: Map<string, boolean>
  held: { msLeft: number | null } | null
  /** Begun by hand by one who directs the scene, with those they chose. */
  byHand: boolean
}

type EncounterHost = {
  system: GameSystem
  rng: Rng
  now(): number
  /** Every fighter on a map. */
  present(place: Place): Present[]
  /** Whether one on a map sees another near enough to notice it, as the world's settings say how near. */
  notices: Notices
  log(fighter: Fighter, line: Logged): void
  tellPlace(place: Place, message: ServerMessage): void
  /** Every one of the world's settings for a map, engine's and system's, set or by default. */
  settings(place: Place): Readonly<Record<string, string>>
  /** The stat block a creature was made from, for those sharing an Initiative; null for a character or a creature of none. */
  groupOf(id: string): string | null
  /** Whether a fighter is a player's character. */
  isCharacter(id: string): boolean
}

/** Members in an order with those named first, in the order named, and the rest after as they were. */
/** The order Initiative puts members in: the highest first, then the higher bonus, then by id. */
const byInitiative = (a: Member, b: Member): number => b.initiative - a.initiative || b.bonus - a.bonus || a.id.localeCompare(b.id)

const reordered = (members: readonly Member[], ids: readonly string[]): Member[] =>
  [...new Set([...ids.flatMap(id => members.find(member => member.id === id) ?? []), ...members])]

/** Whether two sides fight each other. */
export const foes = (a: Side, b: Side): boolean => (a === 'party' && b === 'hostile') || (a === 'hostile' && b === 'party')

/** Whether two sides fight on the same side of a fight. */
export const allies = (a: Side, b: Side): boolean => a === b && a !== 'neutral'

export class Encounters {
  readonly #host: EncounterHost
  readonly #running = new Map<Place, Encounter>()

  constructor(host: EncounterHost) {
    this.#host = host
  }

  /** The encounter on a map, or null for none. */
  on(place: Place): Encounter | null {
    return this.#running.get(place) ?? null
  }

  /** The encounter a fighter is in, on whatever map, or null for none. */
  of(id: string): Encounter | null {
    for (const encounter of this.#running.values()) if (encounter.members.some(member => member.id === id)) return encounter
    return null
  }

  /** Where a fighter stands in its encounter's order, from 0; null for one in none. */
  rank(id: string): number | null {
    for (const encounter of this.#running.values()) {
      const index = encounter.members.findIndex(member => member.id === id)
      if (index >= 0) return index
    }
    return null
  }

  /** Whether a fighter is in an encounter on a map, or waiting to join it. */
  fighting(place: Place, id: string): boolean {
    const encounter = this.#running.get(place)
    return Boolean(encounter && (encounter.members.some(member => member.id === id) || encounter.waiting.has(id)))
  }

  /** The id of the one whose turn it is in an encounter. */
  current(encounter: Encounter): string | null {
    return encounter.members[encounter.turn]?.id ?? null
  }

  /** The encounter on a map as the tracker shows it, or null for none. */
  view(place: Place): EncounterView | null {
    const encounter = this.#running.get(place)
    if (!encounter) return null
    const here = new Map(this.#host.present(place).map(each => [each.fighter.id, each]))
    const order = encounter.members.flatMap((member): CombatantView[] => {
      const present = here.get(member.id)
      if (!present) return []
      return [{
        id: member.id, name: present.name, initiative: member.initiative, side: present.side, down: !present.up,
        ...(member.surprised ? { surprised: true } : {}), ...(this.#host.isCharacter(member.id) ? { character: true } : {}),
      }]
    })
    const waiting = [...encounter.waiting.keys()].flatMap(id => (here.has(id) ? [{ id, name: here.get(id)!.name }] : []))
    return { round: encounter.round, order, turn: this.current(encounter), msLeft: this.msLeft(encounter), waiting, ...(encounter.held ? { held: true } : {}) }
  }

  /** The time left on the turn of the one whose turn it is, in milliseconds; null for no timer. */
  msLeft(encounter: Encounter): number | null {
    if (encounter.held) return encounter.held.msLeft
    return encounter.endsAt === null ? null : Math.max(0, encounter.endsAt - this.#host.now())
  }

  /** An encounter its table kept, on its map again, held until everyone in it is back. */
  restore(place: Place, kept: Omit<KeptFight, 'world' | 'scene' | 'level' | 'moved'>): Encounter {
    const encounter: Encounter = {
      place, round: kept.round, members: kept.members.map(member => ({ ...member })), turn: kept.turn, endsAt: null,
      waiting: new Map(kept.waiting.map(each => [each.id, each.surprised])), held: { msLeft: kept.msLeft }, byHand: kept.byHand === true,
    }
    this.#running.set(place, encounter)
    return encounter
  }

  /**
   * A fight starts on a map with these fighters, or they join the one there: with them, everyone of a
   * side within sight of them, unless it is begun `byHand`, with them alone. Those in `surprised` roll
   * their Initiative surprised. Returns the encounter when this started it, or null when it was already
   * running: then newcomers wait to join as the next round begins.
   */
  fight(place: Place, ids: readonly string[], surprised: ReadonlySet<string> = new Set(), byHand = false): Encounter | null {
    const present = this.#host.present(place)
    const starters = present.filter(each => ids.includes(each.fighter.id))
    const running = this.#running.get(place)
    const known = (each: Present): boolean => Boolean(
      running && (running.members.some(member => member.id === each.fighter.id) || running.waiting.has(each.fighter.id)),
    )
    const near = (each: Present): boolean =>
      !byHand && each.side !== 'neutral' && starters.some(starter => this.#host.notices(place, seer(each), seer(starter)))
    const joining = present.filter(each => !known(each) && (ids.includes(each.fighter.id) || near(each)))
    if (running) {
      for (const each of joining) running.waiting.set(each.fighter.id, surprised.has(each.fighter.id))
      if (joining.length) this.send(place)
      return null
    }
    const encounter: Encounter = { place, round: 1, members: [], turn: 0, endsAt: null, waiting: new Map(), held: null, byHand }
    this.#running.set(place, encounter)
    this.#join(encounter, joining.map(each => ({ present: each, surprised: surprised.has(each.fighter.id) })))
    return encounter
  }

  /**
   * Those of a side who have come into sight of an encounter's members, and are in none, wait to join
   * it as the next round begins.
   */
  notice(encounter: Encounter): void {
    const present = this.#host.present(encounter.place)
    const inIt = present.filter(each => encounter.members.some(member => member.id === each.fighter.id))
    let changed = false
    for (const each of present) {
      if (each.side === 'neutral' || inIt.includes(each) || encounter.waiting.has(each.fighter.id) || this.of(each.fighter.id)) continue
      if (!inIt.some(member => this.#host.notices(encounter.place, seer(each), seer(member)))) continue
      encounter.waiting.set(each.fighter.id, false)
      changed = true
    }
    if (changed) this.send(encounter.place)
  }

  /** Whether the fight goes on: a hostile fighter in it still up sees one of the party's still up; one begun by hand, two in it are up. */
  goesOn(encounter: Encounter): boolean {
    const inIt = this.#host.present(encounter.place).filter(each => encounter.members.some(member => member.id === each.fighter.id))
    if (encounter.byHand) return inIt.filter(one => one.up).length >= 2
    return inIt.some(one => one.up && inIt.some(other => other.up && foes(one.side, other.side) && this.#host.notices(encounter.place, seer(one), seer(other))))
  }

  /**
   * The turn passes to the next in the order. After the last, a new round begins: those gone from
   * the map leave the order, those waiting join it, each rolling Initiative, and the first takes the
   * next turn. Returns the id of the one whose turn it is now, or null with nobody left in it.
   */
  next(encounter: Encounter): string | null {
    encounter.turn += 1
    if (encounter.turn >= encounter.members.length) {
      encounter.round += 1
      encounter.turn = 0
      const here = new Set(this.#host.present(encounter.place).map(each => each.fighter.id))
      encounter.members = encounter.members.filter(member => here.has(member.id))
      const present = this.#host.present(encounter.place)
      const joining = [...encounter.waiting].flatMap(([id, surprised]) => {
        const each = present.find(one => one.fighter.id === id)
        return each ? [{ present: each, surprised }] : []
      })
      encounter.waiting.clear()
      this.#join(encounter, joining)
      encounter.turn = 0
    }
    return this.current(encounter)
  }

  /** Those in an encounter who have left its map leave its order, the one whose turn it is staying in its place. Returns whether that one is gone. */
  prune(encounter: Encounter): boolean {
    const here = new Set(this.#host.present(encounter.place).map(each => each.fighter.id))
    const current = this.current(encounter)
    const before = encounter.members.slice(0, encounter.turn).filter(member => !here.has(member.id)).length
    encounter.members = encounter.members.filter(member => here.has(member.id) || member.id === current)
    encounter.turn -= before
    for (const id of [...encounter.waiting.keys()]) if (!here.has(id)) encounter.waiting.delete(id)
    return current !== null && !here.has(current)
  }

  /** Orders those in an encounter, by their ids: those named first in that order, the rest after as they were. */
  reorder(encounter: Encounter, ids: readonly string[]): void {
    const current = this.current(encounter)
    encounter.members = reordered(encounter.members, ids)
    encounter.turn = Math.max(0, encounter.members.findIndex(member => member.id === current))
    this.send(encounter.place)
  }

  /** One in an encounter takes another's Initiative, and its place in the order right after it (5e: a controlled mount its rider's). */
  match(encounter: Encounter, id: string, to: string): void {
    const member = encounter.members.find(each => each.id === id)
    const lead = encounter.members.find(each => each.id === to)
    if (!member || !lead || member === lead) return
    member.rolled ??= member.initiative
    member.initiative = lead.initiative
    const ids = encounter.members.flatMap(each => (each === member ? [] : each === lead ? [lead.id, member.id] : [each.id]))
    this.reorder(encounter, ids)
  }

  /** One that took another's Initiative goes back to the one it rolled, and its place in the order by it (owner, 2026-11-30: a mount dismounted). */
  unmatch(encounter: Encounter, id: string): void {
    const member = encounter.members.find(each => each.id === id)
    if (member?.rolled === undefined) return
    member.initiative = member.rolled
    delete member.rolled
    // Only it moves: the rest keep the order they had, ties a Game Master settled included.
    const others = encounter.members.filter(each => each !== member)
    const before = others.findIndex(other => byInitiative(member, other) < 0)
    const at = before < 0 ? others.length : before
    this.reorder(encounter, [...others.slice(0, at), member, ...others.slice(at)].map(each => each.id))
  }

  /**
   * Whether a player may order an encounter so, for their character `own`: all it changes is the order among
   * characters tied with it, none of whom has had its turn this round.
   */
  mayTie(encounter: Encounter, own: string, ids: readonly string[]): boolean {
    const after = reordered(encounter.members, ids)
    const moved = encounter.members.filter((member, index) => after[index]?.id !== member.id)
    const yet = new Set(encounter.members.slice(encounter.turn + 1).map(member => member.id))
    return moved.some(member => member.id === own)
      && moved.every(member => yet.has(member.id) && this.#host.isCharacter(member.id) && member.initiative === moved[0]!.initiative)
  }

  /**
   * One who directs the scene takes a fighter out of an encounter's order, or out of those waiting to
   * join it; never the one whose turn it is, whose turn ends first. Returns whether it is out.
   */
  leave(encounter: Encounter, id: string): boolean {
    if (this.current(encounter) === id) return false
    const at = encounter.members.findIndex(member => member.id === id)
    if (at >= 0) encounter.members.splice(at, 1)
    if (at >= 0 && at < encounter.turn) encounter.turn -= 1
    encounter.waiting.delete(id)
    this.send(encounter.place)
    return true
  }

  /** Ends the encounter on a map, if there is one, and tells everyone there. */
  end(place: Place): void {
    if (!this.#running.delete(place)) return
    this.#host.tellPlace(place, { t: 'encounter', encounter: null })
  }

  /** The encounters running, on every map. */
  all(): Encounter[] {
    return [...this.#running.values()]
  }

  /** Tells everyone on a map how its encounter stands. */
  send(place: Place): void {
    this.#host.tellPlace(place, { t: 'encounter', encounter: this.view(place) })
  }

  /**
   * Fighters join an encounter, each rolling Initiative, or creatures of one stat block, surprised alike, taking the first
   * one's where the game system says so; and the order is sorted again, the one whose turn it is keeping it.
   */
  #join(encounter: Encounter, joining: readonly { present: Present; surprised: boolean }[]): void {
    if (!joining.length) return
    const { actions } = this.#host.system
    const current = this.current(encounter)
    const settings = this.#host.settings(encounter.place)
    const groups = new Map<string, number>()
    for (const { present, surprised } of [...joining].sort((a, b) => a.present.fighter.id.localeCompare(b.present.fighter.id))) {
      const { fighter } = present
      const group = actions.groupInitiative ? this.#host.groupOf(fighter.id) : null
      const key = group === null ? null : `${group}/${surprised}`
      const shared = key === null ? undefined : groups.get(key)
      const rolled = shared === undefined
        ? actions.rollInitiative(fighter.state, this.#host.rng, surprised, settings, present.hidden)
        : { total: shared, logged: { text: `takes the Initiative of the others like it: ${shared}.` } }
      if (key !== null) groups.set(key, rolled.total)
      this.#host.log(fighter, rolled.logged)
      // What it chose while exploring is not carried into the fight: its first turn starts it afresh.
      fighter.selected = {}
      encounter.members.push({ id: fighter.id, initiative: rolled.total, bonus: actions.initiative(fighter.state), surprised })
    }
    encounter.members.sort(byInitiative)
    if (current) encounter.turn = encounter.members.findIndex(member => member.id === current)
  }
}
