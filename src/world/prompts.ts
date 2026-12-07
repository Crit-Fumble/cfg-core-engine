/**
 * The choices a character's player makes as play goes (owner, 2026-11-27: they prompt like reactions),
 * for the world: whether its character uses what its game system offers at a moment it may (5e: Luck on
 * a 1, Heroic Inspiration, a Bardic Inspiration die, Relentless Endurance and the rest; the seam's
 * `choicesOf`). Each player says, for each, whether to be asked or to use it every time; until they
 * say, the game system says (5e: Luck and Relentless Endurance used, the rest asked).
 *
 * A verb is taken as the game system resolves it; when it reaches a choice its player is to be asked
 * about, everything the run changed is put back, the player is asked, for as long as the world's
 * settings give a reaction, and the run is made again once they answer, its dice the same as far as
 * they go. Unanswered in time, or with nobody to ask (a player away), the choice is not made. Outside a
 * verb (a turn starting, a hazard, a rest), nobody is asked: a choice is made only if its player said to
 * make it every time.
 */
import type { ServerMessage } from '../types/protocol/server.ts'
import type { GameSystem } from '../types/system/system.ts'
import type { Rng } from '../types/dice.ts'
import type { Place } from './places.ts'
import type { Fighter } from './verbs.ts'

/** How a player takes one of their character's choices. */
type ChoiceMode = 'ask' | 'always'

type PromptHost = {
  system: GameSystem
  rng: Rng
  now(): number
  send(playerId: string, message: ServerMessage): void
  /** Every fighter at the table, whose states a run asking is put back to. */
  fighters(): Fighter[]
  /** Who is asked about a fighter's choices: its player, while there; null for nobody (a creature, or a player away). */
  askerOf(fighter: Fighter): string | null
  /** How a fighter's player takes a choice, as they said; null where they have not. */
  modeOf(fighter: Fighter, choice: string): ChoiceMode | null
  /** Whether a fighter is a player's character: a creature makes every choice it may. */
  isCharacter(fighter: Fighter): boolean
  /** Where a fighter is, for how long its player is given to answer. */
  placeOf(fighter: Fighter): Place | null
  timeOf(place: Place): number
  nameOf(fighter: Fighter): string
}

/** A run stopped to ask a player: what it asks, of whom, and the key its answer is kept by. */
class Asking {
  readonly fighter: Fighter
  readonly choice: string
  readonly key: string

  constructor(fighter: Fighter, choice: string, key: string) {
    this.fighter = fighter
    this.choice = choice
    this.key = key
  }
}

/** A run of the game system that waits on an answer: who took it, the run and what follows it, its dice so far, and the answers it has. */
type Pending = {
  id: string; actor: Fighter; run(rng: Rng): unknown; done(result: unknown): void
  tape: [number, number][]; answers: Map<string, boolean>; asking: Asking | null; asker: string | null; endsAt: number
}

/** Dice that are the ones already rolled, while each is of the same kind, and new ones after. */
function taped(tape: [number, number][], rng: Rng): Rng {
  let at = 0
  return sides => {
    const next = tape[at]
    if (next && next[0] === sides) {
      at++
      return next[1]
    }
    tape.length = at
    const value = rng(sides)
    tape.push([sides, value])
    at++
    return value
  }
}

export class Prompts {
  readonly #host: PromptHost
  readonly #pending: Pending[] = []
  #count = 0

  constructor(host: PromptHost) {
    this.#host = host
  }

