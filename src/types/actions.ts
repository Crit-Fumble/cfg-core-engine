/**
 * What a creature can do, as one model for everyone who drives one: a player's keys and Act line, a
 * creature's behavior, a Game Master taking one over, and a bot. A game system says which costs its
 * turns are counted in (5e's Action, Bonus Action and Reaction) and which verbs a creature may take
 * now; the engine keeps which verb each creature has selected for each cost, and takes them at each
 * round's end, in the same order for everyone, the same way every time.
 */

/** A color of the engine's palette, which a game system names for each of its costs. */
export type Tone = 'red' | 'amber' | 'violet' | 'green' | 'blue' | 'slate'

/** A kind of action a game system's rounds are counted in: 5e's Action, Bonus Action and Reaction. */
export type Cost = {
  id: string; label: string; tone: Tone
  /** Whether a turn has one of it to spend, as what is left of a turn says (5e: the Action and the Bonus Action). */
  budget?: true
}

/**
 * A verb a creature may take now, as its game system says: its id, its label, the cost it takes,
 * what it needs to act on, how near that must be, whether it is taken every round while selected
 * or once, what gives it, and why it cannot be taken now when it cannot.
 */
export type Verb = {
  id: string
  label: string
  /** A shorter label, for a hotbar key; the label where none is given. */
  short?: string
  /** The engine's icon for it: a Board Game Icons name (a game's kenney/board-game-icons), such as "sword". */
  icon?: string
  cost: string
  /** Nothing; another creature; or another, or the one taking it when none is chosen. */
  target: 'none' | 'other' | 'any'
  /** How near, in squares, what it acts on must stand. */
  reach?: number
  /** How many creatures it is taken on at most: its target, and as many more of its taker's targets in reach (5e's Bless, three). */
  targets?: number
  repeats: boolean
  /** Whether it harms what it is taken on, as an attack does: what starts a fight. */
  hostile?: boolean
  /** Whether taking it gives more movement this turn, as 5e's Dash does: what a creature fighting by itself takes to reach a foe. */
  moves?: boolean
  /** Whether it gets one lying down up, as 5e's Stand Up does: what a creature fighting by itself takes first. */
  rises?: boolean
  /** Taken on a turn, whether it works only to the end of that turn (5e's Disengage); else it works to the start of its taker's next turn. */
  lasts?: 'turn'
  /**
   * What the one taking it chooses as it takes it (5e: the skill an Influence uses): it is taken as one of these, its id
   * and the option's joined ("influence/persuasion", utils/verbs.ts), never alone.
   */
  options?: VerbOption[]
  /** An area of effect: its shape, its size in feet, and whether it is laid from the one taking it toward the target, or round the target. */
  area?: { shape: string; feet: number; from: 'self' | 'target' }
  source?: string
  unavailable?: string
}

/**
 * What taking a verb on one's target would come to, before any roll: what it is taken with (5e: a weapon, by name), and each
 * thing a rule gives its roll ("Disadvantage"), with why, in words.
 */
export type Foreseen = { verb: string; with: string; notes: { label: string; tone: Tone; why: string }[] }

/** A fighter's target as one who directs the scene is told it: how far off it is ("5 ft"), and what each verb that reaches it would come to. */
export type AimView = { id: string; name: string; away: string; foreseen: Foreseen[] }

/** How a creature or a character stands in a fight: up, down at 0 Hit Points, or dead. */
export type FighterStatus = 'up' | 'down' | 'dead'

/** A condition or status effect a Game Master sets on a token by hand, as Foundry's: its id, its name, and its icon. */
export type StatusView = { id: string; label: string; icon: string }

/** One of the choices a verb is taken with: its id, and how it reads. */
type VerbOption = { id: string; label: string }

/** Something lasting on a creature, as its player is shown it: its name, the rounds it has left, and whether it holds the creature's concentration. */
export type EffectView = { name: string; roundsLeft: number | null; concentration: boolean }
