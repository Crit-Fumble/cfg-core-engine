import type { Vec } from './grid.ts'

/**
 * A creature's space: its north-west square and how many squares across. Squeezed into an opening (`takenOn`), the squares
 * it takes up are fewer: `width` across and `height` down, where either is less than its size.
 */
export type Space = { at: Vec; size: number; width?: number; height?: number }
