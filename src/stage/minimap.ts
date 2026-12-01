/**
 * The minimap: the whole map from straight above, with a dot for every character and a line
 * from the player's own showing which way the camera faces.
 */
import { SQUARE_PLACES } from '../constants/map.ts'
import { clutterAt, isOpen, mapSize, tilesAt } from '../utils/map.ts'
import type { GameMap } from '../models/map.ts'
import type { Vec } from '../models/grid.ts'

export type Minimap = {
  /**
   * Redraws the minimap. `others` are the other players' characters, and `creatures` those no player
   * plays; `sight`, what the player sees (protocol `sight`), fogs what they have not explored and shades what they do not see now.
   */
  draw(picture: { self: Vec | null; others: readonly Vec[]; creatures: readonly Vec[]; heading: number; sight: string | null }): void
}

const FLOOR = '#3b4252'
const ROUGH = '#77664d'
const BLOCKED = '#8b95a9'
const NOWHERE = '#000000'
const OTHER = '#6fb3d9'
const CREATURE = '#d98fd9'
const SELF = '#e0b057'
/** How each kind of square is fogged: unexplored black, explored but not seen now shaded; seen, not at all. */
const FOG: Readonly<Record<string, string | undefined>> = { '0': NOWHERE, '1': 'rgba(0, 0, 0, 0.55)' }
/** The widest the minimap is drawn, in CSS pixels, on a narrow window and on a wide one; a cell is as many whole pixels as fit. */
const WIDEST = { narrow: 96, wide: 176 }
const WIDE_WINDOW = '(min-width: 56rem)'
const HEADING_CELLS = 3

/**
 * A cell's color: the topmost of its tiles that has one, things counted only once they take half
 * its places, or else whether anything in it blocks or slows.
 */
function colorAt(map: GameMap, at: Vec): string {
  const tiles = tilesAt(map, at)
  if (!tiles) return NOWHERE
  const shown = clutterAt(map, at) >= SQUARE_PLACES / 2 ? tiles : tiles.filter(tile => tile.places === undefined)
  const colored = shown.findLast(tile => tile.color !== undefined)?.color
  return colored ?? (!isOpen(map, at) ? BLOCKED : shown.some(tile => tile.terrain !== undefined) ? ROUGH : FLOOR)
}

export function createMinimap(canvas: HTMLCanvasElement, map: GameMap): Minimap {
  const { width, height } = mapSize(map)
  const widest = window.matchMedia(WIDE_WINDOW).matches ? WIDEST.wide : WIDEST.narrow
  const cell = Math.max(1, Math.floor(widest / Math.max(width, height)))
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = width * cell * ratio
  canvas.height = height * cell * ratio
  canvas.style.width = `${width * cell}px`
  canvas.style.height = `${height * cell}px`
  const paint = canvas.getContext('2d')
  if (!paint) throw new Error('this browser cannot paint the minimap')

  // The ground never changes, so it is painted once and copied under the dots each time.
  const ground = document.createElement('canvas')
  ground.width = width
  ground.height = height
  const groundPaint = ground.getContext('2d')
  if (!groundPaint) throw new Error('this browser cannot paint the minimap')
  // On hexes, every odd row lies half a cell east, as the stage draws them (cells.ts).
  const east = (row: number): number => (map.grid.type === 'hex' && row % 2 === 1 ? 0.5 : 0)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      groundPaint.fillStyle = colorAt(map, { x, y })
      groundPaint.fillRect(x + east(y), y, 1, 1)
    }
  }

  function dot(at: Vec, color: string): void {
    paint!.fillStyle = color
    paint!.beginPath()
    paint!.arc(at.x + 0.5 + east(at.y), at.y + 0.5, 0.6, 0, 2 * Math.PI)
    paint!.fill()
  }

  return {
    draw({ self, others, creatures, heading, sight }) {
      paint.setTransform(cell * ratio, 0, 0, cell * ratio, 0, 0)
      paint.imageSmoothingEnabled = false
      paint.drawImage(ground, 0, 0)
      for (let index = 0; sight && index < width * height; index++) {
        const shade = FOG[sight[index] ?? '0']
        if (!shade) continue
        paint.fillStyle = shade
        paint.fillRect((index % width) + east(Math.floor(index / width)), Math.floor(index / width), 1, 1)
      }
      for (const creature of creatures) dot(creature, CREATURE)
      for (const other of others) dot(other, OTHER)
      if (!self) return
      paint.strokeStyle = SELF
      paint.lineWidth = 0.3
      paint.beginPath()
      const middle = { x: self.x + 0.5 + east(self.y), y: self.y + 0.5 }
      paint.moveTo(middle.x, middle.y)
      paint.lineTo(middle.x + Math.sin(heading) * HEADING_CELLS, middle.y - Math.cos(heading) * HEADING_CELLS)
      paint.stroke()
      dot(self, SELF)
    },
  }
}

/** A map's level drawn small from straight above, as the minimap draws its ground, for the Scenes directory: a picture's address. */
export function thumbnailOf(map: GameMap): string {
  const { width, height } = mapSize(map)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const paint = canvas.getContext('2d')
  if (!paint) return ''
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      paint.fillStyle = colorAt(map, { x, y })
      paint.fillRect(x, y, 1, 1)
    }
  }
  return canvas.toDataURL('image/png')
}
