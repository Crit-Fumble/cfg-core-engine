/**
 * Fighting in an encounter, for the fights (fights.ts): the turns those in one take (turns.ts) and the reactions their steps draw
 * (reactions.ts), a creature nobody drives lent for its turn to whoever the world's settings give it, a held encounter gone on
 * with, and what its table keeps of each fight.
 */
import { SETTING } from '../../config/settings.ts'
import type { Rng } from '../../types/dice.ts'
import type { Vec } from '../../types/grid.ts'
import type { KeptFight } from '../../types/kept.ts'
import type { MovementAction } from '../../types/movement.ts'
import type { ServerMessage } from '../../types/protocol/server.ts'
import type { Logged } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import { overlaps } from '../../utils/footprint.ts'
import { directs } from '../../utils/roles.ts'
import type { Creatures } from '../creatures/creatures.ts'
import { allies, type Encounters, type Present } from '../encounters.ts'
import type { Place, Player } from '../places.ts'
import { Reactions } from '../reactions.ts'
import type { Roster } from '../roster.ts'
import { Turns } from '../turns/turns.ts'
import type { Fighter, Verbs } from '../verbs.ts'
import type { Seer } from '../vision.ts'
import type { Plans } from './plans.ts'

/** What the fights give fighting in an encounter: what their host gives them, and the parts they hold. */
export type CombatHost = {
  system: GameSystem
  rng: Rng
  now(): number
  send(playerId: string, message: ServerMessage): void
  player(id: string): Player | undefined
  creatures: Creatures
  setting(place: Place, key: string): string
  turnStarted(fighter: Fighter): void
  asking(fighter: Fighter): boolean
  sees(place: Place, viewer: Seer, target: Seer): number
  shift(place: Place, id: string, to: Vec): boolean
  roster: Roster
  verbs: Verbs
  encounters: Encounters
  present(place: Place): Present[]
  log(fighter: Fighter, line: Logged): void
  sendPace(fighter: Fighter): void
  settle(): void
  show(player: Player): void
  /** An encounter has ended: those in it calm down (hostility.ts). */
  calm(ids: readonly string[]): void
  hidden(id: string): boolean
  fighterOf(player: Player): Fighter | null
  /** What commanded creatures mean to do. */
  plans(): Plans
}

export class Combat {
  readonly turns: Turns
  readonly reactions: Reactions
  readonly #host: CombatHost

