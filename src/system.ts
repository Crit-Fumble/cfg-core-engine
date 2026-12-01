/**
 * The seam between the engine and a game system. A system owns every rule; the engine sees
 * only what is declared here, so it never holds one of its own. Realms of the Fifth System, the 5e-compatible system
 * (cfg-system-rotfs), is one.
 *
 * The engine keeps the world's clock. Out of a fight everyone acts at once, in real-time rounds: a
 * character walks at its pace and its selected verbs are taken at each round's end. In an encounter
 * everyone in it takes turns, in Initiative order: on its turn a character moves as far as its turn's
 * movement lets it and takes its verbs at once, one for each cost. What a turn or a round means for a
 * character is the system's.
 */
import type { Cover } from './utils/cover.ts'
import type { JumpReach, MovementAction, OwnSpeeds } from './models/movement.ts'
import type { Vec } from './models/grid.ts'
import type { Space } from './utils/footprint.ts'
import type { Cost, EffectView, FighterStatus, StatusView, Verb } from './models/actions.ts'
import type { CharacterPart, CreationAnswers, CreationIssue, SheetView, TokenBar } from './models/creation.ts'
import type { Side } from './models/encounter.ts'
import type { GearView } from './models/gear.ts'
import type { InteractionKind } from './models/map.ts'
import type { RollView } from './models/protocol.ts'
import type { CompendiumEntry, CompendiumKind, GridRules, OptionField, Options, StatBlockSummary, SystemInfo } from './models/system.ts'
import type { SettingField } from './models/settings.ts'
import type { TravelPace } from './models/travel.ts'
import type { GridPreset } from './models/scale.ts'
import type { Rng } from './utils/dice.ts'
import type { RollData } from './utils/formula.ts'
import type { Collection, WorldDocument } from './models/documents.ts'

/**
 * Something a rule did to a character, for the game log: what happened, said of the character in
 * the third person ("dashes."), and the rolls it took, in order (an attack roll, then its damage).
 * Every roll a rule makes is told this way.
 */
export type Logged = { text: string; rolls?: RollView[] }

/** How a rider is shaken on its mount: its mount about to be moved against its will, it knocked Prone, or its mount knocked Prone. */
export type Unseating = 'moved' | 'prone' | 'mount-prone'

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
   * blocks sight cuts off, and the share other creatures' bodies do (shared/utils/cover.ts). The system says what cover that is.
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
  /** Those in a verb's area of effect (Verb.area), each as a verb's target is, on the squares the system laid for it. */
  inArea?: readonly Aimed<unknown>[]
  /** A verb for several (Verb.targets): its taker's other targets in reach, each as its target is. */
  also?: readonly Aimed<unknown>[]
  /** Its world's game time now, in seconds (each world's clock, as Foundry's world time; owner, 2026-11-29). */
  time?: number
}

/** How things stand for one taking a verb with nobody about. */
export const NOBODY_ABOUT: Situation = { id: '', selected: [], hidden: false, seen: false, hiding: [], side: 'neutral', closeFoe: false, moved: null }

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
 * How a system moves one character. The engine keeps each character's `State` and never looks
 * inside it. What hurries a character is the system's too: the engine passes the verbs the
 * character has selected (models/actions.ts), and the system says what they do to its pace.
 */
