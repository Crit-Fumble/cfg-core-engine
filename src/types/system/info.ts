/**
 * What a game system tells the engine, as data. The engine holds no rule of any system: the
 * server judges with what its system states here, and sends the same to the browser, which
 * uses it to draw a step at its true cost and to choose a route.
 */
import type { CreatureKind } from '../creature.ts'
import type { OwnSpeeds } from '../movement.ts'
import type { ScaleId } from '../scale.ts'

/**
 * The game system the server plays, the license text a client must show for its content, and the Item a character carries its
 * coins as, by name, which a container holds and gives as any other Item (world/loot.ts); with none, the system names no coins.
 */
export type SystemInfo = { id: string; label: string; attribution: string; coins?: string }

/** How a system moves a character on a grid of squares. */
export type GridRules = {
  /** Whether a diagonal step may pass the corner of a cell that nothing can enter. */
  cutsCorners: boolean
  /** Squares of movement it costs to enter a difficult cell. Any other cell costs 1; difficulty does not add up. */
  difficultCost: number
  /** The kinds of terrain that make a cell difficult, by the names tiles give their terrain. */
  difficultTerrain: readonly string[]
  /**
   * How many places a cell has for the creatures and things in it, on a map of each scale: one more
   * creature that would not fit finds it crowded, and so difficult to enter. How many places a
   * creature takes, by its size, is the world's setting (MovementRules.places). On a scale not named,
   * creatures share a cell freely.
   */
  crowdedAt: Partial<Record<ScaleId, number>>
  /**
   * How many of a square's places things must take to make it difficult terrain, on a map of
   * each scale. On a scale not named, things only crowd it.
   */
  clutteredAt: Partial<Record<ScaleId, number>>
  /** Whether a character may enter a crowded cell at a dash. */
  dashesThroughCrowds: boolean
  /**
   * Whether a creature whose space is more than a cell across may squeeze through an opening one cell narrower than its
   * space, which is then difficult for it to enter.
   */
  squeezes: boolean
}

/** One of the choices a field offers. */
type OptionChoice = { id: string; label: string }

/**
 * A field of a form a game system describes, so the engine and the browser can check and draw it
 * knowing no system: one of its choices, or several of them, at least `min`.
 */
export type OptionField =
  | { id: string; label: string; kind: 'one'; choices: readonly OptionChoice[]; default: string }
  | { id: string; label: string; kind: 'many'; choices: readonly OptionChoice[]; default: readonly string[]; min: number }

/** A form of fields as filled in: each field's choice, or its choices, by the field's id. */
export type Options = Record<string, string | string[]>

/**
 * An entry of a game system's rules data, as a review page or a choice shows it: its text as the
 * system's source prints it, paragraph by paragraph with **bold**, ***bold italic*** and _italic_
 * marked, the page it is on, and what the system read out of that text.
 */
/**
 * How much of a rules entry its game system plays: played (the server carries it out), partly (`note`
 * says what is missing), or text only (its data is here, its rule not yet); `where` names the system's
 * file that plays it.
 */
export type Coverage = { status: 'played' | 'partial' | 'text'; note?: string; where?: string }

export type CompendiumEntry = { id: string; name: string; page: number; text: string[]; fields: Record<string, unknown>; coverage?: Coverage }

/** A kind of entry in a game system's rules data, such as its spells. */
export type CompendiumKind = { id: string; label: string; count: number }

/**
 * A stat block a game system offers for a creature, as a Game Master picks one in its configuration
 * window or the Creature Palette: its id and name, a line about it ("Small Fey, CR 1/4, AC 15, HP 10"),
 * its Speeds in feet, which fill the creature's own; and to find it by, its type as the system names
 * types, how great a challenge it is (5e's CR) as a number and in words, and the kind of creature one
 * made from it is.
 */
export type StatBlockSummary = {
  id: string; name: string; about: string; speed: number; speeds: OwnSpeeds
  type: string; challenge: number; challengeText: string; kind: CreatureKind
  /** The Actor its pack ships it as, by Foundry's UUID (`Compendium.<pack>.Actor.<id>`), which placing it imports into the world. */
  uuid: string
  /** The 2D actor it stands as by default (owner, 2026-11-30; config/sprites.ts), by its picture's address. */
  picture?: string
}
