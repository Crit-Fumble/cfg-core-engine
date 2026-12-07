/**
 * What play keeps between sessions and restarts (owner, 2026-11-27; the shared play and each build table, tables-play.ts),
 * so everyone may leave it and pick up where they left off, as at a Foundry table: its characters, on the map whether their
 * players are there or not, and its creatures, each with its state and where it stands; the things
 * changed on its maps; its fights, whole, to wait for everyone to come back; who hides; the improvised
 * actions waiting for a Game Master; what each character explored, and how long each has spent on a
 * hazard; its game time; and its last lines of chat and game log. The world makes it (World.keep) and is made again from it (WorldOptions.kept); a game keeps
 * it where it likes (PlayTable on disk). States are the game system's, kept as they are.
 */
import type { Facing, Vec } from '../types/grid.ts'
import type { MovementAction } from '../types/movement.ts'
import type { LogMessage, SaidMessage, ServerMessage } from '../types/protocol/server.ts'
import type { KeptLine, KeptWhere } from '../types/kept.ts'
import { KEPT_LINES } from '../config/kept.ts'

/** Where one stands on a level of a scene, as its table keeps it. */
export const whereOf = (
  map: { world: string; id: string; level: number },
  body: { at: Vec; facing: Facing; elevation: number; action: MovementAction },
): KeptWhere => ({
  world: map.world, scene: map.id, level: map.level, at: { ...body.at }, facing: body.facing,
  ...(body.elevation ? { elevation: body.elevation } : {}), ...(body.action === 'walk' ? {} : { action: body.action }),
})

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