export interface MovementRules<State> {
  /** A character that has no sheet yet. */
  newcomer(): State
  /**
   * The seconds one square of movement takes the character moving so (walking unless named), at its
   * pace and with what it has selected that hurries it; null for a way it cannot move, or for no
   * hurry selected.
   */
  pace(state: State, selected: readonly string[], action?: MovementAction): { walk: number | null; hurried: number | null }
  /** The ways the character can move now, walking first (models/movement.ts). */
  actions(state: State): MovementAction[]
  /**
   * How many of a square's places (GridRules.crowdedAt) the character takes while exploring, by the
   * world's settings (`settings`, every one's value, the system's own among them): in 5e by its size.
   */
  places(state: State, settings: Readonly<Record<string, string>>): number
  /**
   * How many squares across its space is (owner, 2026-11-28: as Foundry's token width and the SRD's Space): in 5e 1 to Medium,
   * 2 for Large, 3 for Huge and 4 for Gargantuan, its square the north-west one of them.
   */
  space(state: State): number
  /**
   * How wide and deep its token is, in squares, as a Foundry token's width and height are written in a scene's file: its space,
   * or a share of a square for one smaller than a square (5e: a Tiny creature's is a half).
   */
  tokenSize(state: State): number
  /**
   * How large it stands on the map beside a Medium one, its token and its base with it (owner, 2026-11-30: 5e's Small 0.75 and
   * Tiny 0.5, larger than true scale so they can still be seen and targeted); 1 for any other.
   */
  drawnScale(state: State): number
  /**
   * On its turn in an encounter: the movement its turn gives the character moving so, in the system's
   * own measure, with the verbs it has taken this turn (5e: its Speed in feet, and its Speed again for
   * each Dash); null for a way it cannot move. Moving one way and then another, what it has moved
   * already comes off the new way's.
   */
  turnMovement(state: State, taken: readonly string[], action: MovementAction): number | null
  /** What a turn's movement is counted in, as its player reads it (5e: "ft"). */
  readonly unit: string
  /** On its turn: what one step costs the character moving so, into a square `entry` squares of movement dear (2 for Difficult Terrain). */
  stepCost(state: State, action: MovementAction, entry: number): number
  /**
   * On its turn: what another creature's space is to the character moving into it, by the other's
   * state and whether it is an ally: open, Difficult Terrain, or closed to it.
   */
  passing(state: State, other: { state: State | null; ally: boolean }): 'open' | 'difficult' | 'closed'
  /** The character's turn ends in another creature's space, by the others' states. Returns what that did to it. */
  sharing(state: State, others: readonly (State | null)[]): Logged[]
  /** The character fell this far, in feet, to where it stopped, and takes what that does to it. Returns it for the game log. */
  fell(state: State, feet: number, rng: Rng): Logged[]
  /**
   * How far the character may jump now (owner, 2026-11-30: Foundry's Jump action), in feet, across and straight up, a running
   * start taken as had; null where it cannot jump at all (5e: Prone, or with no Speed).
   */
  jumps(state: State): JumpReach | null
  /**
   * The character jumps `distance` feet, across or (`high`) straight up: the movement that costs it, in the system's own
   * measure, and a cost of the system's it spends as well (5e: a Leap's Bonus Action); or why it may not, on its turn by the
   * movement it has left and the costs it has not spent (`turn`; null in real time). A jump only so many of which a turn allows
   * is counted here (5e: the Jump spell's leap).
   */
  jump(
    state: State, distance: number, high: boolean, turn: { left: number; unspent: readonly string[] } | null,
  ): { cost: number; spends?: string } | { refused: string }
  /** What mounting or dismounting costs the character, in the system's measure of movement (5e: half its Speed). */
  mountCost(state: State): number
  /** Why the character may not ride a creature, by their states; null where it may (5e: one at least a size larger than it). */
  rides(rider: State, mount: State): string | null
  /** Whether a creature of a stat block is trained to accept a rider, as the system's own mounts are (5e: the Mounts table). */
  trainedMount(statBlock: string | null): boolean
  /**
   * A rider is shaken on its mount (`Unseating`): whether it comes off, and what that does to it, for the game log (5e: a DC 10
   * Dexterity save, or it falls off Prone).
   */
  unseated(rider: State, rng: Rng, how: Unseating): { off: boolean; logged: Logged[] }
  /** It lands from a jump in Difficult Terrain, and takes what that does to it (5e: a DC 10 Dexterity (Acrobatics) check, or Prone). */
  landed(state: State, rng: Rng): Logged[]
  /**
   * It leaps over a low obstacle, clutter or a prop: whether it clears it, by a check where the world's settings ask for one (5e: a DC
   * 10 Strength (Athletics) check, at the Game Master's option), and that check for the game log.
   */
  clears(state: State, rng: Rng, settings: Readonly<Record<string, string>>): { cleared: boolean; logged: Logged[] }
  /**
   * How the character moves, in words for its player, with its Speed for each way it can move from
   * where it stands (`here`), and on its turn what movement it has left the way it moves now.
   */
  describe(state: State, here?: readonly MovementAction[], left?: number | null): string[]
}

/**
 * What a system lets a character do (models/actions.ts). Out of a fight the engine keeps which verb a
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
  /** The bars its token shows, as the system names them (shared/models/creation.ts). */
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
  /** What the character carries, holds and wears, for whoever drives it (shared/models/gear.ts). */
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
  /** The cost doing something with a thing takes, by how it is done (models/map.ts): 5e's Utilize takes the Action. */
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

/**
 * How a system makes a player's character, where FoundryVTT draws the line between its core and a
 * system. The engine makes the character with its name, keeps its pictures and its answers, and
 * never looks inside its sheet; the system says what the character's parts are and asks their
 * questions, and works the sheet out of the answers whenever it is needed.
 */
