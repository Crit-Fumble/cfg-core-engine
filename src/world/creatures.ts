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
import type { Space } from '../types/footprint.ts'
import type { Rng } from '../types/dice.ts'
import { covers, fitsOn, squaresApart, standsOn, takenOn } from '../utils/footprint.ts'
import { KIND_PICTURE } from '../config/sprites.ts'
import type { Look } from '../types/creation.ts'
import type { CreatureDef } from '../types/creature.ts'
import type { Disposition } from '../types/disposition.ts'
import type { Facing, Vec } from '../types/grid.ts'
import type { ActorView, FollowerView, ServerMessage } from '../types/protocol/server.ts'
import type { Intent } from '../types/protocol/protocol.ts'
import type { MovementAction } from '../types/movement.ts'
import { facingOfCellStep } from '../utils/cells.ts'
import { floorAt, wayInto } from '../utils/height.ts'
import { directs } from '../utils/roles.ts'
import type { Logged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Heading } from './behavior.ts'
import { Driving } from './driving.ts'
import { Minds } from './minds.ts'
import type { Leaps, Mover } from './leaps.ts'
import type { Deed, Events, Holder } from './events/events.ts'
import type { Fighter } from './verbs.ts'
import { heightView, nearestOpen, standing, type Body, type Place, type Player } from './places.ts'
import type { KeptCreature } from '../types/kept.ts'
import { whereOf } from './kept.ts'
import { dispositionOf, holderOf, makeOf, view, type Creature } from './live-creature.ts'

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
  /** Judges a step a creature on turns takes: null for one moving in real time; else how long it takes, or why it may not (turns.ts). */
  turnStep(fighter: Fighter, way: MovementAction, to: Vec, onTheSpot: boolean): { ms: number } | { refused: string } | null
  events(): Events
  leaps(): Leaps
}

/** How often a commanded creature may say or do something it is sent: as often as a player may speak. */
const SAY_LIMIT = { count: 5, withinMs: 10_000 }

export { EARLY_STEP_MS } from './driving.ts'

export class Creatures {
  readonly #host: CreatureHost
  readonly #all = new Map<string, Creature>()
  /** What its table kept of each creature, until it is spawned; and those gone, dead or sent away, which do not come back. */
  readonly #kept: Map<string, KeptCreature>
  readonly #gone = new Set<string>()
  /** The creatures players drive: their steps, leaps and pace (driving.ts). */
  readonly driving: Driving
  readonly #minds: Minds

