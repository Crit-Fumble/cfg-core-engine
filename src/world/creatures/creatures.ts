/**
 * A map's creatures (NPCs, animals, monsters), brought to life from the map's content and run for the world. Each
 * follows its events (events.ts): a player's character coming near, a player's words, the end of a round, a page coming
 * into force and its death set them off, and what it does goes in the game log. One who directs the scene may take a
 * creature over: its steps and words are then theirs, and its events wait until they let go.
 *
 * A creature may follow a player's character: one who directs the scene gives it to them, or a player hires one a Game
 * Master or a Storyteller made hireable. A follower walks after its leader, goes with them by any way to another place,
 * and its player may take it over to drive it; its own rules still speak but no longer move it. It stays with the
 * character while its player is away; let go, or once the character leaves the world, it goes back to where its map
 * puts it.
 *
 * One who directs the scene may command a creature instead, as a bot persona does headless: its rules keep running, a
 * rule's step that asks sends them a cue, and the intents they send steer it, the same deeds its rules can do. So a bot
 * wakes only when a rule asks, and anything it says is held to the limit a player's words are.
 *
 * A creature in an encounter goes by its turns instead (turns.ts): it walks in real time no more, and one driven steps
 * only as its turn's movement lets it. Its events still run (owner, 2026-11-27): those set off each round as each of
 * its turns starts, and those for one coming near, words heard and its death as ever; where they send it (approach,
 * flee, go home), it goes on its turns, in place of the tactic it fights by otherwise.
 *
 * The world owns the players and the places; it hands the creatures what they need of it, and nothing here knows a rule
 * of any game system.
 */
import type { Space } from '../../types/footprint.ts'
import type { Rng } from '../../types/dice.ts'
import { covers, fitsOn, takenOn } from '../../utils/footprint.ts'
import { KIND_PICTURE } from '../../config/sprites.ts'
import type { Look } from '../../types/creation.ts'
import type { Disposition } from '../../types/disposition.ts'
import type { Facing, Vec } from '../../types/grid.ts'
import type { ActorView, ServerMessage } from '../../types/protocol/server.ts'
import type { MovementAction } from '../../types/movement.ts'
import { facingOfCellStep } from '../../utils/cells.ts'
import { floorAt, wayInto } from '../../utils/height.ts'
import { directs } from '../../utils/roles.ts'
import type { Logged } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import type { Heading } from '../behavior.ts'
import { Driving } from '../driving.ts'
import { Minds } from '../minds.ts'
import type { Leaps, Mover } from '../leaps.ts'
import type { Deed, Events, Holder } from '../events/events.ts'
import type { Fighter } from '../verbs.ts'
import { heightView, nearestOpen, type Body, type Place, type Player } from '../places.ts'
import type { KeptCreature } from '../../types/kept.ts'
import { dispositionOf, holderOf, view, type Creature } from '../live-creature.ts'
import { Followers } from './followers.ts'
import { Spawns } from './spawns.ts'

/** What the creatures need of the world they live in. */
export type CreatureHost = {
  system: GameSystem
  rng: Rng
  now(): number
  /** Every one of the world's settings for a map, the engine's and the game system's, set or by default. */
  settings(place: Place): Readonly<Record<string, string>>
  send(playerId: string, message: ServerMessage): void
  /** Sends a message to everyone on a map, leaving one player out if named. */
  tellPlace(place: Place, message: ServerMessage, except?: Player | null): void
  /** Everyone at the table, on whatever map: connected, and characters whose players are away. */
  players(): Iterable<Player>
  player(id: string): Player | undefined
  /** How many of a cell's places the characters and creatures standing in it take, leaving one out. */
  occupants(place: Place, at: Vec, except: unknown): number
  /** How many of a square's places one takes while exploring, by its state and the settings of its map's world. */
  places(state: unknown, place: Place): number
  /** The place a level of a scene is, if the world has it. */
  placeAt(world: string, scene: string, level: number): Place | undefined
  /** A creature took a step, from one square to another, for anyone who reacts to it. */
  stepped(id: string, place: Place, from: Vec): void
  /** Whether a creature goes by its turns in an encounter now. */
  onTurns(fighter: Fighter): boolean
  /** A creature spoke aloud, which may give it away where it hides (Fights.spoke). */
  spoke(fighter: Fighter): void
  /** Judges a step a creature on turns takes: null for one moving in real time; else how long it takes, or why it may not (turns.ts). */
  turnStep(fighter: Fighter, way: MovementAction, to: Vec, onTheSpot: boolean): { ms: number } | { refused: string } | null
  events(): Events
  leaps(): Leaps
}