interface CharacterRules<State, Sheet> {
  /** The character's parts for the answers so far, under a Starting Scene's options, and what is wrong or missing in them. */
  form(options: Options, answers: CreationAnswers): { parts: CharacterPart[]; issues: CreationIssue[] }
  /** The sheet the answers make, or what is wrong or missing in them. */
  build(options: Options, answers: CreationAnswers): { sheet: Sheet } | { issues: CreationIssue[] }
  /** The sheet, of the character the engine names, as sections for the browser to draw. */
  describe(sheet: Sheet, name: string): SheetView
  /** The character's state in play, rested, as the system moves it and takes its verbs. */
  state(sheet: Sheet): State
  /**
   * The character in play as its Actor's data (`system`), embedded Items and ActiveEffects, in the shape Foundry's system of
   * the same rules keeps them, over what its Actor had (`before`), whose others it keeps as it sees fit.
   */
  actor(state: State, sheet: Sheet, before?: Partial<ActorData>): ActorData
  /** A state with its Actor's data, Items and effects read over it: the Actor is the character, and whoever may change it changes it. */
  fromActor(state: State, actor: Partial<ActorData>): State
  /**
   * Ready-made characters a player may start from, as Foundry's 5e system ships its Starter Heroes:
   * each its name and the answers it is made from, the engine's pictures among them.
   */
  readonly pregens: readonly Pregen[]
}

/** What an Actor holds of a character: its data (`system`), its embedded Items and its ActiveEffects. */
export type ActorData = { system: Record<string, unknown>; items: unknown[]; effects: unknown[] }

/** A ready-made character: its id, its name, and the answers it is made from. */
export type Pregen = { id: string; name: string; answers: CreationAnswers }

/**
 * A compendium pack the system ships, as a Foundry system's packs (owner, 2026-11-28): its id (`<package>.<name>`), its
 * name, the kind of document it holds, and its documents in the shape Foundry's system of the same rules keeps them. An Actor
 * is placed on a map as an unlinked token of its copy imported into the world; an Item is imported, given, or dropped.
 */
export type DocumentPack = { id: string; label: string; type: 'Actor' | 'Item'; documents: readonly WorldDocument[] }

export interface GameSystem<State = unknown, Sheet = unknown> {
  readonly info: SystemInfo
  /** How the system moves a character on a grid of squares. The engine judges steps with it and sends it to the browser. */
  readonly grid: GridRules
  /** How long a round lasts, in seconds. Everything in the world happens to this beat, in a fight and out of one. */
  readonly roundSeconds: number
  readonly movement: MovementRules<State>
  readonly actions: ActionRules<State>
  /**
   * The character creation options a Starting Scene may set, as fields of a form. The engine
   * checks and words a scene's options by these alone, and keeps them for the system.
   */
  readonly startFields: readonly OptionField[]
  /** The system's rules data, as entries a review page lists and choices show. */
  readonly compendium: Compendium
  readonly characters: CharacterRules<State, Sheet>
  readonly creatures: CreatureRules<State>
  /** How a character or a creature sees, and the light it sheds (Vision and Light). */
  readonly senses: SenseRules<State>
  /** What the world does to one: a region's hazard, and an event's saving throw and damage. */
  readonly environment: EnvironmentRules<State>
  /** How a group travels; with none, nobody is told a pace. */
  readonly travel?: TravelRules<State>
  /** The grids a builder may start a scene from, as the system's rules draw maps (owner, 2026-11-29: any grid, the system's as defaults). */
  readonly gridPresets: readonly GridPreset[]
  /**
   * A state made afresh from a changed sheet or stat block, with what play made of the one before
   * carried onto it: what it lost, spent and has on it stays so, as the system says.
   */
  carry(played: State, fresh: State): State
  /**
   * The system's own world settings (shared/models/settings.ts): its options, and what its rules leave
   * to the Game Master, which those who direct a world set in World Settings beside the engine's.
   */
  readonly settings: readonly SettingField[]
  /** How the system reads a world's documents of its own shape, as Foundry's system of the same rules keeps them. */
  readonly documents: DocumentRules
  /** Its compendium packs: 5e's, the SRD's monsters and animals as Actors, and its equipment and spells as Items. */
  readonly packs: readonly DocumentPack[]
}

/** How a game system makes a creature on a map: the stat blocks it offers a Game Master to give one, and a creature's state from one. */
export interface CreatureRules<State = unknown> {
  readonly blocks: readonly StatBlockSummary[]
  /**
   * A creature's state in play from a stat block, by its id, or with none (or one not offered) the
   * system's own default, moving at the Speeds given (its map's) or else the stat block's, made as
   * the world's settings say with `rng` for what they have rolled (5e: its Hit Points).
   */
  state(statBlock: string | null, made?: { speeds?: { walk: number } & OwnSpeeds; rng?: Rng; settings?: Readonly<Record<string, string>> }): State
}