  /** How a fighter takes a choice when nobody may be asked: made only where its player said to make it every time (see above). */
  quietly(fighter: Fighter | undefined, choice: string): boolean {
    if (!fighter || !this.#host.isCharacter(fighter)) return true
    return (this.#host.modeOf(fighter, choice) ?? this.#default(fighter, choice)) === 'always'
  }

  /** Whether a fighter's run waits on an answer, so it may do nothing meanwhile. */
  waiting(fighter: Fighter): boolean {
    return this.#pending.some(each => each.actor === fighter)
  }

  /** Runs the game system for a fighter's verb, asking its players their choices as it goes; `done` follows with what it came to. */
  resolve<T>(actor: Fighter, run: (rng: Rng) => T, done: (result: T) => void): void {
    const pending: Pending = {
      id: '', actor, run, done: done as (result: unknown) => void, tape: [], answers: new Map(), asking: null, asker: null, endsAt: 0,
    }
    this.#attempt(pending)
  }

  /** A player answers what they were asked. */
  answer(playerId: string, id: string, take: boolean): void {
    const pending = this.#pending.find(each => each.id === id)
    if (!pending?.asking || pending.asker !== playerId) return
    this.#settle(pending, take)
  }

  /** What nobody answered in time is not made. */
  tick(now: number): void {
    for (const pending of [...this.#pending]) if (now >= pending.endsAt) this.#settle(pending, false)
  }

  #settle(pending: Pending, take: boolean): void {
    this.#pending.splice(this.#pending.indexOf(pending), 1)
    if (pending.asker) this.#host.send(pending.asker, { t: 'reaction.gone', id: pending.id })
    pending.answers.set(pending.asking!.key, take)
    this.#attempt(pending)
  }

  /** Runs it once more; stopped to ask, all it changed is put back and its player asked. */
  #attempt(pending: Pending): void {
    const { system } = this.#host
    const fighters = this.#host.fighters()
    const saved = fighters.map(fighter => [fighter.state, structuredClone(fighter.state)] as const)
    const asked = new Map<string, number>()
    const decide = (state: unknown, choice: string): boolean => {
      const fighter = fighters.find(each => each.state === state)
      if (!fighter || !this.#host.isCharacter(fighter)) return true
      const count = (asked.get(`${fighter.id}/${choice}`) ?? 0) + 1
      asked.set(`${fighter.id}/${choice}`, count)
      const key = `${fighter.id}/${choice}/${count}`
      const answered = pending.answers.get(key)
      if (answered !== undefined) return answered
      const mode = this.#host.modeOf(fighter, choice) ?? this.#default(fighter, choice)
      if (mode === 'always') return true
      if (!this.#host.askerOf(fighter)) return false
      throw new Asking(fighter, choice, key)
    }
    let result: unknown
    try {
      result = system.actions.deciding(decide, () => pending.run(taped(pending.tape, this.#host.rng)))
    } catch (error) {
      if (!(error instanceof Asking)) throw error
      for (const [state, before] of saved) restore(state, before)
      this.#ask(pending, error)
      return
    }
    pending.done(result)
  }

  #ask(pending: Pending, asking: Asking): void {
    const asker = this.#host.askerOf(asking.fighter)
    const place = this.#host.placeOf(asking.fighter)
    const time = place ? this.#host.timeOf(place) : 0
    const label = this.#host.system.actions.choicesOf(asking.fighter.state).find(each => each.id === asking.choice)?.label ?? asking.choice
    Object.assign(pending, { id: `choice-${++this.#count}`, asking, asker, endsAt: this.#host.now() + time })
    this.#pending.push(pending)
    if (!asker) return
    this.#host.send(asker, {
      t: 'reaction.ask', id: pending.id, actor: asking.fighter.id, label, by: pending.actor.id, byName: this.#host.nameOf(pending.actor),
      msLeft: time, choice: asking.choice,
    })
  }

  /** What the game system says of a choice its player has said nothing of: made every time, or asked. */
  #default(fighter: Fighter, choice: string): ChoiceMode {
    return this.#host.system.actions.choicesOf(fighter.state).find(each => each.id === choice)?.always ? 'always' : 'ask'
  }
}

/** Puts a state back as it was, in place, so everything holding it sees it so. */
function restore(state: unknown, before: unknown): void {
  const live = state as Record<string, unknown>
  for (const key of Object.keys(live)) delete live[key]
  Object.assign(live, before as Record<string, unknown>)
}
