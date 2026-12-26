/** What a rule did and what it is taken on: the action rules a game system gives the engine (system.ts). */
import type { Cover } from '../cover.ts'
import type { Space } from '../footprint.ts'
import type { Rng } from '../dice.ts'
import type { RollData } from '../formula.ts'
import type { Vec } from '../grid.ts'
import type { Cost, EffectView, FighterStatus, Foreseen, StatusView, Verb } from '../actions.ts'
import type { TokenBar } from '../creation.ts'
import type { Side } from '../encounter.ts'
import type { GearView } from '../gear.ts'
import type { InteractionKind } from '../map/map.ts'
import type { RollView } from '../protocol/server.ts'

/**
 * Something a rule did to a character, for the game log: what happened, said of the character in
 * the third person ("dashes."), and the rolls it took, in order (an attack roll, then its damage).
 * Every roll a rule makes is told this way.
 */
export type Logged = { text: string; rolls?: RollView[] }

/**
 * What a verb is taken on, or what a character reacts to: its actor id, its name, its state when the
 * system keeps one, how many squares away it stands, the verbs it has selected, whether it is hidden,
 * its side: the party's (players' characters and creatures friendly to them), hostile, or neither;
 * and whether an ally of the one taking the verb, up, stands beside it (5e's Sneak Attack).
 */
export type Aimed<State> = {
  id?: string; name: string; state: State | null; squares?: number; selected?: readonly string[]; hidden?: boolean; side?: Side; allyBeside?: boolean
  /** Whether the one taking the verb cannot see it, and whether it cannot see the one taking the verb, by light and their senses. */
  unseen?: boolean; blind?: boolean
  /**
   * How much of it is cut off from where the verb comes, the one taking it or an area's point of origin: the share of it what
   * blocks sight cuts off, and the share other creatures' bodies do (utils/cover.ts). The system says what cover that is.
   */
  cover?: Cover
}

/**
 * How things stand for one taking a verb: its actor id, the verbs it has selected, whether it is
 * hidden, whether a foe sees it now, the foes hidden near it that it might find, each with the
 * number to find it, its side, whether a foe up beside it (in the next square) sees it, and the
 * movement it has spent this turn in an encounter, in the system's unit (null out of one).
 */
export type Situation = {
  /** `hiding`: each with whether it is seen only dimly, in Dim Light (Lightly Obscured). */
  id: string; selected: readonly string[]; hidden: boolean; seen: boolean; hiding: readonly { id: string; name: string; dc: number; dimly?: boolean }[]
  side: Side; closeFoe: boolean; moved: number | null
  /** The name of that foe up beside it. */
  closeFoeName?: string
  /** Those in a verb's area of effect (Verb.area), each as a verb's target is, on the squares the system laid for it. */
  inArea?: readonly Aimed<unknown>[]
  /** A verb for several (Verb.targets): its taker's other targets in reach, each as its target is. */
  also?: readonly Aimed<unknown>[]
  /** Its world's game time now, in seconds (each world's clock, as Foundry's world time; owner, 2026-11-29). */
  time?: number
}

/**
 * What a verb did that the engine carries out on the map: the one taking it is hidden (with the
 * number to find it) or seen again, hidden ones are found, the target is pushed so many squares away,
 * what it did is left to a Game Master, or a
 * creature was urged (5e's Influence) by a way, its check succeeding or not with its total, which its events
 * decide the outcome of, and a Game Master with none (owner, 2026-11-27).
 */
export type Outcome =
  | { hidden: number } | { revealed: true } | { found: string[] } | { pushed: number; id?: string } | { forGm: string }
  | { influenced: Urged }

/** A creature urged, by its id and name: the way, whether it worked, and the check's total. */
export type Urged = { id: string; name: string; way: string; success: boolean; total: number }

/**
 * What a system lets a character do (types/actions.ts). Out of a fight the engine keeps which verb a
 * character has selected for each cost and takes each at a round's end, and a verb that is not taken
 * every round is let go once taken. On its turn in an encounter a verb is taken as it is chosen, one
 * for each cost, and the verbs it took are what it has selected until its next turn starts.
 */
