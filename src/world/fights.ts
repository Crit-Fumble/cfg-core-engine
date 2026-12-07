/**
 * Fighting, for the world: every player's character on a map and every creature is a fighter
 * (verbs.ts), and whoever drives one selects its verbs and its target: a player their own
 * character, or the creature they drive, a Game Master any creature they take over. A hostile verb
 * taken, or a hostile creature seeing a player's character near, starts an encounter on that map
 * (encounters.ts); a neutral creature the party attacks turns hostile. Those in one take turns
 * (turns.ts): a creature nobody drives plays its own (tactics.ts), and one leaving the reach of a
 * fighter of the other side draws its Opportunity Attack, as the game system plays it.
 *
 * Out of a fight, at each round's end every fighter's verbs are taken; after anything a verb does, a
 * creature the game system says is dead is gone from its map, one down lies where it fell for everyone there,
 * and the bars each fighter's token shows (5e's Hit Points and Armor Class) and what it carries are
 * sent to those who may see them when they change: a character's to its player, a creature's to its
 * leader and its driver, and every one to those who direct the scene on its map. Those may also put
 * what it carries in its hands or on it.
 *
 * What a verb does on the map, the world carries out (types/system/actions.ts `Outcome`): one hidden is
 * drawn faint for its own side and those who direct the scene, and not at all for its foes, and foes
 * do not fight it, until it is found or gives itself away; a shoved one is pushed away; what is
 * left to a Game Master waits for one; a rest lasts by its world's clock. Whatever held a fighter
 * ends once the one holding it is no longer beside it, or can no longer act.
 * What a fighter may do with things beside it is offered with its verbs (things.ts).
 */
import { SETTING } from '../config/settings.ts'
import type { Vec } from '../types/grid.ts'
import type { MovementAction } from '../types/movement.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import { coverOf } from '../utils/cover.ts'
import { awayFrom, covers, overlaps, squaresApart } from '../utils/footprint.ts'
import { directs } from '../utils/roles.ts'
import type { Logged, Outcome, Situation, Urged } from '../types/system/actions.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Creatures } from './creatures.ts'
import { allies, Encounters, foes, type Present } from './encounters.ts'
import type { KeptFight, TableKept } from '../types/kept.ts'
import { roleIn, type Place, type Player } from './places.ts'
import { seer } from './tactics.ts'
import type { Seer } from './vision.ts'
import { Hiding } from './hiding.ts'
import { Hostility } from './hostility.ts'
import { Reactions } from './reactions.ts'
import { Roster } from './roster.ts'
import { Things } from './things.ts'
import { Turns } from './turns/turns.ts'
import { Verbs, type Fighter } from './verbs.ts'

export type FightHost = {
  system: GameSystem
  rng: Rng
  now(): number
  send(playerId: string, message: ServerMessage): void
  players(): Iterable<Player>
  player(id: string): Player | undefined
  creatures: Creatures
  /** Puts a line about a player's character in the game log, for everyone on its map. */
  log(player: Player, line: Logged): void
  /** Tells a player how their character moves now. */
  sendPace(player: Player): void
  /** A player's character rests: the mount it rides rests with it (owner, 2026-11-30). */
  rested(player: Player): void
  /** Tells everyone on a map something. */
  tellPlace(place: Place, message: ServerMessage): void
  /** Puts a character or a creature on a map on an open square with room at once, and tells everyone there. Returns whether it could. */
  shift(place: Place, id: string, to: Vec): boolean
  /** After anything that may have changed a fighter, before the dead leave: riders knocked Prone, or whose mounts were, are shaken. */
  riders(): void
  /** What one of the world's settings (config/settings.ts) is set to in the world a map is of. */
  setting(place: Place, key: string): string
  /** What a player's character did that its game system leaves to a Game Master, waiting for one as an improvised action does. */
  forGm(playerId: string, text: string): void
  /** A fighter did something with a thing, by their ids on a map: the thing's events for it are set off. Returns whether any was. */
  used(place: Place, thing: string, interaction: string, by: Fighter): boolean
  /** How well one on a map sees another, or a square, by light and its own senses (vision.ts): 0 not, 1 dimly, 2 clearly. */
  sees(place: Place, viewer: Seer, target: Seer): number
  /** Every one of the world's settings for a map, the engine's and the game system's, set or by default. */
  settings(place: Place): Readonly<Record<string, string>>
  /** The character one who directs the scene plays for its away player, if they play one. */
  playedBy(player: Player): Player | undefined
  /** A fighter's turn in an encounter has started (turns.ts). */
  turnStarted(fighter: Fighter): void
  /** A world's game time now, in seconds (clocks.ts). */
  time(world: string): number
  /** Runs the game system for a fighter's verb, asking players their choices as it goes, and whether a fighter's run waits on one (prompts.ts). */
  resolve<T>(fighter: Fighter, run: (rng: Rng) => T, done: (result: T) => void): void
  asking(fighter: Fighter): boolean
  /** A creature was urged (5e's Influence) by a fighter: its events decide what comes of it, a Game Master with none. */
  influenced(fighter: Fighter, urged: Urged): void
  /** The middle of the newest template a player placed on a map, which an area verb of theirs is aimed at (templates.ts); null for none. */
  templatePoint(playerId: string, place: Place): Vec | null
}

