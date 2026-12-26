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
import { SETTING } from '../../config/settings.ts'
import type { Vec } from '../../types/grid.ts'
import type { ServerMessage } from '../../types/protocol/server.ts'
import { coverOf } from '../../utils/cover.ts'
import { covers, squaresApart } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import type { Logged, Urged } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import type { Rng } from '../../types/dice.ts'
import type { Creatures } from '../creatures/creatures.ts'
import { Encounters, type Present } from '../encounters.ts'
import type { TableKept } from '../../types/kept.ts'
import { roleIn, type Place, type Player } from '../places.ts'
import type { Seer } from '../vision.ts'
import { Hiding } from '../hiding.ts'
import { Hostility } from '../hostility.ts'
import { Roster } from '../roster.ts'
import { Things } from '../things.ts'
import { Verbs, type Fighter } from '../verbs.ts'
import { Combat } from './combat.ts'
import { Foresight } from './foresight.ts'
import { Outcomes } from './outcomes.ts'
import { Tokens } from './tokens.ts'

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
  /** Whether a thing's events have locked it (its self flag `locked`). */
  locked(place: Place, thing: string): boolean
  /** How well one on a map sees another, or a square, by light and its own senses (vision.ts): 0 not, 1 dimly, 2 clearly. */
  sees(place: Place, viewer: Seer, target: Seer): number
  /** Works out again whom a player sees, at once (Vision.refresh). */
  refreshSight(player: Player): void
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
  /** Fighting in an encounter: its turns and its reactions. */
  readonly combat: Combat
  readonly #host: FightHost
  readonly encounters: Encounters
  /** Those hiding. */
  readonly #hidden: Hiding
  readonly #roster: Roster
  readonly #hostility: Hostility
  readonly #tokens: Tokens
  readonly #outcomes: Outcomes
  /** What verbs would come to, for those who direct the scene. */
  readonly foresight: Foresight

  constructor(host: FightHost) {
    this.#host = host
    this.#roster = new Roster({ ...host, hidden: id => this.#hidden.has(id), selectedOf: fighter => this.verbs.selectedOf(fighter) })
    this.#hidden = new Hiding({
      players: () => host.players(),
      send: host.send,
      refreshSight: host.refreshSight,
      whereIs: id => {
        const fighter = this.#roster.fighters().find(each => each.id === id)
        const where = fighter && this.#roster.where(fighter)
        return fighter && where ? { place: where.place, side: this.#roster.sideOf(fighter) } : null
      },
    })
    this.things = new Things({ system: host.system, grid: host.system.grid, tellPlace: host.tellPlace, locked: host.locked })
    this.#tokens = new Tokens({
      system: host.system, send: host.send, tellPlace: host.tellPlace, players: () => host.players(), fighters: () => this.#roster.fighters(),
      present: place => this.present(place), sees: (player, fighter) => this.#roster.sees(player, fighter),
    })
    this.#outcomes = new Outcomes({
      ...host, roster: this.#roster, hidden: this.#hidden, things: this.things, turns: () => this.combat.turns,
      present: place => this.present(place), selectedOf: fighter => this.verbs.selectedOf(fighter),
      log: (fighter, line) => this.log(fighter, line), settle: () => this.settle(),
    })
    this.foresight = new Foresight({
      system: host.system, roster: this.#roster, player: id => host.player(id), holds: fighter => this.combat.turns.holds(fighter),
      situationOf: fighter => this.#outcomes.situationOf(fighter), sendVerbs: fighter => this.verbs.send(fighter),
    })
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
      foreseen: (fighter, verbs) => this.foresight.of(fighter, verbs),
      sendPace: fighter => this.#sendPace(fighter),
      struck: fighter => this.#hostility.struck(fighter),
      situationOf: fighter => this.#outcomes.situationOf(fighter),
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
      carryOut: (fighter, target, outcomes) => this.#outcomes.carryOut(fighter, target, outcomes),
      thingVerbs: fighter => {
        const where = this.#roster.where(fighter)
        return where && host.system.actions.status(fighter.state) === 'up' ? this.things.verbs(where.place, this.#roster.takes(fighter, where)) : []
      },
      useThing: (fighter, verb) => this.#outcomes.useThing(fighter, verb),
      resolve: (fighter, run, done) => host.resolve(fighter, run, done),
    })
    this.combat = new Combat({
      ...host, roster: this.#roster, verbs: this.verbs, encounters: this.encounters, present: place => this.present(place),
      log: (fighter, line) => this.log(fighter, line), sendPace: fighter => this.#sendPace(fighter), settle: () => this.settle(),
      show: player => this.show(player), calm: ids => this.#hostility.calm(ids), hidden: id => this.#hidden.has(id),
      fighterOf: player => this.fighterOf(player),
    })
    this.#hostility = new Hostility({
      creatures: host.creatures, encounters: this.encounters, turns: this.combat.turns, verbs: this.verbs,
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
    this.#tokens.showTo(player)
    this.#host.send(player.id, { t: 'encounter', encounter: this.encounters.view(player.place) })
    if (fighter) this.combat.turns.resend(fighter)
    this.#hidden.show(player)
  }

  /** Whether a fighter hides from a player, who is told nothing of it (hiding.ts). */
  hiddenFrom(player: Player, id: string): boolean {
    return this.#hidden.from(player, id)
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
      if (this.combat.turns.holds(by)) return this.#host.send(by.id, { t: 'notice', text: 'Not while a fight is on.' })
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
    return { fights: this.combat.keep(), hidden: this.#hidden.keep() }
  }

  /** Takes up the fights its table kept, each held on its map until everyone in it is back, and who hides. */
  restore(kept: TableKept, placeAt: (world: string, scene: string, level: number) => Place | undefined): void {
    this.combat.restore(kept.fights ?? [], placeAt)
    this.#hidden.restore(kept.hidden ?? {})
  }

  select(fighter: Fighter, cost: string, verb: string | null): boolean {
    return this.#hostility.select(fighter, cost, verb)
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
    if (!this.combat.inEncounter(place, id)) return
    const present = this.present(place)
    const mover = present.find(each => each.fighter === moving)
    if (!mover) return
    for (const other of present) {
      if (other === mover || squaresApart(other, mover) <= 1) continue
      for (const line of this.#host.system.actions.apart(other.fighter.state, id)) this.log(other.fighter, line)
    }
    this.foresight.again()
    this.combat.reactions.stepped(moving, place, from)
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
    const order = this.#roster.fighters().filter(fighter => !this.combat.turns.holds(fighter))
      .sort((a, b) => actions.initiative(b.state) - actions.initiative(a.state) || a.id.localeCompare(b.id))
    this.verbs.endRound(order)
    this.settle()
  }

  /** As the clock passes: hostile creatures notice who is near, and those on turns go on with them (turns.ts). */
  tick(now: number): void {
    this.#hostility.look()
    this.combat.reactions.tick(now)
    this.combat.turns.tick(now)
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
        this.#tokens.forget(fighter.id)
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
      this.#tokens.sendChanged(fighter, where?.place ?? null)
    }
    this.foresight.again()
  }

  present(place: Place): Present[] {
    return this.#roster.present(place)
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
    if (this.#host.system.actions.heardAloud && this.#hidden.has(fighter.id)) this.#outcomes.carryOut(fighter, null, [{ revealed: true }])
  }

}
