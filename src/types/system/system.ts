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
import type { Rng } from '../dice.ts'
import type { OwnSpeeds } from '../movement.ts'
import type { CharacterPart, CreationAnswers, CreationIssue, SheetView } from '../creation.ts'
import type { RollView } from '../protocol/server.ts'
import type { CompendiumEntry, CompendiumKind, GridRules, OptionField, Options, StatBlockSummary, SystemInfo } from './info.ts'
import type { SettingField } from '../settings.ts'
import type { TravelPace } from '../travel.ts'
import type { GridPreset } from '../scale.ts'
import type { Collection, WorldDocument } from '../documents.ts'
import type { ActionRules, Logged } from './actions.ts'
import type { MovementRules } from './movement.ts'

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
   * The system's own world settings (types/settings.ts): its options, and what its rules leave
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

/** How a group travels by a game system's rules (types/travel.ts): the paces it may keep, and what holds it to one. */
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

/** A game system's reading of a world's documents (types/documents.ts). */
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
