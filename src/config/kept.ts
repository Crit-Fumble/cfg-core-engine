import type { TableKept } from '../types/kept.ts'

export const NOTHING_KEPT: TableKept = { characters: {}, creatures: {}, things: {}, log: [] }

/** How many lines of chat and game log a table keeps. */
export const KEPT_LINES = 200