export interface ActionRules<State> {
  /** The costs the system's rounds are counted in, in the order to show them. */
  readonly costs: readonly Cost[]
  /** The verbs the character may take now. */
  verbs(state: State): Verb[]
  /**
   * Takes a verb, at a round's end, on the character or creature it acts on: its name, its state when
   * the system keeps one for it, and how many squares away it stands; none for a verb that acts on
   * nothing, or one the character may take on itself with nothing chosen. Returns what happened, or
   * why it could not.
   */
  take(
    state: State, verb: string, target: Aimed<State> | null, rng: Rng, situation?: Situation,
  ): { logged: Logged[]; outcomes?: Outcome[] } | { refused: string }
  /**
   * What taking a verb on a target it reaches would come to, before any roll and changing nothing, for one who directs the
   * scene to read; null for a verb that rolls nothing against it.
   */
  foresee(state: State, verb: string, target: Aimed<State>, situation: Situation): Foreseen | null
  /**
   * The character's turn starts: at the start of each of its turns in an encounter, and out of one at
   * each round's end, as its place in the order comes and before what it selected is taken. What lasts
   * on it runs down, what runs out ends, it has its Reaction back, and one down makes its death save;
   * and what it did to others until its next turn starts ends (5e: its Help), `turn` naming it and
   * those around it.
   */
  startTurn(state: State, rng: Rng, turn: { id: string; others: readonly { id: string; state: State }[] }): Logged[]
  /**
   * The character's turn ends: as one in an encounter ends it, and out of one at a round's end, once what it selected is
   * taken. What lasts to the end of its turn ends, and it saves again against what it repeats a save against (5e).
   */
  endTurn(state: State, rng: Rng, turn: { id: string; others: readonly { id: string; state: State }[] }): Logged[]
  /** The verb a character takes whose turn ran out with nothing done (5e: Dodge, as the SRD advises); null for none. */
  readonly idleVerb: string | null
  /** The verbs a controlled mount may take, on its rider's turn, as its rider chooses them (5e: Dash, Disengage and Dodge). */
  readonly mountActions: readonly string[]
  /** The verb that attacks a target, which a new character's hotbar starts with (5e: the Attack action); null for none. */
  readonly attackVerb: string | null
  /**
   * One who directs the scene brings a character down or dead back, as a Foundry Game Master edits an
   * actor's Hit Points (5e: with 1 Hit Point, its death saves cleared, still Prone).
   */
  revive(state: State): Logged[]
  /** The pools its token shows that one who directs the scene sets by hand, by their bars' short names (5e: Hit Points, Temporary Hit Points). */
  settable: readonly { short: string; label: string }[]
  /** One who directs the scene sets one of those pools, as a Foundry GM edits an actor's resource (owner, 2026-11-27): what the log says, or why not. */
  setBar(state: State, short: string, value: number): { logged: Logged[] } | { refused: string }
  /** One who directs the scene gives something to carry, by its name, or takes some away with a count below 0: what the log says, or why not. */
  give(state: State, item: string, count: number): { logged: Logged[] } | { refused: string }
  /** Whether it is up, down (at 0 Hit Points, in 5e), or dead: one down neither moves nor acts, and a creature dead leaves the map. */
  status(state: State): FighterStatus
  /**
   * Whether it can act at all now: up, and kept from acting by nothing (5e: not Incapacitated). One who cannot holds no one,
   * keeps no foe beside it from shooting, and is no ally beside a target.
   */
  able(state: State): boolean
  /**
   * After anything that may have changed them, everyone is seen to together: what one's lasting effects hold on others ends
   * once it no longer keeps them up (5e: Concentration), and what ends of itself ends (5e: Concentration, Incapacitated).
   * What the game log says, each by the id of the one it is said of.
   */
  settle(all: readonly { id: string; state: State }[]): { id: string; line: Logged }[]
  /** The bars its token shows, as the system names them (types/creation.ts). */
  bars(state: State): TokenBar[]
  /** What lasts on the character, for its player. */
  effects(state: State): EffectView[]
  /** The conditions or status effects a Game Master sets on a token by hand, as Foundry's. */
  readonly statuses: readonly StatusView[]
  /** The statuses the character has now, by id, as its token shows them. */
  statusesOf(state: State): string[]
  /** A Game Master sets or clears a status on the character: what the game log says, nothing when nothing changed. */
  setStatus(state: State, id: string, on: boolean): Logged[]
  /** The rests a Game Master grants (5e: a Short Rest and a Long Rest), each its id and name. */
  readonly rests: readonly { id: string; label: string }[]
  /**
   * Starts a rest of a kind, which a Game Master grants or a player starts, at its world's game time in seconds, or says why
   * not. It lasts by that world's clock (owner, 2026-11-29): `restTick` is told the time each round, and gives its benefits
   * when it is done.
   */
  rest(state: State, kind: string, time: number): { logged: Logged[] }
  /**
   * The kind of rest the character takes now, by its id; null for none. Resting lets its world's clock skip ahead once
   * every connected character there does.
   */
  restKind(state: State): string | null
  /** The seconds a rest under way has left at a time; null for none. */
  restLeft(state: State, time: number): number | null
  /** A rest under way as its world's clock reaches a time, the character having walked `moved` seconds since: what came of it. */
  restTick(state: State, time: number, moved: number): Logged[]
  /** So many seconds of game time pass at once (a world's clock skipping ahead): what lasts runs down, and what that does. */
  passTime(state: State, seconds: number, rng: Rng): Logged[]
  /**
   * The choices a character's player may make as play goes (5e: Luck, Heroic Inspiration...): each its id, what a prompt
   * says, and whether it is made unasked unless they say to be asked.
   */
  choicesOf(state: State): readonly { id: string; label: string; always: boolean }[]
  /**
   * Runs something with the engine deciding the players' choices (`choicesOf`), as `decide` says whether one with a state
   * makes a choice now; it may stop the run to ask (world/prompts.ts), which runs it again once answered.
   */
  deciding<T>(decide: (state: State, choice: string) => boolean, run: () => T): T
  /** What the character carries, holds and wears, for whoever drives it (types/gear.ts). */
  gear(state: State): GearView
  /**
   * Puts something the character carries in a place the system names (a hand, worn), or stows it
   * with null, as fast as its rules allow, with the verbs it has selected this round; again for
   * something it is busy putting on or taking off, it stops. Returns what it did, or why not.
   */
  equip(state: State, item: string, place: string | null, selected: readonly string[]): { logged: Logged[] } | { refused: string }
  /** Where the character stands in the order verbs are taken in at a round's end: higher first. Its Initiative bonus, in 5e. */
  initiative(state: State): number
  /**
   * The character's Initiative as it joins an encounter, surprised or not, and hidden or not, by the world's settings (every
   * one's value): the total, and the roll, or what took its place, for the game log.
   */
  rollInitiative(state: State, rng: Rng, surprised: boolean, settings: Readonly<Record<string, string>>, hidden?: boolean): { total: number; logged: Logged }
  /** Whether creatures of one stat block joining an encounter together take one Initiative between them, as 5e's GM rolls once for a group. */
  readonly groupInitiative: boolean
  /** Whether one hidden who speaks aloud gives itself away, as 5e's does with a sound louder than a whisper. */
  readonly heardAloud: boolean
  /**
   * The squares an area of effect (Verb.area) covers, laid from the one taking the verb toward its target, or round the
   * target, as the system's rules lay them: the target a creature's space, as large as it is, or a point's square.
   */
  areaSquares(area: NonNullable<Verb['area']>, from: Vec, toward: Space): Vec[]
  /** How far the character can strike one who leaves its reach, in squares: its Opportunity Attack's, while it has its Reaction; 0 for none. */
  threatens(state: State): number
  /**
   * Whether the character may react to another, of a side it fights, leaving its reach or coming into
   * it, with these verbs selected: what its player is asked to take, by name ("Opportunity Attack"),
   * or null for nothing it may do.
   */
  reaction(state: State, trigger: 'leaves' | 'enters', other: Aimed<State> & { squares: number }, selected: readonly string[]): string | null
  /**
   * Another, of a side it fights, did something the character may react to, with these verbs
   * selected: left its reach, or came into it. Returns what it did, or nothing for nothing.
   */
  react(state: State, trigger: 'leaves' | 'enters', other: Aimed<State> & { squares: number }, rng: Rng, selected: readonly string[], id: string): Logged[]
  /** Whether it lies on the ground (down, or knocked Prone in 5e): drawn lying. */
  lying(state: State): boolean
  /** The one of this id is no longer beside the character, or is down: whatever held the character it ends. Returns what that did. */
  apart(state: State, id: string): Logged[]
  /** The cost doing something with a thing takes, by how it is done (types/map/map.ts): 5e's Utilize takes the Action. */
  interactionCost(kind: InteractionKind): string
  /**
   * The character tries something with a thing, with the check it needs (a skill or an ability
   * against a DC), or none. Returns whether it succeeds and the roll it took, or why it cannot.
   */
  attempt(state: State, check: { skill: string; dc: number } | null, rng: Rng): { success: boolean; rolls: RollView[] } | { refused: string }
  /** The checks a Game Master may call for by name (5e: the six abilities and the skills), as `attempt` takes them. */
  checks: readonly string[]
  /** Its roll data, for `@paths` in a formula typed in chat, in the names Foundry's system gives them (5e: dnd5e's, `@abilities.dex.mod`). */
  rollData(state: State): RollData
}
