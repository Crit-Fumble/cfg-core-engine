/**
 * The six scales a map can be drawn at (constants/scale.ts). Every map names one; a cell is a
 * square at the three smaller scales and a hex at the three larger.
 */
export type ScaleId = 'personal' | 'super' | 'mega' | 'provincial' | 'national' | 'continental'

/**
 * A scene's grid, as Foundry's Scene keeps one (owner, 2026-11-29: a map at any scale and of any grid): its cells' shape,
 * square or hex (hexes pointing north and south), and the distance across one in its units, feet or miles.
 */
export type SceneGrid = { type: 'square' | 'hex'; distance: number; units: 'ft' | 'mi' }

/** A grid a game system offers a builder, by a name of its own (5e: the six scales). */
export type GridPreset = { id: string; label: string; grid: SceneGrid; use: string | null }

export type Scale = {
  id: ScaleId
  label: string
  grid: 'square' | 'hex'
  /** The distance across one cell: a square's side, or a hex from flat side to flat side. */
  feetPerCell: number
  /** That distance as a player reads it. */
  cellLabel: string
  /** What is played at this scale, where that is settled. */
  use: string | null
}
