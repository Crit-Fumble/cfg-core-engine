/**
 * Improvised actions: what a player's character tries that the game has no rule for. One waits,
 * seen by everyone on its map and by everyone who directs a scene, until a Game Master or an
 * Assistant GM says how it turns out, though its player is away and the table closes between
 * sessions (kept.ts); one whose character leaves the world goes with it. Before they do, they may
 * call for a check, an ability or a skill against a DC (owner, 2026-11-27): the character rolls it by
 * the game system's rules, those who direct a scene see the roll first, and everyone on its map sees
 * it with the words that resolve it. So many wait at most, for each player and in each world: past that, a player's next waits
 * until one of theirs, or of the world's, is resolved.
 */
import { randomUUID } from 'node:crypto'
import { SAY_MAX } from '../config/protocol.ts'
import type { RollView, ServerMessage } from '../types/protocol/server.ts'
import { directs } from '../utils/roles.ts'
import { cleanSaid } from '../utils/text.ts'
import type { KeptImprovised } from '../types/kept.ts'
import type { Place, Player } from './places.ts'

/** An improvised action waiting for one who directs the scene: who tried it, in what words, on which map, and the check called for, rolled. */
type Improvised = { id: string; by: string; text: string; place: Place; rolls?: RollView[] }

type ImprovisedHost = {
  send(playerId: string, message: ServerMessage): void
  players(): Iterable<Player>
  /** Whether the player may speak now, which an improvised action counts as; one who may not is told why. */
  mayTalk(player: Player): boolean
  /** A character, by its id, makes a check by the game system's rules: its rolls, or why not; null for one not on a map. */
  attempt(id: string, check: { skill: string; dc: number }): { success: boolean; rolls: RollView[] } | { refused: string } | null
}

/** How many improvised actions may wait at once: one player's, and a world's in all. */
const MOST_WAITING = { player: 5, world: 50 }

/** Whether a player directs the scenes of the world an action was tried in, by their role there. */
const directsWorldOf = (player: Player, action: { place: Place }): boolean => directs(player.reach.get(action.place.map.world) ?? 'player')

export class ImprovisedActions {
  readonly #host: ImprovisedHost
  readonly #waiting = new Map<string, Improvised>()

  constructor(host: ImprovisedHost) {
    this.#host = host
  }

  /** Those still waiting that a player arriving on a place is shown: those tried there, or every one of a world they direct. */
  show(player: Player): void {
    for (const action of this.#waiting.values()) {
      if (action.place !== player.place && !directsWorldOf(player, action)) continue
      const rolls = directsWorldOf(player, action) && action.rolls ? { rolls: action.rolls } : {}
      this.#host.send(player.id, { t: 'improvised', id: action.id, by: action.by, text: action.text, ...rolls })
    }
  }