  constructor(host: CreatureHost, kept: Readonly<Record<string, KeptCreature>> = {}) {
    this.#host = host
    this.driving = new Driving({ ...host, creature: id => this.#all.get(id), spaceOf: creature => this.#spaceOf(creature) })
    this.#minds = new Minds({
      ...host, all: () => this.#all.values(), creature: id => this.#all.get(id), holderOf: creature => this.#holderOf(creature),
      spaceOf: creature => this.#spaceOf(creature), takes: creature => this.#takes(creature), log: (creature, line) => this.#log(creature, line),
      turn: (id, disposition) => this.turn(id, disposition), driving: this.driving,
    })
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
      if (this.#all.has(id) || (kept && 'gone' in kept)) {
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
      const stood = there && left && !moved ? standing(this.#roomAt(there, left.at, null, size), turned ? def.facing : left.facing) : null
      const body = stood && left
        ? { ...stood, elevation: left.elevation ?? 0, action: left.action ?? 'walk' }
        : standing(this.#roomAt(place, { x: def.x, y: def.y }, null, size), def.facing)
      const fighter: Fighter = { id, state, selected: { ...kept?.selected }, target: null, verbsSent: '' }
      const leader = kept?.leader ?? null
      this.#gone.delete(id)
      this.#all.set(id, {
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
    for (const creature of [...this.#all.values()]) {
      if (creature.home !== place) continue
      const def = defs.get(creature.id)
      if (!def) {
        if (!creature.leader) this.#takeAway(creature)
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
      const [{ size }, { squeezes }] = [this.#spaceOf(creature), this.#host.system.grid]
      if (moved) Object.assign(creature, { body: standing(this.#roomAt(place, { x: def.x, y: def.y }, creature, size), def.facing), goal: null })
      else if (turned) creature.body.facing = def.facing
      // One the map now leaves no room for, not even squeezed, is nudged to where its space fits.
      if (!standsOn(place.map, this.#spaceOf(creature), squeezes)) creature.body.at = this.#roomAt(place, creature.body.at, creature, size)
    }
    this.spawn(place)
  }

  /** Every creature's state, where it stands and its disposition, and those gone, for its table to keep (kept.ts); those on a level not made yet, as kept. */
  keep(): Record<string, KeptCreature> {
    const kept: Record<string, KeptCreature> = Object.fromEntries(this.#kept)
    for (const id of this.#gone) kept[id] = { gone: true }
    for (const creature of this.#all.values()) {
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
    for (const creature of [...this.#all.values()]) if (creature.place === place && !creature.leader) this.#takeAway(creature)
  }

  /** Forgets what play made of creatures, by their ids, so their scene places them again as it next spawns them (resets.ts). */
  forget(ids: readonly string[]): void {
    for (const id of ids) {
      const creature = this.#all.get(id)
      if (creature) this.#takeAway(creature)
      for (const each of [this.#kept, this.#gone]) each.delete(id)
    }
  }

  /** A creature leaves the world, its map told; whoever played it lets it go. */
  #takeAway(creature: Creature): void {
    const controller = creature.controller ? this.#host.player(creature.controller) : undefined
    if (controller) this.release(controller)
    this.#all.delete(creature.id)
    this.#host.tellPlace(creature.place, { t: 'actor.remove', id: creature.id })
  }

  /** A creature's state, as its map makes it: from its stat block, at its map's Speeds. */
  #stateOf(def: CreatureDef, place: Place): unknown {
    return this.#host.system.creatures.state(def.statBlock ?? null, {
      speeds: { ...def.speeds, walk: def.speed }, rng: this.#host.rng, settings: this.#host.settings(place),
    })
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

  /** The creature a player drives now, as it fights, or null for none. */
  /** The name of the creature a player drives, if they drive one. */
  drivenNameOf(player: Player): string | null {
    return player.controlling ? this.fighting(player.controlling)?.name ?? null : null
  }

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
    if (driver) this.release(driver)
    this.#all.delete(id)
    this.#gone.add(id)
    this.#host.tellPlace(creature.place, { t: 'actor.remove', id })
    const leader = creature.leader ? this.#host.player(creature.leader) : undefined
    if (leader) this.#sendFollowers(leader)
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

  /** Lets one who directs the scene, or the player it follows, take over a creature on their map, or with null let go of the one they have. */
  control(player: Player, id: string | null): void {
    this.release(player)
    const creature = id === null ? undefined : this.#all.get(id)
    if (!creature || !(directs(player.role) || creature.leader === player.id) || creature.place !== player.place) return
    if (creature.controller) return this.#host.send(player.id, { t: 'notice', text: `Someone else is playing ${creature.def.name}.` })
    creature.controller = player.id
    creature.goal = null
    player.controlling = creature.id
    this.#host.send(player.id, { t: 'controlling', id: creature.id })
    player.paceSent = ''
    this.driving.sendPace(player, creature)
  }

  /** Lets go of the creature a player plays, if any: its behavior takes up from where it stands. */
  release(player: Player): void {
    const creature = player.controlling ? this.#all.get(player.controlling) : undefined
    player.controlling = null
    if (!creature) return
    creature.controller = null
    creature.goal = creature.leader ? { kind: 'follow', target: creature.leader } : null
    this.#host.send(player.id, { t: 'controlling', id: null })
  }

  /** The creatures following a player's character, wherever they are, as their hand shows them. */
  followersOf(player: Player): FollowerView[] {
    return [...this.#all.values()].flatMap(each => (each.leader === player.id ? [{ id: each.id, name: each.def.name, kind: each.def.kind }] : []))
  }

  /**
   * Makes a creature on a player's map follow a player's character there, or with null lets it go.
   * One who directs the scene gives a follower to anyone and lets any go; a player hires a hireable
   * creature that follows nobody from beside it, and lets their own followers go.
   */
  follow(by: Player, id: string, leader: Player | null): void {
    const creature = this.#all.get(id)
    if (!creature || creature.place !== by.place) return
    const director = directs(by.role)
    if (!leader) {
      if (creature.leader && (director || creature.leader === by.id)) this.#letGo(creature)
      return
    }
    if (!leader.body || leader.place !== creature.place || creature.leader === leader.id) return
    if (!director) {
      const { name, hireable } = creature.def
      if (leader !== by || !hireable || creature.leader) return this.#host.send(by.id, { t: 'notice', text: `${name} is not for hire.` })
      const beside = squaresApart(this.#takes(creature), { at: leader.body.at, size: 1 }) <= 1
      if (!beside) return this.#host.send(by.id, { t: 'notice', text: `Stand beside ${name} to hire them.` })
    }
    const before = creature.leader ? this.#host.player(creature.leader) : undefined
    creature.leader = leader.id
    creature.goal = creature.controller ? null : { kind: 'follow', target: leader.id }
    this.#log(creature, { text: `follows ${leader.character?.name ?? 'someone'}.` })
    this.#shown(creature)
    if (before) this.#sendFollowers(before)
    this.#sendFollowers(leader)
  }

  /** A player's character went to another place: its followers on the place it left, but one being driven, come with it to its square. */
  bring(player: Player, from: Place): void {
    if (!player.body || player.place === from) return
    for (const creature of this.#all.values()) {
      const ridden = creature.rider === player.id
      if ((creature.leader !== player.id && !ridden) || creature.place !== from || creature.controller) continue
      creature.place = player.place
      this.#host.tellPlace(from, { t: 'actor.remove', id: creature.id })
      // It comes in beside its leader, where its space has room; ridden, under its rider (mounts.ts).
      creature.body.at = ridden ? { ...player.body.at } : this.#roomAt(player.place, player.body.at, creature, this.#spaceOf(creature).size)
      creature.stepEndsAt = this.#host.now()
      this.#host.tellPlace(player.place, { t: 'actor.add', actor: this.#view(creature) }, player)
    }
  }

  /** A player left the game: the creatures they commanded are their own again. Those following their character stay with it, on the map. */
  leave(player: Player): void {
    for (const creature of this.#all.values()) if (creature.commander === player.id) creature.commander = null
  }

  /** A character left the world for good: the creatures following it go back where they belong. */
  letGoOf(leader: string): void {
    this.letGoLost(id => id !== leader)
  }

  /** The creatures following a character that is not on a map, by whether one is, go back where they belong. */
  letGoLost(here: (leader: string) => boolean): void {
    for (const creature of [...this.#all.values()]) if (creature.leader && !here(creature.leader)) this.#letGo(creature)
  }

  /** One who directs the scene takes command of a creature on their map that follows nobody, or gives it up. */
  command(player: Player, id: string, on: boolean): void {
    const creature = this.#all.get(id)
    if (!creature || !directs(player.role) || creature.place !== player.place || creature.leader) return
    if (on && creature.commander && creature.commander !== player.id) {
      return this.#host.send(player.id, { t: 'notice', text: `Someone else commands ${creature.def.name}.` })
    }
    if (!on && creature.commander !== player.id) return
    creature.commander = on ? player.id : null
    const ids = [...this.#all.values()].flatMap(each => (each.commander === player.id ? [each.id] : []))
    this.#host.send(player.id, { t: 'commanding', ids })
  }

  /** One who directs the scene sends a creature on their map, one nobody plays, walking to a square, as a drag walks the one driven. */
  goTo(player: Player, id: string, to: Vec): void {
    const creature = this.#all.get(id)
    if (creature && creature.place === player.place && !creature.controller && directs(player.role)) creature.goal = { kind: 'go-to', at: to }
  }

  /** What a commanded creature does next, as its commander says: the same deeds its rules can do. */
  intent(player: Player, id: string, intent: Intent): void {
    const creature = this.#all.get(id)
    if (!creature || creature.commander !== player.id || creature.controller) return
    if (intent.do === 'say' || intent.do === 'emote') {
      const now = this.#host.now()
      creature.spokeAt = creature.spokeAt.filter(at => now - at < SAY_LIMIT.withinMs)
      if (creature.spokeAt.length >= SAY_LIMIT.count) return this.#host.send(player.id, { t: 'notice', text: `${creature.def.name} is talking too fast.` })
      creature.spokeAt.push(now)
      return this.#log(creature, { text: intent.do === 'say' ? `says, "${intent.text}"` : intent.text })
    }
    if (!('target' in intent)) return void (creature.goal = intent.do === 'go-home' ? { kind: 'go-home' } : null)
    const target = this.#host.player(intent.target)
    if (target?.body && target.place === creature.place) creature.goal = { kind: intent.do, target: target.id }
  }

  /** Lets a follower go: it goes home, at once from another place, or walking on its own. */
  #letGo(creature: Creature): void {
    const leader = creature.leader ? this.#host.player(creature.leader) : undefined
    const driver = creature.controller ? this.#host.player(creature.controller) : undefined
    if (driver && !directs(driver.role)) this.release(driver)
    creature.leader = null
    this.#log(creature, { text: 'goes its own way.' })
    if (creature.place === creature.home) {
      creature.goal = creature.controller ? null : { kind: 'go-home' }
      this.#shown(creature)
    } else {
      this.#host.tellPlace(creature.place, { t: 'actor.remove', id: creature.id })
      creature.place = creature.home
      const home = this.#roomAt(creature.home, { x: creature.def.x, y: creature.def.y }, creature, this.#spaceOf(creature).size)
      creature.body = standing(home, creature.def.facing)
      creature.goal = null
      this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#view(creature) })
    }
    if (leader) this.#sendFollowers(leader)
  }

  /** Shows a creature again to everyone on its map, after who it follows changed. */
  #shown(creature: Creature): void {
    this.#host.tellPlace(creature.place, { t: 'actor.add', actor: this.#view(creature) })
  }

  #sendFollowers(player: Player): void {
    this.#host.send(player.id, { t: 'followers', followers: this.followersOf(player) })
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
    this.#log(creature, { text: `says, "${text}"` })
    return true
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
