/**
 * What play keeps between sessions and restarts (owner, 2026-11-27; the shared play and each build table, tables-play.ts),
 * so everyone may leave it and pick up where they left off, as at a Foundry table: its characters, on the map whether their
 * players are there or not, and its creatures, each with its state and where it stands; the things
 * changed on its maps; its fights, whole, to wait for everyone to come back; who hides; the improvised
 * actions waiting for a Game Master; what each character explored, and how long each has spent on a
 * hazard; its game time; and its last lines of chat and game log. The world makes it (World.keep) and is made again from it (WorldOptions.kept); a game keeps
 * it where it likes (PlayTable on disk). States are the game system's, kept as they are.
 */
import type { Facing, Vec } from '../models/grid.ts'
import type { KeptEvents } from '../models/events.ts'
import type { MeasuredTemplate } from '../models/templates.ts'
import type { MovementAction } from '../models/movement.ts'
import type { LogMessage, RollView, SaidMessage, ServerMessage } from '../models/protocol.ts'
import type { KeptThings } from './things.ts'

/** Where on which level of which scene one stands, the way it faces, and how high it is and the way it moves there, if not walking on the floor. */
export type KeptWhere = { world: string; scene: string; level: number; at: Vec; facing: Facing; elevation?: number; action?: MovementAction }

/**
 * A character as its table keeps it, by its id: its state, the mark of the sheet the state was made
 * from, where it stands (null for one never on a map), the verbs selected for it, its targets, and
 * whether its player takes its reactions by themselves, which it does while they are away.
 */
export type KeptCharacter = {
  state: unknown; sheet?: string; where: KeptWhere | null; selected?: Record<string, string>; target?: string | null; others?: string[]
  reactions?: 'auto'; choices?: Record<string, 'ask' | 'always'>
}

/**
 * A creature as its table keeps it, by its id: its state, where it stands, how it stands toward the
 * party, the character it follows, by its id, the verbs selected for it, and where its map put it
 * then, so one the map moves or turns later stands as the map says; or gone, dead or sent away.
 */
export type KeptCreature =
  | {
    state: unknown; where: KeptWhere; disposition: string | null; leader?: string; selected?: Record<string, string>
    placed?: { x: number; y: number; facing: Facing }
    /** Hidden by a Game Master, or shown again though its map hides it, as play left it. */
    hidden?: boolean
  }
  | { gone: true }

/**
 * A fight as its table keeps it (world/encounters.ts): on which level, its round, those in
 * it in order with their Initiatives, whose turn it is, those waiting to join, and the time left on
 * that turn (null for no timer) and the movement it has spent.
 */
export type KeptFight = {
  world: string; scene: string; level: number; round: number; turn: number
  members: { id: string; initiative: number; bonus: number; surprised: boolean; rolled?: number }[]
  waiting: { id: string; surprised: boolean }[]
  msLeft: number | null
  moved: number
  /** Begun by hand by one who directs the scene (encounters.ts). */
  byHand?: true
}

/** An improvised action waiting for one who directs the scene: who tried it, in what words, and where. */
export type KeptImprovised = { id: string; by: string; text: string; world: string; scene: string; level: number; rolls?: RollView[] }

/** Where one stands on a level of a scene, as its table keeps it. */
export const whereOf = (
  map: { world: string; id: string; level: number },
  body: { at: Vec; facing: Facing; elevation: number; action: MovementAction },
): KeptWhere => ({
  world: map.world, scene: map.id, level: map.level, at: { ...body.at }, facing: body.facing,
  ...(body.elevation ? { elevation: body.elevation } : {}), ...(body.action === 'walk' ? {} : { action: body.action }),
})

/** A line of chat or game log, on a level of a scene, named as it was when it was said. */
export type KeptLine = { world: string; scene: string; level: number; message: LogMessage | SaidMessage }

