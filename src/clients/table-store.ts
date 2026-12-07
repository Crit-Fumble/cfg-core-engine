/**
 * What the shared play and each build table keep (world/kept.ts; utils/table-ids.ts), as a JSON file in the
 * server's data folder (`tables/shared.json`, `tables/<build table>.json`), so play lasts across restarts; with no data
 * folder it lasts until the server stops. A file that is not readable as what play keeps is never written over: its
 * play does not open until someone mends it. Files kept by the party and solo tables before play was shared are not
 * read (owner, 2026-11-29: start fresh).
 */
import { TEMPLATE_KINDS } from '../config/templates.ts'
import { MOVEMENT_ACTIONS } from '../config/movement.ts'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { isFacing } from '../utils/facing.ts'
import { isBuildTable, SHARED_PLAY, TABLE_ID_SHAPE } from '../utils/table-ids.ts'
import { NOTHING_KEPT } from '../config/kept.ts'
import type { TableKept } from '../types/kept.ts'

export class TableStoreError extends Error {}

const where = z.object({
  world: z.string(), scene: z.string(), level: z.number().int(), at: z.object({ x: z.number().int(), y: z.number().int() }), facing: z.custom(isFacing),
  elevation: z.number().optional(), action: z.enum(MOVEMENT_ACTIONS).optional(),
})
const selected = z.record(z.string(), z.string())
const member = z.object({ id: z.string(), initiative: z.number(), bonus: z.number(), surprised: z.boolean(), rolled: z.number().optional() })
const fight = z.object({
  world: z.string(), scene: z.string(), level: z.number().int(), round: z.number().int(), turn: z.number().int(),
  members: z.array(member), waiting: z.array(z.object({ id: z.string(), surprised: z.boolean() })), msLeft: z.number().nullable(), moved: z.number(),
  byHand: z.literal(true).optional(),
})
/** A roll as the game log shows it (types/protocol/server.ts RollView). */
const roll = z.object({ label: z.string(), formula: z.string(), faces: z.array(z.number()), total: z.number() }).passthrough()
const line = z.object({
  world: z.string(), scene: z.string(), level: z.number().int(),
  message: z.object({ t: z.enum(['log', 'said']), id: z.string(), name: z.string().optional(), text: z.string() }).passthrough(),
})
const fileShape = z.object({
  characters: z.record(z.string(), z.object({
    state: z.unknown(), sheet: z.string().optional(), where: where.nullable(), selected: selected.optional(), target: z.string().nullable().optional(),
    others: z.array(z.string()).optional(), reactions: z.literal('auto').optional(), choices: z.record(z.string(), z.enum(['ask', 'always'])).optional(),
  })),
  creatures: z.record(z.string(), z.union([
    z.object({ gone: z.literal(true) }),
    z.object({
      state: z.unknown(), where, disposition: z.string().nullable(), leader: z.string().optional(), selected: selected.optional(),
      placed: z.object({ x: z.number(), y: z.number(), facing: z.custom(isFacing) }).optional(),
    }),
  ])),
  things: z.record(z.string(), z.record(z.string(), z.string().nullable())),
  log: z.array(line),
  fights: z.array(fight).optional(),
  hidden: z.record(z.string(), z.number()).optional(),
  explored: z.record(z.string(), z.record(z.string(), z.string())).optional(),
  exposed: z.record(z.string(), z.record(z.string(), z.number())).optional(),
  times: z.record(z.string(), z.number()).optional(),
  templates: z.record(z.string(), z.array(z.object({
    id: z.string(), t: z.enum(TEMPLATE_KINDS), x: z.number(), y: z.number(), distance: z.number(), direction: z.number(), author: z.string(),
  }))).optional(),
  improvised: z.array(z.object({
    id: z.string(), by: z.string(), text: z.string(), world: z.string(), scene: z.string(), level: z.number().int(), rolls: z.array(roll).optional(),
  })).optional(),
  chat: z.array(z.object({
    _id: z.string(), author: z.string(), speaker: z.object({ alias: z.string() }), style: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    content: z.string(), flavor: z.string().optional(), rolls: z.array(roll).optional(), whisper: z.array(z.string()), blind: z.boolean(),
    timestamp: z.number(), to: z.array(z.string()).optional(), world: z.string(), scene: z.string(), level: z.number().int(),
    gm: z.literal(true).optional(),
    party: z.object({ id: z.string(), name: z.string() }).optional(),
  })).optional(),
  events: z.object({
    // Each world's (owner, 2026-11-29); flags kept for the whole table before are not read.
    flags: z.record(z.string(), z.unknown()).transform(byWorld(z.boolean())),
    variables: z.record(z.string(), z.unknown()).transform(byWorld(z.number())),
    self: z.record(z.string(), z.array(z.string())),
    held: z.array(z.string()).optional(),
  }).optional(),
})

/** Each world's values, by the world's id: an entry that is not a world's (a flag kept for the whole table before) is left out. */
function byWorld<T>(value: z.ZodType<T>) {
  const each = z.record(z.string(), value)
  return (read: Record<string, unknown>): Record<string, Record<string, T>> =>
    Object.fromEntries(Object.entries(read).flatMap(([world, values]) => {
      const parsed = each.safeParse(values)
      return parsed.success ? [[world, parsed.data]] : []
    }))
}

export class TableStore {
  readonly #dir: string | null
  /** With no data folder, each table's as it was last written, by its id. */
  readonly #held = new Map<string, string>()

  constructor(dir: string | null) {
    this.#dir = dir
  }

  /** What a table kept, by its id: nothing yet for a table never played at. Throws for a file that is not a table's. */
  read(table: string): TableKept {
    const text = this.#dir ? this.#readFile(table) : this.#held.get(this.#checked(table))
    if (text === undefined) return NOTHING_KEPT
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      throw new TableStoreError(`What table ${table} kept is not readable JSON.`)
    }
    const parsed = fileShape.safeParse(json)
    if (!parsed.success) throw new TableStoreError(`What table ${table} kept is not a table's.`)
    return parsed.data as TableKept
  }

  /** Keeps what a table keeps now, as JSON either way, so what is read back is the same. */
  write(table: string, kept: TableKept): void {
    const text = `${JSON.stringify(kept)}\n`
    if (!this.#dir) return void this.#held.set(this.#checked(table), text)
    mkdirSync(this.#dir, { recursive: true })
    const file = this.#fileOf(table)
    // Written beside the file and renamed over it, so a crash mid-write never leaves half a file.
    writeFileSync(`${file}.next`, text)
    renameSync(`${file}.next`, file)
  }

  #readFile(table: string): string | undefined {
    const file = this.#fileOf(table)
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined
  }

  /** A table's file: its id is checked against the shape of one first, so it names a file in the folder and nothing else. */
  #fileOf(table: string): string {
    return join(this.#dir!, `${this.#checked(table)}.json`)
  }

  #checked(table: string): string {
    if (table !== SHARED_PLAY && !(TABLE_ID_SHAPE.test(table) && isBuildTable(table))) {
      throw new TableStoreError(`${JSON.stringify(table.slice(0, 80))} is not a play that is kept.`)
    }
    return table
  }
}