/** How a game system's characters and creatures see, and the light they shed: the engine works out who sees what from these. */
export interface SenseRules<State = unknown> {
  /**
   * How far it sees in Darkness as if in Dim Light (Darkvision), perceives without sight (Blindsight) and sees through Darkness
   * and invisibility (Truesight), in feet; and whether it cannot see (Blinded).
   */
  senses(state: State): { darkvision: number; blindsight: number; truesight: number; blinded: boolean }
  /** Whether it is seen only by those who see the invisible (5e: the Invisible condition, which hiding gives too). */
  invisible(state: State): boolean
  /**
   * The light it sheds, from what it holds or of its own, in feet of Bright Light and of Dim Light beyond, and a Cone's
   * half-angle in degrees for one shed only the way it faces; null for none.
   */
  shines(state: State): { bright: number; dim: number; cone?: number } | null
}

/**
 * When a hazard is judged on one in its region: as it comes into it for the first time on a turn (`entering`), as one of its
 * turns starts there (a turn in an encounter, else each round of the world's clock), or as time passes at once (a rest);
 * `rounds`, the rounds it has spent in that region in all, counting those just passed, and `from`, the rounds before them
 * (one fewer at a turn's start; as many, entering), kept though it leaves and comes back; and whether it is swimming.
 */
export type HazardAt = { rounds: number; from: number; entering: boolean; swimming: boolean }

/** What the world does to a character or a creature by a game system's rules: a region's hazard, a saving throw, damage. */
export interface EnvironmentRules<State = unknown> {
  /** The hazards a region may carry (5e: the SRD's Environmental Effects): each its id, name and what it does, in words. */
  readonly hazards: readonly { id: string; label: string; about: string }[]
  /** One in a region with a hazard, as it comes into it and as each of its turns starts there (see `HazardAt`): what the game log says. */
  hazard(state: State, id: string, at: HazardAt, rng: Rng): Logged[]
  /** The saving throws an event may call for, by name (5e: the six abilities). */
  readonly saves: readonly string[]
  /** It makes a saving throw by name against a DC: whether it succeeds, and its rolls. */
  save(state: State, ability: string, dc: number, rng: Rng): { success: boolean; rolls: RollView[] }
  /** The damage types an event may deal, by name. */
  readonly damageTypes: readonly string[]
  /** It takes damage rolled from a formula, of a type, as the rules weigh it: what the game log says. */
  harm(state: State, formula: string, type: string, rng: Rng): Logged
}

/** How a group travels by a game system's rules (shared/models/travel.ts): the paces it may keep, and what holds it to one. */
export interface TravelRules<State = unknown> {
  /** The paces, slowest first, as Foundry's system of the same rules names them (5e: dnd5e's CONFIG.DND5E.travelPace). */
  readonly paces: readonly TravelPace[]
  /** The pace a group sets out at. */
  readonly initial: string
  /** The hours a group travels in a day before it pushes on (5e: 8), a Group actor's travel time. */
  readonly hours: number
  /** The pace a member holds its group to while it travels with it, or null for none (5e: Slow, its Speed half or less of normal). */
  holds(state: State): string | null
  /** The fastest pace a group may keep through a kind of country, on a good road or not; null for no limit (5e: Travel Terrain). */
  fastest(terrain: string, road: boolean): string | null
  /** It travels at a pace on a map travelers cross, or with null none: what the pace weighs on (5e: Perception, Survival, Stealth). */
  pacing(state: State, pace: string | null): void
  /** It traveled so many seconds at a travel pace: what that did to it (5e: Extended Travel's saves past 8 hours). */
  traveled(state: State, seconds: number, rng: Rng): Logged[]
  /** The seconds a journey of so many miles takes at a pace (5e: the Travel Pace table's miles an hour). */
  journeySeconds(pace: string, miles: number): number
  /**
   * How a group all of whose members ride may ride hard, or null where it may not: so many times the distance (`factor`) for so
   * many seconds of travel, after which its mounts need a rest of at least `rest` seconds before they ride hard again (5e: twice
   * the distance for 1 hour, then a Short or Long Rest, a Short Rest being 1 hour).
   */
  readonly hardRide: { factor: number; seconds: number; rest: number } | null
}

/** A game system's reading of a world's documents (shared/models/documents.ts). */
export interface DocumentRules {
  /** A document of a collection as a sheet, or null for one the system does not read. */
  describe(collection: Collection, document: WorldDocument): SheetView | null
}

/** A game system's rules data, by kind. */
export interface Compendium {
  /** The kinds, in the order to list them, each with how many entries it has. */
  readonly kinds: readonly CompendiumKind[]
  /** Every entry of a kind; none for a kind there is not. */
  entries(kind: string): readonly CompendiumEntry[]
}