export class Fights {
  readonly verbs: Verbs
  readonly things: Things
  readonly turns: Turns
  readonly reactions: Reactions
  readonly #host: FightHost
  readonly encounters: Encounters
  /** The bars and the gear last sent for each fighter, by its id. */
  readonly #barsSent = new Map<string, string>()
  readonly #gearSent = new Map<string, string>()
  /** The statuses last told for each fighter, to everyone on its map. */
  readonly #statusesSent = new Map<string, string>()
  /** Those hiding. */
  readonly #hidden: Hiding
  readonly #roster: Roster
  readonly #hostility: Hostility

  constructor(host: FightHost) {
    this.#host = host
    this.#roster = new Roster({ ...host, hidden: id => this.#hidden.has(id), selectedOf: fighter => this.verbs.selectedOf(fighter) })
    this.#hidden = new Hiding({
      players: () => host.players(),
      send: host.send,
      whereIs: id => {
        const fighter = this.#roster.fighters().find(each => each.id === id)
        const where = fighter && this.#roster.where(fighter)
        return fighter && where ? { place: where.place, side: this.#roster.sideOf(fighter) } : null
      },
    })
    this.things = new Things({ system: host.system, grid: host.system.grid, tellPlace: host.tellPlace })
    this.encounters = new Encounters({
      system: host.system, rng: host.rng, now: host.now,
      present: place => this.present(place),
      notices: (place, viewer, target) => this.#roster.notices(place, viewer, target),
      log: (fighter, line) => this.log(fighter, line),
      tellPlace: host.tellPlace,
      settings: host.settings,
      groupOf: id => host.creatures.fighting(id)?.statBlock ?? null,
      isCharacter: id => host.player(id) !== undefined,
    })
    this.verbs = new Verbs({
      system: host.system, rng: host.rng, send: host.send,
      driverOf: fighter => this.#roster.driverOf(fighter),
      spaceOf: fighter => {
        const where = this.#roster.where(fighter)
        return where ? this.#roster.takes(fighter, where) : null
      },
      pointOf: fighter => {
        const [where, driver] = [this.#roster.where(fighter), this.#roster.driverOf(fighter)]
        return where && driver ? this.#host.templatePoint(driver, where.place) : null
      },
      log: (fighter, line) => this.log(fighter, line),
      aimOf: (fighter, id) => this.#roster.aimOf(fighter, id),
      sendPace: fighter => this.#sendPace(fighter),
      struck: fighter => this.#hostility.struck(fighter),
      situationOf: fighter => this.#situationOf(fighter),
      standingOn: (fighter, squaresOn, origin) => {
        const where = this.#roster.where(fighter)
        if (!where) return []
        // One is in an area when any square of its space is (owner, 2026-11-28).
        return this.present(where.place).flatMap(each => (squaresOn.some(at => covers(each, at)) ? [{
          id: each.fighter.id, name: each.name, state: each.fighter.state, selected: this.verbs.selectedOf(each.fighter), hidden: each.hidden,
          side: each.side, squares: squaresApart(this.#roster.takes(fighter, where), each),
          cover: coverOf(where.place.map, origin, each, this.#roster.bodies(where.place, [each.fighter.id])),
        }] : []))
      },
      carryOut: (fighter, target, outcomes) => this.#carryOut(fighter, target, outcomes),
      thingVerbs: fighter => {
        const where = this.#roster.where(fighter)
        return where && host.system.actions.status(fighter.state) === 'up' ? this.things.verbs(where.place, this.#roster.takes(fighter, where)) : []
      },
      useThing: (fighter, verb) => this.#useThing(fighter, verb),
      resolve: (fighter, run, done) => host.resolve(fighter, run, done),
    })
    this.turns = new Turns({
      system: host.system, rng: host.rng, now: host.now, send: host.send,
      encounters: this.encounters,
      present: place => this.present(place),
      notices: (place, viewer, target) => this.#roster.notices(place, viewer, target),
      fighter: id => this.#roster.fighters().find(each => each.id === id),
      where: fighter => this.#roster.where(fighter),
      driverOf: fighter => this.#roster.driverOf(fighter),
      mayEnd: (playerId, fighter) => {
        const player = host.player(playerId)
        return Boolean(player && (this.#roster.driverOf(fighter) === playerId || (directs(player.role) && this.#roster.where(fighter)?.place === player.place)))
      },
      free: fighter => {
        const creature = host.creatures.fighting(fighter.id)
        return creature !== null && !creature.driver
      },
      lend: fighter => this.#lend(fighter),
      log: (fighter, line) => this.log(fighter, line),
      offered: fighter => this.verbs.offered(fighter),
      takeNow: (fighter, verb) => this.verbs.takeNow(fighter, verb),
      aim: (fighter, id) => this.verbs.aim(fighter, id),
      occupants: (place, at, except) => this.present(place).flatMap(other => {
        const riderAndMount = host.player(except.id)?.mount === other.fighter.id || host.player(other.fighter.id)?.mount === except.id
        if (other.fighter === except || riderAndMount || !overlaps(other, this.#roster.spaceOf(except, at))) return []
        return [{ state: other.fighter.state, ally: allies(this.#roster.sideOf(except), other.side) }]
      }),
      entryAt: (place, at, fighter) => this.#roster.entryAt(place, at, fighter),
      stepCreature: (fighter, to, ms) => host.creatures.stepAs(fighter.id, to, ms),
      turnSeconds: place => {
        const timer = host.setting(place, SETTING.turnTimer)
        return timer === 'none' ? null : Number(timer)
      },
      sendPace: fighter => this.#sendPace(fighter),
      sendVerbs: fighter => this.verbs.send(fighter),
      settle: () => this.settle(),
      finished: (_place, ids) => this.#hostility.calm(ids),
      started: host.turnStarted,
      headingOf: fighter => host.creatures.headingOf(fighter.id),
      waiting: fighter => this.reactions.waiting(fighter) || host.asking(fighter),
    })
    this.reactions = new Reactions({
      system: host.system, rng: host.rng, now: host.now, send: host.send,
      log: (fighter, line) => this.log(fighter, line),
      present: place => this.present(place),
      inEncounter: (place, id) => this.#inEncounter(place, id),
      ridden: fighter => this.turns.riding?.riderOf(fighter) != null,
      rank: id => this.encounters.rank(id) ?? Number.MAX_SAFE_INTEGER,
      askerOf: fighter => this.#roster.askerOf(fighter),
      // A creature nobody drives takes its reactions; a character whose player is away, if they said it always does.
      unasked: fighter => {
        const player = host.player(fighter.id)
        return !player || player.reactions === 'auto'
      },
      modeOf: playerId => host.player(playerId)?.reactions ?? 'ask',
      timeOf: place => Number(host.setting(place, SETTING.reactionTime)) * 1000,
      unanswered: place => (host.setting(place, SETTING.unanswered) === 'take' ? 'take' : 'pass'),
      selectedOf: fighter => this.verbs.selectedOf(fighter),
      hidden: id => this.#hidden.has(id),
      sees: (place, viewer, target) => host.sees(place, viewer, target),
      putBack: (place, id, to) => void host.shift(place, id, to),
      settled: mover => {
        this.settle()
        if (this.turns.isTurnOf(mover) && host.system.actions.status(mover.state) !== 'up') this.turns.end(mover, null)
      },
    })
    this.#hostility = new Hostility({
      creatures: host.creatures, encounters: this.encounters, turns: this.turns, verbs: this.verbs,
      fighters: () => this.#roster.fighters(),
      where: fighter => this.#roster.where(fighter),
      sideOf: fighter => this.#roster.sideOf(fighter),
      aimOf: (fighter, id) => this.#roster.aimOf(fighter, id),
      notices: (place, viewer, target) => this.#roster.notices(place, viewer, target),
      present: place => this.present(place),
      hidden: id => this.#hidden.has(id),
    })
  }

  /**
   * A creature nobody drives whose turn the world's settings give to someone on its map: a follower's to
   * its leader's player or a Game Master directing the scene, a commanded one's to its commander, who is
   * cued. They drive it for its turn. Returns how to give it back, or null when it plays its own.
   */
  #lend(fighter: Fighter): (() => void) | null {
    const creature = this.#host.creatures.fighting(fighter.id)
    if (!creature || creature.driver) return null
    const { place } = creature
    let to: Player | undefined
    if (creature.leader) {
      const how = this.#host.setting(place, SETTING.followers)
      to = how === 'leader' ? this.#host.player(creature.leader) : how === 'director' ? this.#roster.directorOn(place) : undefined
    } else if (creature.commander && this.#host.setting(place, SETTING.commanded) === 'commander') {
      to = this.#host.player(creature.commander)
    }
    if (!to || to.away || to.place !== place || to.controlling) return null
    const driver = to
    this.#host.creatures.control(driver, fighter.id)
    if (driver.controlling !== fighter.id) return null
    if (creature.commander === driver.id) this.#host.send(driver.id, { t: 'cue', actor: fighter.id, why: 'Its turn in the fight has come.', by: null })
    this.show(driver)
    return () => {
      if (driver.controlling !== fighter.id) return
      this.#host.creatures.release(driver)
      this.show(driver)
    }
  }

  /**
   * A fighter does something with a thing beside it: the game log says so, and the thing's events for it say what comes of it
   * (owner, 2026-11-27: events do the work); with none, it waits for a Game Master, as an improvised action does.
   */
  #useThing(fighter: Fighter, verb: string): void {
    const where = this.#roster.where(fighter)
    if (where && this.things.loot?.take(where.place, verb, fighter)) return
    const found = where && this.things.find(where.place, verb)
    if (!where || !found) return
    const { thing, interaction } = found
    const tries = `tries to ${interaction.name.toLowerCase()} the ${this.things.nameOf(where.place, thing).toLowerCase()}`
    this.log(fighter, { text: `${tries}.` })
    if (this.#host.used(where.place, thing.id, interaction.id, fighter)) return
    this.#host.forGm(fighter.id, `${this.#roster.nameOf(fighter)} ${tries}: what comes of it is yours to say.`)
  }

  /**
   * Puts a line in the game log about a fighter, a character or a creature, for everyone on its map; its rolls are made in the
   * roll mode of the one who drives it (messages.ts shows them as Foundry does).
   */
  log(fighter: Fighter, line: Logged): void {
    const driver = line.rolls?.length ? this.#host.player(this.#roster.driverOf(fighter) ?? '') : undefined
    const mode = driver && driver.rollMode !== 'publicroll' ? { mode: driver.rollMode, by: driver.who.userId } : {}
    const player = this.#host.player(fighter.id)
    if (player) this.#host.log(player, { ...line, ...mode })
    else this.#host.creatures.log(fighter.id, { ...line, ...mode })
  }

  #sendPace(fighter: Fighter): void {
    const player = this.#host.player(fighter.id)
    if (player) this.#host.sendPace(player)
    else this.#host.creatures.driving.sendPaceOf(fighter.id)
  }

  /**
   * What a player's verbs and target act on: the creature they drive, or the character they play for
   * its away player, else their own character on a map; null for none of these.
   */
  fighterOf(player: Player): Fighter | null {
    return this.#host.creatures.drivenBy(player) ?? this.#host.playedBy(player) ?? (player.body ? player : null)
  }

  /** Tells a player what the one they drive may do, and the bars of every fighter they may see on their map. */
  show(player: Player): void {
    const fighter = this.fighterOf(player)
    if (fighter) {
      fighter.verbsSent = ''
      this.verbs.send(fighter)
    }
    const { actions } = this.#host.system
    for (const each of this.#roster.fighters()) {
      if (!this.#roster.sees(player, each)) continue
      this.#host.send(player.id, { t: 'bars', id: each.id, bars: actions.bars(each.state) })
      this.#host.send(player.id, { t: 'gear', id: each.id, gear: actions.gear(each.state) })
    }
    // Everyone on the map sees the conditions a token shows.
    for (const each of this.present(player.place)) {
      const statuses = actions.statusesOf(each.fighter.state)
      if (statuses.length) this.#host.send(player.id, { t: 'actor.statuses', id: each.fighter.id, statuses })
    }
    this.#host.send(player.id, { t: 'encounter', encounter: this.encounters.view(player.place) })
    if (fighter) this.turns.resend(fighter)
    this.#hidden.show(player)
  }

  endEncounter(place: Place): void {
    this.#hostility.endEncounter(place)
  }

  /**
   * A rest of a kind the game system names, for a character: one who directs the scene grants it to
   * anyone's; a player starts their own, out of a fight, where the world's settings let players start
   * rests (owner, 2026-11-27).
   */
  rest(by: Player, other: Player | undefined, kind: string): void {
    const { actions } = this.#host.system
    if (!other?.body || !actions.rests.some(rest => rest.id === kind)) return
    if (!directs(roleIn(by, other.place.map.world))) {
      if (other !== by) return
      const refused = this.#host.setting(by.place, SETTING.rests) === 'gm' ? 'In this world, a Game Master grants rests.' : null
      if (refused) return this.#host.send(by.id, { t: 'notice', text: refused })
      if (this.turns.holds(by)) return this.#host.send(by.id, { t: 'notice', text: 'Not while a fight is on.' })
    }
    const rested = actions.rest(other.state, kind, this.#host.time(other.place.map.world))
    for (const line of rested.logged) this.#host.log(other, line)
    this.#host.rested(other)
    this.#host.sendPace(other)
    this.verbs.send(other)
    this.settle()
  }

  /** What its table keeps of the fights on its maps (kept.ts): each encounter whole, and those hiding. */
  keep(): Pick<TableKept, 'fights' | 'hidden'> {
    const fights = this.encounters.all().map((encounter): KeptFight => {
      const { map } = encounter.place
      const current = this.encounters.current(encounter)
      const fighter = current === null ? undefined : this.#roster.fighters().find(each => each.id === current)
      return {
        world: map.world, scene: map.id, level: map.level, round: encounter.round, turn: encounter.turn,
        members: encounter.members.map(member => ({ ...member })), waiting: [...encounter.waiting].map(([id, surprised]) => ({ id, surprised })),
        msLeft: this.encounters.msLeft(encounter), moved: fighter ? this.turns.movement.moved(fighter) : 0,
        ...(encounter.byHand ? { byHand: true as const } : {}),
      }
    })
    return { fights, hidden: this.#hidden.keep() }
  }

  /** Takes up the fights its table kept, each held on its map until everyone in it is back, and who hides. */
  restore(kept: TableKept, placeAt: (world: string, scene: string, level: number) => Place | undefined): void {
    for (const fight of kept.fights ?? []) {
      const place = placeAt(fight.world, fight.scene, fight.level)
      if (!place) continue
      const current = this.encounters.current(this.encounters.restore(place, fight))
      if (current !== null) this.turns.movement.restoreMoved(current, fight.moved)
    }
    this.#hidden.restore(kept.hidden ?? {})
  }

  /** Each held encounter whose characters all have their players back goes on (turns.ts). */
  goOnIfAllBack(): void {
    for (const encounter of this.encounters.all()) {
      if (!encounter.held) continue
      const ids = [...encounter.members.map(member => member.id), ...encounter.waiting.keys()]
      if (ids.every(id => !this.#host.player(id)?.away)) this.turns.resume(encounter)
    }
  }

  /** One who directs the scene goes on with the held encounter on their map without waiting for everyone. */
  goOn(player: Player): void {
    const encounter = this.encounters.on(player.place)
    if (encounter?.held && directs(player.role)) this.turns.resume(encounter)
  }

  select(fighter: Fighter, cost: string, verb: string | null): boolean {
    return this.#hostility.select(fighter, cost, verb)
  }

  /**
   * One who directs the scene orders those in the encounter on their map, by their ids: those named first, in that order;
   * a player, their own character among the characters tied with it yet to take their turns (encounters.ts).
   */
  reorder(player: Player, ids: readonly string[]): void {
    const encounter = this.encounters.on(player.place)
    if (encounter && (directs(player.role) || this.encounters.mayTie(encounter, player.id, ids))) this.encounters.reorder(encounter, ids)
  }

  /**
   * Judges a step a fighter on turns takes the way it moves, onto a square (or up or down on the spot):
   * null for one moving in real time; else how long it takes, or why it may not (turns.ts).
   */
  turnStep(fighter: Fighter, way: MovementAction, to: Vec, onTheSpot: boolean): { ms: number } | { refused: string } | null {
    const where = this.#roster.where(fighter)
    if (!where) return null
    return this.turns.movement.gate(fighter, way, to, onTheSpot ? 1 : this.#roster.entryAt(where.place, to, fighter))
  }

  /** Ends a turn: the one the player drives, or as one who directs the scene whoever's it is on their map. */
  endTurn(player: Player): void {
    const encounter = this.encounters.on(player.place)
    const current = encounter ? this.encounters.current(encounter) : null
    const mine = this.fighterOf(player)
    const fighter = mine && current === mine.id ? mine : directs(player.role) && current ? this.#roster.fighters().find(each => each.id === current) : undefined
    if (fighter) this.turns.end(fighter, player.id)
  }

  /** Whether a fighter is in an encounter on its map now, and not only waiting to join it. */
  #inEncounter(place: Place, id: string): boolean {
    return this.encounters.on(place)?.members.some(member => member.id === id) ?? false
  }

  /**
   * A character or a creature took a step on a map: whatever it held, it no longer holds once it is
   * not beside it, and in an encounter the foes whose reach it left or came into may react (reactions.ts).
   */
  stepped(id: string, place: Place, from: Vec): void {
    // What it may do with the things beside it changes as it moves.
    const moving = this.#roster.fighters().find(each => each.id === id)
    if (!moving) return
    this.verbs.send(moving)
    if (!this.#inEncounter(place, id)) return
    const present = this.present(place)
    const mover = present.find(each => each.fighter === moving)
    if (!mover) return
    for (const other of present) {
      if (other === mover || squaresApart(other, mover) <= 1) continue
      for (const line of this.#host.system.actions.apart(other.fighter.state, id)) this.log(other.fighter, line)
    }
    this.reactions.stepped(moving, place, from)
  }

  /** A player puts a thing a fighter carries in a place, or stows it: their own character's, or a creature's they lead, drive or direct the scene of. */
  equip(player: Player, id: string, item: string, place: string | null): void {
    const fighter = this.#roster.fighters().find(each => each.id === id)
    if (!fighter || !this.#roster.sees(player, fighter)) return
    const done = this.#host.system.actions.equip(fighter.state, item, place, this.verbs.selectedOf(fighter))
    if ('refused' in done) return this.#host.send(player.id, { t: 'notice', text: done.refused })
    for (const line of done.logged) this.log(fighter, line)
    this.verbs.send(fighter)
    this.#sendPace(fighter)
    this.settle()
  }

  /**
   * Ends a round for every fighter out of a fight: every verb selected is taken, by Initiative bonus and
   * id, the dead are gone, and the bars that changed are sent. Those on turns go by their turns instead.
   */
  endRound(): void {
    const { actions } = this.#host.system
    const order = this.#roster.fighters().filter(fighter => !this.turns.holds(fighter))
      .sort((a, b) => actions.initiative(b.state) - actions.initiative(a.state) || a.id.localeCompare(b.id))
    this.verbs.endRound(order)
    this.settle()
  }

  /** As the clock passes: hostile creatures notice who is near, and those on turns go on with them (turns.ts). */
  tick(now: number): void {
    this.#hostility.look()
    this.reactions.tick(now)
    this.turns.tick(now)
  }

  /** After anything that may have changed a fighter: a creature now dead leaves its map, one down lies down, and changed bars are sent. */
  settle(): void {
    const { actions } = this.#host.system
    const all = this.#roster.fighters()
    for (const { id, line } of actions.settle(all)) this.log(all.find(each => each.id === id)!, line)
    this.#host.riders()
    for (const fighter of all) {
      const status = actions.status(fighter.state)
      const creature = this.#host.player(fighter.id) ? null : this.#host.creatures.fighting(fighter.id)
      if (creature && status === 'dead') {
        this.#host.creatures.remove(fighter.id)
        for (const sent of [this.#barsSent, this.#gearSent, this.#statusesSent]) sent.delete(fighter.id)
        this.#hidden.forget(fighter.id)
        // Nobody aims at the dead any more.
        for (const other of this.#roster.fighters()) this.verbs.forget(other, fighter.id)
        continue
      }
      const where = this.#roster.where(fighter)
      const down = actions.lying(fighter.state)
      const fallen = status !== 'up'
      if (where && (Boolean(where.body.down) !== down || Boolean(where.body.fallen) !== fallen)) {
        Object.assign(where.body, { down, fallen })
        this.#host.tellPlace(where.place, { t: 'actor.down', id: fighter.id, down, fallen })
      }
      // One that cannot act holds nothing.
      if (!actions.able(fighter.state)) {
        for (const other of this.#roster.fighters()) for (const line of actions.apart(other.state, fighter.id)) this.log(other, line)
      }
      const statuses = actions.statusesOf(fighter.state)
      if (where && JSON.stringify(statuses) !== (this.#statusesSent.get(fighter.id) ?? '[]')) {
        this.#statusesSent.set(fighter.id, JSON.stringify(statuses))
        this.#host.tellPlace(where.place, { t: 'actor.statuses', id: fighter.id, statuses })
      }
      this.#sendChanged(fighter, this.#barsSent, { t: 'bars', id: fighter.id, bars: actions.bars(fighter.state) })
      this.#sendChanged(fighter, this.#gearSent, { t: 'gear', id: fighter.id, gear: actions.gear(fighter.state) })
    }
  }

  /** Sends a fighter's bars or gear to those who may see them, when they differ from what was last sent. */
  #sendChanged(fighter: Fighter, sent: Map<string, string>, message: ServerMessage): void {
    const text = JSON.stringify(message)
    if (sent.get(fighter.id) === text) return
    sent.set(fighter.id, text)
    for (const player of this.#host.players()) if (this.#roster.sees(player, fighter)) this.#host.send(player.id, message)
  }

  present(place: Place): Present[] {
    return this.#roster.present(place)
  }

  /**
   * How things stand for a fighter taking a verb: what it has selected, whether it is hidden, whether a foe up on its map
   * sees it (a hidden one too), and its foes hiding there that it sees, so might find: one in Darkness to it, or out of its
   * line of sight, it cannot.
   */
  #situationOf(fighter: Fighter): Situation {
    const where = this.#roster.where(fighter)
    const present = where ? this.present(where.place) : []
    const me = present.find(each => each.fighter.id === fighter.id)
    const sight = (from: Present, to: Present): number => (where ? this.#host.sees(where.place, seer(from), seer(to)) : 0)
    const seesMe = (other: Present): boolean => Boolean(me && other.up && foes(me.side, other.side) && sight(other, me) > 0)
    return {
      id: fighter.id, selected: this.verbs.selectedOf(fighter), hidden: this.#hidden.has(fighter.id),
      seen: present.some(seesMe),
      hiding: me ? present.filter(other => other.hidden && foes(me.side, other.side) && sight(me, other) > 0).map(other => ({
        id: other.fighter.id, name: other.name, dc: this.#hidden.dc(other.fighter.id)!, dimly: sight(me, other) < 2,
      })) : [],
      side: me?.side ?? 'neutral',
      closeFoe: Boolean(me && present.some(other => other.able && squaresApart(other, me) <= 1 && seesMe(other))),
      moved: this.turns.isTurnOf(fighter) ? this.turns.movement.moved(fighter) : null, time: where ? this.#host.time(where.place.map.world) : 0,
    }
  }

  /**
   * One who directs the scene sets or clears a status (a condition) on a character or a creature on their map, as Foundry's
   * token HUD does; the game log says so, and its driver's verbs and pace follow.
   */
  setStatus(player: Player, id: string, status: string, on: boolean): void {
    const fighter = this.#roster.fighters().find(each => each.id === id)
    if (!fighter || !directs(player.role) || this.#roster.where(fighter)?.place !== player.place) return
    for (const line of this.#host.system.actions.setStatus(fighter.state, status, on)) this.log(fighter, line)
    this.settle()
    this.verbs.send(fighter)
    this.#sendPace(fighter)
  }

  /** One speaks aloud: hidden, it gives itself away where its game system says so. */
  spoke(fighter: Fighter): void {
    if (this.#host.system.actions.heardAloud && this.#hidden.has(fighter.id)) this.#carryOut(fighter, null, [{ revealed: true }])
  }

  /** Carries out what a verb a fighter took did on the map (see above). */
  #carryOut(fighter: Fighter, target: string | null, outcomes: readonly Outcome[]): void {
    const where = this.#roster.where(fighter)
    for (const outcome of outcomes) {
      if ('hidden' in outcome) this.#hidden.set(fighter.id, outcome.hidden)
      if ('revealed' in outcome) this.#hidden.set(fighter.id, null)
      if ('found' in outcome) for (const id of outcome.found) this.#hidden.set(id, null)
      // A push on one named, else on the target.
      const pushedId = 'pushed' in outcome ? outcome.id ?? target : null
      const pushed = pushedId ? this.#roster.fighters().find(each => each.id === pushedId) : undefined
      // What the game system leaves to the Game Master (a spell's effect it cannot carry out) waits for one as an improvised action does.
      if ('forGm' in outcome) this.#host.forGm(fighter.id, outcome.forGm)
      if ('influenced' in outcome) this.#host.influenced(fighter, outcome.influenced)
      const from = pushed && this.#roster.where(pushed)
      if (pushed && from && where && 'pushed' in outcome) {
        // So many squares straight on, away from the middle of the shover's space, as far as there is room.
        const [dx, dy] = awayFrom(this.#roster.takes(pushed, from), this.#roster.takes(fighter, where))
        let moved = 0
        for (; moved < outcome.pushed; moved++) {
          const now = this.#roster.where(pushed)?.body.at
          if (!now || !this.#host.shift(from.place, pushed.id, { x: now.x + dx, y: now.y + dy })) break
        }
        if (!moved) this.log(pushed, { text: 'has nowhere to be pushed to.' })
      }
    }
    this.settle()
  }

}