  constructor(host: CombatHost) {
    this.#host = host
    this.turns = new Turns({
      system: host.system, rng: host.rng, now: host.now, send: host.send,
      encounters: host.encounters,
      present: place => host.present(place),
      notices: (place, viewer, target) => host.roster.notices(place, viewer, target),
      fighter: id => host.roster.fighters().find(each => each.id === id),
      where: fighter => host.roster.where(fighter),
      driverOf: fighter => host.roster.driverOf(fighter),
      mayEnd: (playerId, fighter) => {
        const player = host.player(playerId)
        return Boolean(player && (host.roster.driverOf(fighter) === playerId || (directs(player.role) && host.roster.where(fighter)?.place === player.place)))
      },
      free: fighter => {
        const creature = host.creatures.fighting(fighter.id)
        return creature !== null && !creature.driver
      },
      lend: fighter => this.#lend(fighter),
      log: (fighter, line) => host.log(fighter, line),
      offered: fighter => host.verbs.offered(fighter),
      takeNow: (fighter, verb) => host.verbs.takeNow(fighter, verb),
      aim: (fighter, id) => host.verbs.aim(fighter, id),
      occupants: (place, at, except) => host.present(place).flatMap(other => {
        const riderAndMount = host.player(except.id)?.mount === other.fighter.id || host.player(other.fighter.id)?.mount === except.id
        if (other.fighter === except || riderAndMount || !overlaps(other, host.roster.spaceOf(except, at))) return []
        return [{ state: other.fighter.state, ally: allies(host.roster.sideOf(except), other.side) }]
      }),
      entryAt: (place, at, fighter) => host.roster.entryAt(place, at, fighter),
      stepCreature: (fighter, to, ms) => host.creatures.stepAs(fighter.id, to, ms),
      turnSeconds: place => {
        const timer = host.setting(place, SETTING.turnTimer)
        return timer === 'none' ? null : Number(timer)
      },
      sendPace: fighter => host.sendPace(fighter),
      sendVerbs: fighter => host.verbs.send(fighter),
      settle: () => host.settle(),
      finished: (_place, ids) => host.calm(ids),
      started: host.turnStarted,
      headingOf: fighter => host.creatures.headingOf(fighter.id),
      planOf: fighter => host.plans().of(fighter),
      dropPlan: fighter => host.plans().drop(fighter.id),
      waiting: fighter => this.reactions.waiting(fighter) || host.asking(fighter),
    })
    this.reactions = new Reactions({
      system: host.system, rng: host.rng, now: host.now, send: host.send,
      log: (fighter, line) => host.log(fighter, line),
      present: place => host.present(place),
      inEncounter: (place, id) => this.inEncounter(place, id),
      ridden: fighter => this.turns.riding?.riderOf(fighter) != null,
      rank: id => host.encounters.rank(id) ?? Number.MAX_SAFE_INTEGER,
      askerOf: fighter => host.roster.askerOf(fighter),
      // A creature nobody drives takes its reactions; a character whose player is away, if they said it always does.
      unasked: fighter => {
        const player = host.player(fighter.id)
        return !player || player.reactions === 'auto'
      },
      modeOf: playerId => host.player(playerId)?.reactions ?? 'ask',
      timeOf: place => Number(host.setting(place, SETTING.reactionTime)) * 1000,
      unanswered: place => (host.setting(place, SETTING.unanswered) === 'take' ? 'take' : 'pass'),
      selectedOf: fighter => host.verbs.selectedOf(fighter),
      hidden: id => host.hidden(id),
      sees: (place, viewer, target) => host.sees(place, viewer, target),
      putBack: (place, id, to) => void host.shift(place, id, to),
      settled: mover => {
        host.settle()
        if (this.turns.isTurnOf(mover) && host.system.actions.status(mover.state) !== 'up') this.turns.end(mover, null)
      },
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
      to = how === 'leader' ? this.#host.player(creature.leader) : how === 'director' ? this.#host.roster.directorOn(place) : undefined
    } else if (creature.commander && this.#host.setting(place, SETTING.commanded) === 'commander') {
      to = this.#host.player(creature.commander)
    }
    if (!to || to.away || to.place !== place || to.controlling) return null
    const driver = to
    this.#host.creatures.followers.control(driver, fighter.id)
    if (driver.controlling !== fighter.id) return null
    if (creature.commander === driver.id) this.#host.send(driver.id, { t: 'cue', actor: fighter.id, why: 'Its turn in the fight has come.', by: null })
    this.#host.show(driver)
    return () => {
      if (driver.controlling !== fighter.id) return
      this.#host.creatures.followers.release(driver)
      this.#host.show(driver)
    }
  }

  /** What its table keeps of the fights on its maps (kept.ts): each encounter whole. */
  keep(): KeptFight[] {
    return this.#host.encounters.all().map((encounter): KeptFight => {
      const { map } = encounter.place
      const current = this.#host.encounters.current(encounter)
      const fighter = current === null ? undefined : this.#host.roster.fighters().find(each => each.id === current)
      return {
        world: map.world, scene: map.id, level: map.level, round: encounter.round, turn: encounter.turn,
        members: encounter.members.map(member => ({ ...member })), waiting: [...encounter.waiting].map(([id, surprised]) => ({ id, surprised })),
        msLeft: this.#host.encounters.msLeft(encounter), moved: fighter ? this.turns.movement.moved(fighter) : 0,
        ...(encounter.byHand ? { byHand: true as const } : {}),
      }
    })
  }

  /** Takes up the fights its table kept, each held on its map until everyone in it is back. */
  restore(fights: readonly KeptFight[], placeAt: (world: string, scene: string, level: number) => Place | undefined): void {
    for (const fight of fights) {
      const place = placeAt(fight.world, fight.scene, fight.level)
      if (!place) continue
      const current = this.#host.encounters.current(this.#host.encounters.restore(place, fight))
      if (current !== null) this.turns.movement.restoreMoved(current, fight.moved)
    }
  }

  /** Each held encounter whose characters all have their players back goes on (turns.ts). */
  goOnIfAllBack(): void {
    for (const encounter of this.#host.encounters.all()) {
      if (!encounter.held) continue
      const ids = [...encounter.members.map(member => member.id), ...encounter.waiting.keys()]
      if (ids.every(id => !this.#host.player(id)?.away)) this.turns.resume(encounter)
    }
  }

  /** One who directs the scene goes on with the held encounter on their map without waiting for everyone. */
  goOn(player: Player): void {
    const encounter = this.#host.encounters.on(player.place)
    if (encounter?.held && directs(player.role)) this.turns.resume(encounter)
  }

  /**
   * One who directs the scene orders those in the encounter on their map, by their ids: those named first, in that order;
   * a player, their own character among the characters tied with it yet to take their turns (encounters.ts).
   */
  reorder(player: Player, ids: readonly string[]): void {
    const encounter = this.#host.encounters.on(player.place)
    if (encounter && (directs(player.role) || this.#host.encounters.mayTie(encounter, player.id, ids))) this.#host.encounters.reorder(encounter, ids)
  }

  /**
   * Judges a step a fighter on turns takes the way it moves, onto a square (or up or down on the spot):
   * null for one moving in real time; else how long it takes, or why it may not (turns.ts).
   */
  turnStep(fighter: Fighter, way: MovementAction, to: Vec, onTheSpot: boolean): { ms: number } | { refused: string } | null {
    const where = this.#host.roster.where(fighter)
    if (!where) return null
    return this.turns.movement.gate(fighter, way, to, onTheSpot ? 1 : this.#host.roster.entryAt(where.place, to, fighter))
  }

  /** Ends a turn: the one the player drives, or as one who directs the scene whoever's it is on their map. */
  endTurn(player: Player): void {
    const encounter = this.#host.encounters.on(player.place)
    const current = encounter ? this.#host.encounters.current(encounter) : null
    const mine = this.#host.fighterOf(player)
    const theirs = directs(player.role) && current ? this.#host.roster.fighters().find(each => each.id === current) : undefined
    const fighter = mine && current === mine.id ? mine : theirs
    if (fighter) this.turns.end(fighter, player.id)
  }

  /** Whether a fighter is in an encounter on its map now, and not only waiting to join it. */
  inEncounter(place: Place, id: string): boolean {
    return this.#host.encounters.on(place)?.members.some(member => member.id === id) ?? false
  }
}