export type TableKept = {
  characters: Record<string, KeptCharacter>
  creatures: Record<string, KeptCreature>
  /** What became of each thing, by its level's floorKey and its id: another tile or gone, put down in play, what it holds (things.ts). */
  things: Record<string, KeptThings>
  log: KeptLine[]
  fights?: KeptFight[]
  /** Those hiding, by id, with the number a search must reach to find them. */
  hidden?: Record<string, number>
  improvised?: KeptImprovised[]
  chat?: KeptChat[]
  /** What each character has explored of each level it has been on, by its player's id and the level's floorKey (vision.ts). */
  explored?: Record<string, Record<string, string>>
  /** The rounds each character and creature has spent in each region with a hazard, by its id and the region's (areas.ts). */
  exposed?: Record<string, Record<string, number>>
  /** Each world's game time, in seconds, as Foundry's world time (clocks.ts). */
  times?: Record<string, number>
  /** Its events' flags and variables, and each holder's self flags (models/events.ts). */
  events?: KeptEvents
  /** The measured templates placed on each level, by its floorKey (templates.ts). */
  templates?: Record<string, MeasuredTemplate[]>
}

/**
 * A chat message as its table keeps it, in the shape of Foundry's ChatMessage document: its id, its author and those it is
 * whispered to by member (Foundry's users), its speaker's name, its style (CHAT_MESSAGE_STYLES: OOC 1, IC 2, EMOTE 3, 0 for a
 * roll), its content and flavor, its rolls, whether it is blind, and when; and, PlayTable's own, the names it was whispered to,
 * the level it was said on, and whether it is whispered to those who direct a scene.
 */
export type KeptChat = {
  _id: string; author: string; speaker: { alias: string }; style: 0 | 1 | 2 | 3; content: string; flavor?: string; rolls?: RollView[]
  whisper: string[]; blind: boolean; timestamp: number; to?: string[]; world: string; scene: string; level: number
  /** Whispered to those who direct a scene, whoever they are when they look, as Foundry whispers to every GM user. */
  gm?: true
  /** Said to a party (owner, 2026-11-29): its members see it wherever they are, by the party's id and name. */
  party?: { id: string; name: string }
  /** A rollable table's draw card, by the table's id, as Foundry flags one `core.RollTable`. */
  table?: string
}

export const NOTHING_KEPT: TableKept = { characters: {}, creatures: {}, things: {}, log: [] }

/** How many lines of chat and game log a table keeps. */
export const KEPT_LINES = 200

/**
 * The lines a table keeps: the newest, at most KEPT_LINES, those of chat and game log only, each
 * with the name of whoever it tells of, by `nameOf`, as one who reads it later may not know them.
 */
export class History {
  #lines: KeptLine[]
  readonly #nameOf: (id: string) => string | undefined

  constructor(lines: readonly KeptLine[], nameOf: (id: string) => string | undefined) {
    this.#lines = [...lines].slice(-KEPT_LINES)
    this.#nameOf = nameOf
  }

  /** Keeps a message sent to everyone on a level of a scene, if it is a line of chat or game log. */
  remember(where: { world: string; id: string; level: number }, message: ServerMessage): void {
    if (message.t !== 'log' && message.t !== 'said') return
    const name = message.name ?? this.#nameOf(message.id)
    this.#lines.push({ world: where.world, scene: where.id, level: where.level, message: name ? { ...message, name } : message })
    if (this.#lines.length > KEPT_LINES) this.#lines.splice(0, this.#lines.length - KEPT_LINES)
  }

  /** The lines kept on a level of a scene, oldest first. */
  on(where: { world: string; id: string; level: number }): (LogMessage | SaidMessage)[] {
    return this.#lines.filter(line => line.world === where.world && line.scene === where.id && line.level === where.level).map(line => line.message)
  }

  lines(): KeptLine[] {
    return [...this.#lines]
  }

  /** Forgets every line of a world, as a Game Master clears its log. */
  clear(world: string): void {
    this.#lines = this.#lines.filter(line => line.world !== world)
  }
}
