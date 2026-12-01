/**
 * Events (owner, 2026-11-26), as RPG Maker's: data the engine runs, never anyone's code. A creature,
 * a thing, a region and a scene have events; an event has pages, and the highest page whose
 * conditions all hold is the one in force, which runs when its trigger is set off: its commands, in
 * order, branching on a condition or on a check. Flags and variables are the table's, kept with it; a
 * self flag is the holder's own, as RPG Maker's self switches are.
 */
import type { SoundId } from '../constants/sounds.ts'
import type { Disposition } from './disposition.ts'

/** How a variable is compared to a number. */
export type Comparison = '=' | '!=' | '<' | '<=' | '>' | '>='

/** What must hold for a page to be in force, or for an `if` to take its first branch: a flag, a variable, a self flag, or a fight on the map. */
export type EventCondition =
  | { if: 'flag'; flag: string; is: boolean }
  | { if: 'variable'; variable: string; compare: Comparison; value: number }
  | { if: 'self'; flag: string; is: boolean }
  | { if: 'fighting'; is: boolean }

/**
 * What sets a page off: each round; a player's character entering or leaving a region, or a scene; a
 * player's character coming within some squares; a player nearby saying certain words; the page coming
 * into force (once each time it does); the holder dying; a player's character using a thing, each time
 * one of what may be done with it is done, or the one named; a player's character urging a creature (5e's Influence), by one of the
 * ways named or any, its check succeeding, failing or either, and its total at least so much if said
 * (owner, 2026-11-27: an event decides what an urging does).
 */
export type EventTrigger =
  | { on: 'round' }
  | { on: 'enters' }
  | { on: 'leaves' }
  | { on: 'near'; within: number }
  | { on: 'hears'; words: string }
  | { on: 'autorun' }
  | { on: 'dies' }
  | { on: 'used'; interaction?: string }
  | { on: 'influenced'; ways?: string[]; result?: 'success' | 'failure'; least?: number }

/**
 * What a page does, in order: say something aloud, do something told in the game log (a region or a
 * scene tells it, as a narrator does), or ask the holder's commander (a bot or a person); walk up to the one who set it off, keep away from them,
 * go back to where it started, or turn to face them; turn friendly, neutral or hostile; start a fight
 * with them; set a flag, a self flag or a variable; wait some rounds; branch on conditions, or on a
 * check the one who set it off makes; ask the Game Master, who picks one of its choices, goes on, or
 * stops it, and with nobody to ask it waits for one or does what it does alone; have the one who set
 * it off make a saving throw, branching on it, take damage of a type, or have a condition given or
 * ended (by the game system's rules, as a trap or a hazard does); play a visual effect for a moment on
 * the holder or on the one who set it off, or a sound from it; a thing becoming another tile, or being
 * removed; or end.
 */
export type EventCommand =
  | { do: 'say' | 'emote' | 'ask'; text: string }
  | { do: 'approach' | 'flee' | 'go-home' | 'face' | 'fight' | 'end' }
  | { do: 'disposition'; to: Disposition }
  | { do: 'set-flag'; flag: string; to: boolean }
  | { do: 'set-self'; flag: string; to: boolean }
  | { do: 'set-variable'; variable: string; how: 'set' | 'add' | 'subtract'; value: number }
  | { do: 'wait'; rounds: number }
  | { do: 'if'; conditions: EventCondition[]; then: EventCommand[]; else: EventCommand[] }
  | { do: 'check'; skill: string; dc: number; success: EventCommand[]; failure: EventCommand[] }
  | { do: 'ask-gm'; text: string; choices: GmChoice[]; alone: EventCommand[] | null }
  | { do: 'save'; ability: string; dc: number; success: EventCommand[]; failure: EventCommand[] }
  | { do: 'damage'; formula: string; type: string }
  | { do: 'condition'; status: string; on: boolean }
  | { do: 'effect'; effect: VisualEffect; on: 'it' | 'them' }
  | { do: 'sound'; sound: SoundId }
  | { do: 'become'; tile: string }
  | { do: 'remove' }

/** A visual effect an event plays for a moment on the map (owner, 2026-11-26: Warcraft III's Effects). */
export const VISUAL_EFFECTS = ['sparks', 'flame', 'smoke', 'frost', 'flash', 'mist'] as const
export type VisualEffect = (typeof VISUAL_EFFECTS)[number]

/** A choice asking the Game Master offers them: its words, and what is done once they pick it. */
export type GmChoice = { label: string; then: EventCommand[] }

export type EventPage = { conditions: EventCondition[]; trigger: EventTrigger; commands: EventCommand[] }

/**
 * An event: its id, unique on its holder, its name, and its pages, the last in force first. One that is
 * the Game Master's call waits for their go each time it is set off while one is here, and runs by itself
 * while none is.
 */
export type GameEvent = { id: string; name: string; pages: EventPage[]; call?: true }

/**
 * A run of an event waiting for the call of one who directs a scene (owner, 2026-11-26): its id, its
 * holder's name, what it asks, the choices it offers (none for an event that only waits for their go),
 * and who set it off, by name.
 */
export type CallView = { id: string; holder: string; text: string; choices: string[]; by: string | null }

/** How one who directs a scene answers a call: a choice, by its place in the list; go on; or stop the run. */
export type CallAnswer = number | 'go' | 'stop'

/** An event as one who directs a scene watches it: the page in force, counted from 1, if any; and whether it is held, its runs waiting, its calls. */
export type EventState = { id: string; name: string; page: number | null; held: boolean; waiting: number; calls: number; call: boolean }

/** A creature, a region or a scene with events, on the level one who directs a scene is on: its id, name and kind, and its events. */
export type HolderEvents = { id: string; name: string; kind: 'creature' | 'thing' | 'region' | 'scene'; events: EventState[] }

/** What one who directs a scene does to a holder's events while playing: run one now, hold it, let it go on, or reset the holder's. */
export type EventControl = 'run' | 'hold' | 'release' | 'reset'

/** What a table keeps of its events (owner, 2026-11-27): its flags and variables, each holder's self flags set, by the holder's id, and what is held. */
export type KeptEvents = {
  /** Each world's flags and variables, by the world's id (owner, 2026-11-29: each world keeps its own); each holder's self flags. */
  flags: Record<string, Record<string, boolean>>; variables: Record<string, Record<string, number>>; self: Record<string, string[]>
  /** The events held by one who directs a scene, each by its holder's id and its own, as Foundry keeps a behavior disabled. */
  held?: string[]
}
