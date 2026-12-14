/**
 * Items on the map (owner, 2026-11-29). A thing holds Items where it is a container (a prop its window says holds them, or of
 * a kind that does: a chest, a barrel, a pot), or is an Item put down on the ground, a small thing of its own; what it holds
 * is its table's, kept with its things (things.ts), and Reset Scene puts it back as built.
 *
 * A character beside one is offered Take, each Item it holds an option, as the SRD's object interaction: the free one, and
 * in turns, once that is spent, the Utilize action. A container its events have locked (its self flag `locked`) offers
 * nothing until they unlock it. An Item put down on the ground goes as its last Item is taken. A container with a hoard
 * (its `hoard` of the world's Rollable Tables) is offered Open the same way, until it is first opened: the game rolls its
 * tables (`hoards`, which the game sets) and puts what they draw in it, and it offers Take from then on, until a reset.
 *
 * An Item is dropped on the map from the world's Items by one who directs the scene, anywhere, or from what a character
 * carries by its player, beside it, leaving its Inventory: on a character's or a creature's token, given to it, a creature
 * carrying it in play; in a thing that holds Items, put in it; on an open square, put down there, with any Items already
 * down on that square.
 */
import { randomUUID } from 'node:crypto'
import { ITEM_TILE } from '../config/map.ts'
import type { Verb } from '../types/actions.ts'
import type { HeldItem, Thing } from '../types/map/map.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { ItemDropTarget } from '../types/protocol/protocol.ts'
import type { Space } from '../types/footprint.ts'
import { squaresApart } from '../utils/footprint.ts'
import { cellOf, holdsItems, isOpen } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Present } from './encounters.ts'
import type { Place, Player } from './places.ts'
import type { Things } from './things.ts'
import type { Fighter } from './verbs.ts'

const TAKE = 'take:'
const TAKE_UTILIZE = 'take-utilize:'
const OPEN = 'open:'
const OPEN_UTILIZE = 'open-utilize:'
/** The most different Items one thing holds. */
const MOST_HELD = 50

type LootHost = {
  system: GameSystem
  things: Things
  /** Every character and creature on a map, where it stands. */
  present(place: Place): Present[]
  /** Whether a thing's events have locked it (its self flag `locked`). */
  locked(place: Place, thing: string): boolean
  /** Gives a fighter something to carry, or takes some away below 0, saying `said` in the game log (null: the system's words). Returns why not. */
  carry(fighter: Fighter, item: string, count: number, said: readonly Logged[] | null): string | null
  send(playerId: string, message: ServerMessage): void
  /** Tells the game log what a fighter did. */
  log(fighter: Fighter, line: Logged): void
  /** What those on a map may take changed: each is told what it may do now. */
  offer(place: Place): void
}

/** Rolls a hoard's tables of a place's world, by their ids, for the one opening the container named: the Items they draw. */
export type HoardRoller = (place: Place, tables: readonly string[], opener: Fighter, container: string) => HeldItem[]

/** An Item as Take lists it: "Dagger", or "4 × Dagger" for more than one; and as the game log tells of it, "the Dagger". */
const itemLabel = (item: HeldItem): string => (item.count === 1 ? item.name : `${item.count} × ${item.name}`)
const itemWords = (item: HeldItem): string => (item.count === 1 ? `the ${item.name}` : itemLabel(item))

const sameName = (a: HeldItem, b: HeldItem): boolean => a.name.toLowerCase() === b.name.toLowerCase()

/** What a thing holds with an Item added, those of a name put together. */
function withItem(held: readonly HeldItem[], item: HeldItem): HeldItem[] {
  const same = held.find(each => sameName(each, item))
  return same ? held.map(each => (each === same ? { ...each, count: each.count + item.count } : each)) : [...held, item]
}

export class Loot {
  readonly #host: LootHost
  /** What rolls a container's hoard as it is first opened; with none, a hoard is never rolled and its container holds what it was built with. */
  hoards: HoardRoller | null = null