export class Creatures {
  readonly #host: CreatureHost
  readonly #all = new Map<string, Creature>()
  /** The creatures players drive: their steps, leaps and pace (driving.ts). */
  readonly driving: Driving
  readonly #minds: Minds
  /** Who a creature follows, who plays it and who commands it. */
  readonly followers: Followers
  readonly #spawns: Spawns

  constructor(host: CreatureHost, kept: Readonly<Record<string, KeptCreature>> = {}) {
    this.#host = host
    this.driving = new Driving({ ...host, creature: id => this.#all.get(id), spaceOf: creature => this.#spaceOf(creature) })
    this.#minds = new Minds({
      ...host, all: () => this.#all.values(), creature: id => this.#all.get(id), holderOf: creature => this.#holderOf(creature),
      spaceOf: creature => this.#spaceOf(creature), takes: creature => this.#takes(creature), log: (creature, line) => this.#log(creature, line),
      says: (creature, text) => this.#says(creature, text), turn: (id, disposition) => this.turn(id, disposition), driving: this.driving,
    })
    this.followers = new Followers({
      ...host, all: () => this.#all.values(), creature: id => this.#all.get(id), takes: creature => this.#takes(creature),
      spaceOf: creature => this.#spaceOf(creature), roomAt: (place, at, except, size) => this.#roomAt(place, at, except, size),
      view: creature => this.#view(creature), log: (creature, line) => this.#log(creature, line),
      says: (creature, text) => this.#says(creature, text), driving: this.driving,
    })
    this.#spawns = new Spawns({
      ...host, all: () => this.#all.values(), creature: id => this.#all.get(id), has: id => this.#all.has(id),
      add: creature => void this.#all.set(creature.id, creature), takeAway: creature => this.#takeAway(creature),
      spaceOf: creature => this.#spaceOf(creature), roomAt: (place, at, except, size) => this.#roomAt(place, at, except, size),
    }, kept)
  }

  spawn(place: Place): void {
    this.#spawns.spawn(place)
  }

  refresh(place: Place): void {
    this.#spawns.refresh(place)
  }

  keep(): Record<string, KeptCreature> {
    return this.#spawns.keep()
  }

  clear(place: Place): void {
    this.#spawns.clear(place)
  }

  forget(ids: readonly string[]): void {
    this.#spawns.forget(ids)
  }

  /** A creature leaves the world, its map told; whoever played it lets it go. */
  #takeAway(creature: Creature): void {
    const controller = creature.controller ? this.#host.player(creature.controller) : undefined
    if (controller) this.followers.release(controller)
    this.#all.delete(creature.id)
    this.#host.tellPlace(creature.place, { t: 'actor.remove', id: creature.id })
  }

  /** Where a creature's space comes to stand: the square asked, while its space fits there, else the nearest where it does with room. */
  #roomAt(place: Place, at: Vec, except: unknown = null, size = 1): Vec {
    if (fitsOn(place.map, { at, size })) return { ...at }
    return nearestOpen(place, at, this.#host.system.grid, cell => this.#host.occupants(place, cell, except), 1, size)
  }

  /** The creatures on a place, as everyone there sees them. */
  views(place: Place): ActorView[] {
    return [...this.#all.values()].flatMap(creature => (creature.place === place ? [this.#view(creature)] : []))
  }

  /** How many of a cell's places the creatures whose space covers it take, leaving one out. */
  count(place: Place, at: Vec, except: unknown): number {
    let count = 0
    for (const other of this.#all.values()) {
      if (other === except || other.fighter === except || other.place !== place || !covers(this.#takes(other), at)) continue
      count += this.#host.places(other.fighter.state, place)
    }
    return count
  }

  /** A creature as its events know it, at the middle of the squares it takes up. */
  #holderOf = (creature: Creature): Holder => holderOf(creature, this.#takes(creature))

  /** A creature's space: where it stands, the north-west square, and how many squares across, by its game system. Where it moves goes by this. */
  #spaceOf(creature: Creature): Space {
    return { at: creature.body.at, size: this.#host.system.movement.space(creature.fighter.state) }
  }

  /** The squares a creature takes up: its space, or squeezed into an opening, only those it is squeezed into. Who stands where and reach go by this. */
  #takes = (creature: Creature): Space => takenOn(creature.place.map, this.#spaceOf(creature), this.#host.system.grid.squeezes)

  /** A creature on a place, by its id, as a verb may be taken on it: its name and where it stands; null for none there. */
  onPlace(id: string, place: Place): { name: string; at: Vec; state: unknown } | null {
    const creature = this.#all.get(id)
    return creature && creature.place === place ? { name: creature.def.name, at: { ...creature.body.at }, state: creature.fighter.state } : null
  }

  /** Every creature as it fights, on whatever map. */
  fighters(): Fighter[] {
    return [...this.#all.values()].map(creature => creature.fighter)
  }

  /**
   * A creature as the world needs it to fight: where it is, its name, who drives, commands and leads
   * it, and how it stands toward the players' characters; null for none such.
   */
  fighting(id: string): {
    place: Place; body: Body; name: string; statBlock: string | null; driver: string | null; commander: string | null; leader: string | null
    disposition: Disposition
  } | null {
    const creature = this.#all.get(id)
    if (!creature) return null
    const { place, body, def, controller, commander, leader } = creature
    return { place, body, name: def.name, statBlock: def.statBlock ?? null, driver: controller, commander, leader, disposition: dispositionOf(creature) }
  }

  /**
   * One who directs the scene hides a creature on their map, or shows it, as Foundry's Toggle Visibility State: players are no
   * longer told of a hidden one, and Game Masters see it faint.
   */
  setHidden(player: Player, id: string, hidden: boolean): void {
    const creature = this.#all.get(id)
    if (!creature || creature.place !== player.place || !directs(player.role) || creature.hidden === hidden) return
    creature.hidden = hidden
    this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#view(creature) })
  }

  /** A creature turns hostile toward the players' characters, or as it says, and everyone on its map sees its ring change. */
  turn(id: string, disposition: Disposition): void {
    const creature = this.#all.get(id)
    if (!creature || dispositionOf(creature) === disposition) return
    creature.disposition = disposition
    this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#view(creature) })
  }

  /** The name of the creature a player drives, if they drive one. */
  drivenNameOf(player: Player): string | null {
    return player.controlling ? this.fighting(player.controlling)?.name ?? null : null
  }

  /** The creature a player drives now, as it fights, or null for none. */
  drivenBy(player: Player): Fighter | null {
    return (player.controlling ? this.#all.get(player.controlling)?.fighter : null) ?? null
  }

  /** Puts a line about a creature in the game log, for everyone on its map. */
  log(id: string, line: Logged): void {
    const creature = this.#all.get(id)
    if (creature) this.#log(creature, line)
  }

  /**
   * A creature that died is gone from its map, for everyone there: whoever drove it lets it go, and a
   * player it followed loses it. Its table keeps it gone, until its scene is saved again and brings it back.
   */
  remove(id: string): void {
    const creature = this.#all.get(id)
    if (!creature) return
    // Its last words, if its events have any, before it is gone.
    this.#host.events().fire(this.#holderOf(creature), 'dies', this.#minds.nearestPlayer(creature))
    this.#host.events().forget(id)
    const driver = creature.controller ? this.#host.player(creature.controller) : undefined
    if (driver) this.followers.release(driver)
    this.#all.delete(id)
    this.#spawns.gone(id)
    this.#host.tellPlace(creature.place, { t: 'actor.remove', id })
    const leader = creature.leader ? this.#host.player(creature.leader) : undefined
    if (leader) this.followers.send(leader)
  }

  /** How high a creature is above its level's floor, by its id. */
  heightOf(id: string): number {
    return this.#all.get(id)?.body.elevation ?? 0
  }

  /** Where a creature stands and faces, by its id. */
  at(id: string): (Vec & { facing: Facing }) | null {
    const creature = this.#all.get(id)
    return creature ? { ...creature.body.at, facing: creature.body.facing } : null
  }

  turnStarts(id: string): void {
    this.#minds.turnStarts(id)
  }

  headingOf(id: string): Heading | null {
    return this.#minds.headingOf(id)
  }

  endRound(): void {
    this.#minds.endRound()
  }

  tick(now: number): void {
    this.#minds.tick(now)
  }

  /** A creature as its events know it, by its id; null for one gone. */
  holder(id: string): Holder | null {
    const creature = this.#all.get(id)
    return creature ? this.#holderOf(creature) : null
  }

  /** A creature as everyone on its map sees it. */
  #view(creature: Creature): ActorView {
    const { def } = creature
    // Its own token, else its stat block's 2D actor, else its kind's (owner, 2026-11-30).
    const picture = this.#host.system.creatures.blocks.find(block => block.id === def.statBlock)?.picture ?? KIND_PICTURE[def.kind]
    const look: Look = {
      portrait: '', token: def.token ?? picture, figure: def.figure ?? 'pawn', body: '', skin: '', ...(def.style ? { style: def.style } : {}),
    }
    const { movement } = this.#host.system
    const drawn = movement.drawnScale(creature.fighter.state)
    const seen = view(creature, this.#host.places(creature.fighter.state, creature.place), movement.space(creature.fighter.state))
    // On a map travelers cross, a mount goes inside its rider's group token, as its rider does (owner, 2026-11-30).
    const rider = creature.rider ? this.#host.player(creature.rider) : undefined
    const group = rider?.riding && rider.place === creature.place ? { group: { ...rider.riding } } : {}
    return { ...seen, look, ...(drawn === 1 ? {} : { drawn }), ...group }
  }

  /** Tells everyone on a creature's map how it is seen again, as when its rider boards a group's token or steps off it. */
  reshow(id: string): void {
    const creature = this.#all.get(id)
    if (creature) this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#view(creature) })
  }

  /** A creature by its id, as the world's other services need it whole (mounts.ts). */
  get(id: string): Creature | undefined {
    return this.#all.get(id)
  }

  /** The creatures on a place. */
  on(place: Place): Creature[] {
    return [...this.#all.values()].filter(creature => creature.place === place)
  }

  /** A creature as one that leaps (leaps.ts), by its id; null for none. */
  moverOf(id: string): Mover | null {
    const creature = this.#all.get(id)
    return creature ? this.driving.moverOf(creature) : null
  }

  /** A creature playing its own turn in an encounter steps a square, its step taking so long, and everyone on its map sees it. */
  stepAs(id: string, to: Vec, ms: number): void {
    const creature = this.#all.get(id)
    if (!creature) return
    const { body, place } = creature
    const from = body.at
    body.facing = facingOfCellStep(creature.place.map.grid, body.at, to) ?? body.facing
    body.at = { ...to }
    creature.stepEndsAt = Math.max(this.#host.now(), creature.stepEndsAt) + ms
    this.#host.tellPlace(place, { t: 'actor.move', id, ...body.at, facing: body.facing, ms: Math.round(ms), ...heightView(body) })
    this.#host.stepped(id, place, from)
  }

  /**
   * Puts a creature on a place on a square at once, as one who directs the scene says or a shove does, and tells everyone
   * there. What it was doing it stops. In a chasm it stands on its floor; shoved into one (`falls`), it falls there, and the
   * game system says what the fall costs (owner, 2026-11-30). Returns false when no such creature is there.
   */
  put(id: string, place: Place, to: Vec, falls = false): boolean {
    const creature = this.#all.get(id)
    if (!creature || creature.place !== place) return false
    const { body } = creature
    const feet = body.elevation - floorAt(place.map, to)
    // A shove pushes nobody up out of a chasm.
    if (falls && feet < 0) return false
    body.at = { ...to }
    body.elevation = floorAt(place.map, to)
    body.action = wayInto(place.map, to, body.elevation, this.driving.pacesOf(creature)) ?? 'walk'
    creature.stepEndsAt = this.#host.now()
    creature.goal = null
    const where = { ...to, facing: body.facing, ...heightView(body) }
    this.#host.tellPlace(place, { t: 'actor.move', id, ...where, ms: 0 })
    if (creature.controller) this.#host.send(creature.controller, { t: 'position', ...where })
    if (falls && feet > 0) for (const line of this.#host.system.movement.fell(creature.fighter.state, feet, this.#host.rng)) this.#log(creature, line)
    return true
  }

  /** Words said while playing a creature are the creature's. Returns false when the player plays none. */
  sayAs(player: Player, text: string): boolean {
    const creature = player.controlling ? this.#all.get(player.controlling) : undefined
    if (!creature) return false
    this.#says(creature, text)
    return true
  }

  /** A creature says something aloud, which may give it away where it hides. */
  #says(creature: Creature, text: string): void {
    this.#log(creature, { text: `says, "${text}"` })
    this.#host.spoke(creature.fighter)
  }

  hear(player: Player, text: string): void {
    this.#minds.hear(player, text)
  }

  /** Puts a line in the game log about a creature, for everyone on its map. */
  #log(creature: Creature, line: Logged): void {
    this.#host.tellPlace(creature.place, { t: 'log', id: creature.id, name: creature.def.name, ...line })
  }

  deed(holder: Holder, deed: Deed, by: Player | null): void {
    this.#minds.deed(holder, deed, by)
  }
}
