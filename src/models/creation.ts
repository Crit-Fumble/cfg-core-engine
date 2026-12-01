/**
 * Making a character, as FoundryVTT splits it between its core and a game system. The engine makes
 * the character, with a name, and keeps its pictures; the system says what the character's parts are
 * (5e's class, background, species, ability scores and details) and asks each part's questions, which
 * the browser draws knowing no system. The server asks the system for the form again as the answers
 * change, so a later question can follow an earlier answer (a class's skills, a background's
 * abilities), and the system builds the character's sheet from the answers once nothing is missing.
 */
import type { TokenStyle } from './token.ts'

/** One of a question's choices: its label, a short note, and its text as the system's source prints it, with marks. */
export type CreationChoice = { id: string; label: string; note?: string; text?: string[] }

/** A way to set ability scores: a set of values to place, or points to spend at set costs, each score between min and max. */
export type ScoreMethod = {
  id: string
  label: string
  /** The values each placed on one ability, for a method of placing. */
  values: number[] | null
  /** The points to spend and what each score costs, for a method of spending. */
  budget: number | null
  costs: Record<string, number> | null
  min: number
  max: number
}

export type CreationQuestion =
  /** Choose at least `min` and at most `max` of the choices. */
  | { kind: 'pick'; id: string; label: string; help?: string; min: number; max: number; choices: CreationChoice[] }
  /** Set a score for each ability by one of the methods. */
  | { kind: 'scores'; id: string; label: string; help?: string; abilities: string[]; methods: ScoreMethod[] }
  | { kind: 'text'; id: string; label: string; help?: string; maxLength: number; lines: number; required: boolean }
  /**
   * Choose a picture: one of the choices, whose ids are the pictures' addresses, or with `upload` one the
   * player sends; with `same`, the answer `same` stands for another picture question's answer, so labeled.
   */
  | { kind: 'picture'; id: string; label: string; help?: string; choices: { id: string; label: string }[]; upload: boolean; same?: string }

/**
 * A part of a character, as a game system builds one: 5e's class, background and species are each
 * chosen from a browser of its choices and then asked about a question at a time, as Foundry's 5e
 * sheet adds an item and runs its advancements; its ability scores and details are asked about alone.
 */
export type CharacterPart = {
  id: string
  label: string
  /** The question whose answer chooses what the part is, from a browser of its choices; null for a part only asked about. */
  choose: string | null
  /** What the part is, in words, once it is chosen or answered. */
  chosen: string | null
  /** Its questions, as the answers so far make them, the choosing one first. */
  questions: CreationQuestion[]
}

/** The answer to a pick: the choices' ids. */
type PickAnswer = string[]
/** The answer to a scores question: the method, and each ability's score. */
export type ScoresAnswer = { method: string; scores: Record<string, number> }
/** Every answer given so far, by question id. */
export type CreationAnswers = Record<string, PickAnswer | ScoresAnswer | string>

/** Something wrong or missing in the answers, for the question it is about. */
export type CreationIssue = { question: string; text: string }

/**
 * A part of a sheet: rows of a label and a value, a list, paragraphs, or HTML, which a view draws only
 * as utils/safe-html.ts keeps it, on the tab the system names (none: the first), as Foundry's
 * sheets have tabs. One marked `gear` lists what the character carries as it was made: in play, its
 * Inventory (models/gear.ts) shows it as it is now instead.
 */
export type SheetSection = {
  label: string; rows?: { label: string; value: string }[]; items?: string[]; text?: string[]; html?: string; gear?: boolean; tab?: string
}
/**
 * A bar a token shows of its character, as Foundry's token bars do, named by the game system: a pool
 * filled to its value out of its most (5e's Hit Points), or a single value (5e's Armor Class).
 */
export type TokenBar = { label: string; short: string } & ({ kind: 'pool'; value: number; max: number } | { kind: 'value'; value: number | string })
/** A character sheet as generic sections, so the browser draws any system's sheet, and the bars its token shows, from the top. */
export type SheetView = { title: string; subtitle: string; sections: SheetSection[]; bars?: TokenBar[] }

/**
 * How a character looks, drawn by the engine whatever the system: its portrait and its token, each a
 * picture's address (PlayTable's shared/constants/look.ts), and how it stands on the map: its token on a pawn, or a
 * 3D figure, a body and a skin of the game's art.
 */
export type Look = {
  portrait: string; token: string; figure: 'pawn' | 'model'; body: string; skin: string
  /** How its token is drawn, as Foundry's token settings (models/token.ts); none for its picture's defaults. */
  style?: TokenStyle
}

/**
 * The form for some answers: the system's parts, the engine's questions of the character's pictures,
 * what is wrong or missing, and the sheet the answers make once nothing is. POST
 * /api/v1/worlds/:world/scenes/:scene/creation answers it for answers not kept yet.
 */
export type CreationForm = { parts: CharacterPart[]; look: CreationQuestion[]; issues: CreationIssue[]; sheet: SheetView | null }

/**
 * A character a member has: its name, the table it plays at, where it started, the world it is in now (its newest copy's)
 * and the others that keep a copy of it, its pictures, and once nothing is missing its sheet as sections. A character is
 * kept from the moment it is made, and plays once it is ready.
 */
export type CharacterSummary = {
  id: string; name: string; table: string; world: string; scene: string; at: string; copies: string[]; look: Look; ready: boolean
  sheet: SheetView | null
}

/** GET and PUT /api/v1/characters/:id: a member's character, its answers, and the form they make. */
export type CharacterResponse = { character: CharacterSummary; answers: CreationAnswers; form: CreationForm }

/** A ready-made character a player may start from: one the game system ships, or one a world's Storyteller offers. */
export type PregenSummary = { id: string; name: string; from: 'system' | 'world'; look: Look; sheet: SheetView }