  /** A player's character tries something; it waits until one who directs the scene resolves it. */
  act(player: Player, tried: string): void {
    const text = cleanSaid(tried, SAY_MAX)
    if (!player.body || !text || !this.#host.mayTalk(player)) return
    const full = this.#full(player)
    if (full) return this.#host.send(player.id, { t: 'notice', text: full })
    const action: Improvised = { id: randomUUID(), by: player.id, text, place: player.place }
    this.#waiting.set(action.id, action)
    this.#tell(action, { t: 'improvised', id: action.id, by: player.id, text })
    if (![...this.#host.players()].some(each => !each.away && directsWorldOf(each, action))) {
      this.#host.send(player.id, { t: 'notice', text: 'No Game Master or Assistant GM is here to resolve it yet. It waits for one.' })
    }
  }

  /** What a character did that its game system leaves to a Game Master (a spell's effect it cannot carry out): it waits as an improvised action does. */
  ask(player: Player, text: string): void {
    if (!player.body) return
    const full = this.#full(player)
    if (full) return this.#host.send(player.id, { t: 'notice', text: full })
    const action: Improvised = { id: randomUUID(), by: player.id, text: cleanSaid(text, SAY_MAX), place: player.place }
    this.#waiting.set(action.id, action)
    this.#tell(action, { t: 'improvised', id: action.id, by: player.id, text: action.text })
  }

  /** Why a player's next improvised action may not wait yet, or null: as many of theirs wait, or of their world's, as may. */
  #full(player: Player): string | null {
    const waiting = [...this.#waiting.values()]
    if (waiting.filter(each => each.by === player.id).length >= MOST_WAITING.player) {
      return `${MOST_WAITING.player} of your actions wait for a Game Master already: try another once one is resolved.`
    }
    const world = player.place.map.world
    if (waiting.filter(each => each.place.map.world === world).length >= MOST_WAITING.world) {
      return 'As many actions as may wait for a Game Master in this world do: try again once some are resolved.'
    }
    return null
  }

  /** One who directs the scene calls for a check on an improvised action: the character rolls it, and those who direct a scene see the roll. */
  check(player: Player, id: string, skill: string, dc: number): void {
    const action = this.#waiting.get(id)
    if (action && !directsWorldOf(player, action)) return
    if (!action) return this.#host.send(player.id, { t: 'notice', text: 'That action has been resolved already.' })
    const done = this.#host.attempt(action.by, { skill, dc })
    if (!done) return this.#host.send(player.id, { t: 'notice', text: 'That character is not on a map to roll.' })
    if ('refused' in done) return this.#host.send(player.id, { t: 'notice', text: done.refused })
    action.rolls = [...(action.rolls ?? []), ...done.rolls]
    for (const each of this.#host.players()) {
      if (directsWorldOf(each, action)) this.#host.send(each.id, { t: 'improvised', id, by: action.by, text: action.text, rolls: action.rolls })
    }
  }

  /** One who directs the scene says how an improvised action turns out, with the rolls of any check they called for. */
  resolve(player: Player, id: string, said: string): void {
    const text = cleanSaid(said, SAY_MAX)
    if (!text) return
    const action = this.#waiting.get(id)
    if (action && !directsWorldOf(player, action)) {
      return this.#host.send(player.id, { t: 'notice', text: 'Only a Game Master or an Assistant GM resolves an improvised action.' })
    }
    if (!action) return this.#host.send(player.id, { t: 'notice', text: 'That action has been resolved already.' })
    this.#waiting.delete(id)
    this.#tell(action, { t: 'resolved', id, by: player.id, text, ...(action.rolls ? { rolls: action.rolls } : {}) })
  }

  /** What a character tried and nobody resolved goes with it, by its id, as it leaves the world. */
  forget(by: string): void {
    for (const action of [...this.#waiting.values()]) {
      if (action.by !== by) continue
      this.#waiting.delete(action.id)
      this.#tell(action, { t: 'resolved', id: action.id, by: null, text: null })
    }
  }

  /** Those waiting, for their table to keep. */
  keep(): KeptImprovised[] {
    return [...this.#waiting.values()].map(({ id, by, text, rolls, place: { map } }) => ({
      id, by, text, world: map.world, scene: map.id, level: map.level, ...(rolls ? { rolls } : {}),
    }))
  }

  /** Those its table kept, waiting again on their maps; one whose level is gone is left out. */
  restore(kept: readonly KeptImprovised[], placeAt: (world: string, scene: string, level: number) => Place | undefined): void {
    for (const { id, by, text, world, scene, level, rolls } of kept) {
      const place = placeAt(world, scene, level)
      if (place) this.#waiting.set(id, { id, by, text, place, ...(rolls ? { rolls } : {}) })
    }
  }

  /** Tells everyone on an improvised action's map, and everyone who directs its world, what became of it. */
  #tell(action: Improvised, message: ServerMessage): void {
    for (const player of this.#host.players()) {
      if (player.place === action.place || directsWorldOf(player, action)) this.#host.send(player.id, message)
    }
  }
}