  constructor(host: LootHost) {
    this.#host = host
  }

  /** Whether a thing's hoard waits to be rolled as it is first opened. */
  #unopened(place: Place, thing: Thing & { id: string }): boolean {
    return Boolean(this.hoards && thing.hoard?.length && !this.#host.things.opened(place, thing.id))
  }

  /** Whether a thing holds Items: a container, or Items put down on the ground. */
  holds(place: Place, thing: Thing): boolean {
    return thing.tile === ITEM_TILE || holdsItems(thing, place.map.tiles)
  }

  /**
   * For each thing beside a space that holds Items and is not locked: Open, while its hoard waits to be rolled; else Take, each
   * Item it holds an option.
   */
  verbs(place: Place, space: Space): Verb[] {
    const { actions } = this.#host.system
    const [free, utilize] = [actions.interactionCost('interact'), actions.interactionCost('utilize')]
    return place.map.things.flatMap(each => {
      if (!each.id || !this.holds(place, each) || squaresApart(space, { at: cellOf(each), size: 1 }) > 1) return []
      const thing = each as Thing & { id: string }
      if (this.#host.locked(place, thing.id)) return []
      const name = this.#host.things.nameOf(place, thing)
      const verb = (id: string, label: string, short: string, cost: string, options?: Verb['options']): Verb => ({
        id, label, short, icon: 'card_lift', cost, target: 'none', repeats: false, source: name, ...(options ? { options } : {}),
      })
      const both = (prefix: string, utilizing: string, does: string, options?: Verb['options']): Verb[] => [
        verb(`${prefix}${thing.id}`, `${does} (${name})`, does, free, options),
        ...(utilize === free ? [] : [verb(`${utilizing}${thing.id}`, `${does} with the Utilize action (${name})`, `${does} (Utilize)`, utilize, options)]),
      ]
      if (this.#unopened(place, thing)) return both(OPEN, OPEN_UTILIZE, 'Open')
      const held = this.#host.things.held(place, thing)
      if (!held.length) return []
      return both(TAKE, TAKE_UTILIZE, 'Take', held.map((item, index) => ({ id: String(index), label: itemLabel(item) })))
    })
  }

  /**
   * A fighter opens a thing beside it whose hoard waits, or takes an Item from one, by an Open or Take verb's id with its
   * option; false for a verb that is neither.
   */
  take(place: Place, verb: string, fighter: Fighter): boolean {
    const opening = verb.startsWith(OPEN) ? OPEN : verb.startsWith(OPEN_UTILIZE) ? OPEN_UTILIZE : null
    if (opening) {
      this.#open(place, verb.slice(opening.length), fighter)
      return true
    }
    const prefix = verb.startsWith(TAKE) ? TAKE : verb.startsWith(TAKE_UTILIZE) ? TAKE_UTILIZE : null
    if (!prefix) return false
    const [thingId = '', index = ''] = verb.slice(prefix.length).split('/')
    const thing = place.map.things.find(each => each.id === thingId) as (Thing & { id: string }) | undefined
    const held = thing ? this.#host.things.held(place, thing) : []
    const item = held[Number(index)]
    if (!thing || !item) return true
    const name = this.#host.things.nameOf(place, thing)
    const from = thing.tile === ITEM_TILE ? '' : ` from the ${name.toLowerCase()}`
    if (this.#host.carry(fighter, item.name, item.count, [{ text: `takes ${itemWords(item)}${from}.` }])) return true
    this.#keep(place, thing, held.filter(each => each !== item))
    return true
  }

  /** An Item dropped on the map by a player, from the world's Items or from what a character carries (see above). */
  drop(by: Player, item: HeldItem, to: ItemDropTarget, from: string | null): void {
    const place = by.place
    const refuse = (text: string): void => this.#host.send(by.id, { t: 'notice', text })
    const directing = directs(by.role)
    const present = this.#host.present(place)
    const source = from === null ? undefined : present.find(each => each.fighter.id === from)
    if (from === null && !directing) return refuse('A Game Master or an Assistant GM puts the world\'s Items on the map.')
    if (from !== null && (!source || !(directing || from === by.id || by.controlling === from))) return refuse('You drop only what your own character carries.')
    // A player's own goes beside the one who carries it; one who directs the scene puts anything anywhere.
    const near = (space: Space): boolean => directing || !source || squaresApart(source, space) <= 1
    const words = itemWords(item)
    const give = (said: string): boolean => {
      const why = source ? this.#host.carry(source.fighter, item.name, -item.count, [{ text: said }]) : null
      if (why) refuse(why)
      return !why
    }
    if ('token' in to) {
      const target = present.find(each => each.fighter.id === to.token)
      if (!target || target === source) return
      if (!near(target)) return refuse(`${target.name} is not beside you.`)
      if (!give(`gives ${words} to ${target.name}.`)) return
      const why = this.#host.carry(target.fighter, item.name, item.count, source ? [] : null)
      if (why) refuse(why)
      return
    }
    if ('thing' in to) {
      const thing = place.map.things.find(each => each.id === to.thing) as (Thing & { id: string }) | undefined
      if (!thing || !this.holds(place, thing)) return refuse('That holds no Items.')
      if (!near({ at: cellOf(thing), size: 1 })) return refuse(`The ${this.#host.things.nameOf(place, thing).toLowerCase()} is not beside you.`)
      const held = this.#host.things.held(place, thing)
      if (held.length >= MOST_HELD) return refuse('It holds as many Items as it may.')
      if (!give(`puts ${words} in the ${this.#host.things.nameOf(place, thing).toLowerCase()}.`)) return
      return this.#keep(place, thing, withItem(held, item))
    }
    if (!isOpen(place.map, to.at)) return refuse('Nothing can be put down there.')
    if (!near({ at: to.at, size: 1 })) return refuse('Put it down beside you.')
    const pile = place.map.things.find(each => each.tile === ITEM_TILE && each.id && cellOf(each).x === to.at.x && cellOf(each).y === to.at.y)
    if (!give(`puts ${words} down.`)) return
    if (pile) return this.#keep(place, pile as Thing & { id: string }, withItem(this.#host.things.held(place, pile as Thing & { id: string }), item))
    const thing = { id: `item-${randomUUID().slice(0, 8)}`, tile: ITEM_TILE, x: to.at.x + 0.5, y: to.at.y + 0.5, name: item.name, items: [item] }
    this.#host.things.add(place, thing)
    this.#host.offer(place)
  }

  /** Opens a thing whose hoard waits: its tables rolled, what they draw put in it with what it holds, and the game log told what is in it. */
  #open(place: Place, thingId: string, fighter: Fighter): void {
    const thing = place.map.things.find(each => each.id === thingId) as (Thing & { id: string }) | undefined
    if (!thing?.hoard || !this.hoards || !this.#unopened(place, thing)) return
    const name = this.#host.things.nameOf(place, thing).toLowerCase()
    const drawn = this.hoards(place, thing.hoard, fighter, name)
    const held = drawn.reduce((all, item) => (all.length < MOST_HELD || all.some(each => sameName(each, item)) ? withItem(all, item) : all),
      this.#host.things.held(place, thing))
    this.#host.things.open(place, thing.id, held)
    this.#host.log(fighter, { text: held.length ? `opens the ${name}: ${held.map(itemLabel).join(', ')}.` : `opens the ${name}: it is empty.` })
    this.#host.offer(place)
  }

  /** What a thing holds now; an Item put down on the ground goes with its last Item. */
  #keep(place: Place, thing: Thing & { id: string }, held: readonly HeldItem[]): void {
    if (thing.tile === ITEM_TILE && !held.length) this.#host.things.change(place, thing.id, null)
    else this.#host.things.hold(place, thing.id, held)
    this.#host.offer(place)
  }
}
