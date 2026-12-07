/**
 * Measured templates on the table's levels, as Foundry's Measurement Controls place them
 * (types/templates.ts): anyone placing one, the one who placed it or one who directs the scene
 * taking it away, and a Game Master clearing a scene's, as Foundry's Clear Templates. Everyone on a level
 * is told its templates as they change and as they come to it; its table keeps them. An area verb is
 * aimed at the newest template its taker's player placed on the level (fights.ts).
 */
import type { Vec } from '../types/grid.ts'
import type { ServerMessage } from '../types/protocol/server.ts'
import type { MeasuredTemplate, TemplatePlaced } from '../types/templates.ts'
import { floorKey, mapSize, sceneKey } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import { FEET_PER_SQUARE } from '../utils/templates.ts'
import type { Place, Player } from './places.ts'

/** The farthest a template reaches, in feet. */
const MOST_FEET = 500
/** The most templates a level holds; one who directs the scene clears them, or each who placed one takes theirs away. */
export const MOST_ON_LEVEL = 100

export type TemplateHost = {
  tellLevel(place: Place, message: ServerMessage): void; tell(player: Player, message: ServerMessage): void
  /** Everyone on any level of a scene. */
  onScene(world: string, scene: string): Iterable<Player>
}

/** The square an area verb is aimed at by a template: a circle's middle, the far end of a cone or a ray, a rectangle's middle. */
export function templatePoint(template: MeasuredTemplate | null): Vec | null {
  if (!template) return null
  const reach = template.t === 'circle' ? 0 : template.distance / FEET_PER_SQUARE / (template.t === 'rect' ? 2 : 1)
  const turn = (template.direction * Math.PI) / 180
  return { x: Math.floor(template.x + reach * Math.cos(turn)), y: Math.floor(template.y + reach * Math.sin(turn)) }
}

export class Templates {
  readonly #host: TemplateHost
  /** By each level's floorKey, in the order placed. */
  readonly #byLevel = new Map<string, MeasuredTemplate[]>()
  #count = 0

  constructor(host: TemplateHost, kept: Readonly<Record<string, MeasuredTemplate[]>> = {}) {
    this.#host = host
    for (const [level, templates] of Object.entries(kept)) this.#byLevel.set(level, templates.map(template => ({ ...template })))
    this.#count = Math.max(0, ...[...this.#byLevel.values()].flat().map(template => Number(template.id.replace(/^template-/, '')) || 0))
  }

  /** A player places a template on the level they are on, starting on it and reaching at most 500 feet, while the level has room. */
  place(player: Player, placed: TemplatePlaced): void {
    const { width, height } = mapSize(player.place.map)
    if (placed.x < 0 || placed.y < 0 || placed.x > width || placed.y > height) return
    const distance = Math.min(MOST_FEET, Math.max(FEET_PER_SQUARE, Math.round(placed.distance / FEET_PER_SQUARE) * FEET_PER_SQUARE))
    const list = this.#levelOf(player.place)
    if (list.length >= MOST_ON_LEVEL) return this.#host.tell(player, { t: 'notice', text: 'This level holds as many templates as it may.' })
    const template = { ...placed, distance, direction: ((placed.direction % 360) + 360) % 360, id: `template-${++this.#count}`, author: player.id }
    list.push(template)
    this.#tell(player.place)
  }

  /** The one who placed a template, or one who directs the scene, takes it away. */
  remove(player: Player, id: string): void {
    const list = this.#levelOf(player.place)
    const at = list.findIndex(each => each.id === id && (each.author === player.id || directs(player.role)))
    if (at < 0) return
    list.splice(at, 1)
    this.#tell(player.place)
  }

  /** Every template on the scene a Game Master is on taken away, on all its levels, as Foundry's Clear Templates. */
  clear(player: Player): void {
    const { world, id } = player.place.map
    const prefix = `${sceneKey(world, id)}@`
    for (const key of [...this.#byLevel.keys()]) if (key.startsWith(prefix)) this.#byLevel.delete(key)
    for (const each of this.#host.onScene(world, id)) this.show(each)
  }

  /** Tells a player the templates on the level they come to. */
  show(player: Player): void {
    this.#host.tell(player, { t: 'templates', templates: this.#levelOf(player.place) })
  }

  /** The newest template a player placed on a level, which an area verb is aimed at; null for none. */
  newestOf(playerId: string, place: Place): MeasuredTemplate | null {
    return this.#levelOf(place).findLast(each => each.author === playerId) ?? null
  }

  keep(): Record<string, MeasuredTemplate[]> {
    return Object.fromEntries([...this.#byLevel].filter(([, list]) => list.length))
  }

  #levelOf(place: Place): MeasuredTemplate[] {
    const key = floorKey(place.map.world, place.map.id, place.map.level)
    const list = this.#byLevel.get(key) ?? []
    this.#byLevel.set(key, list)
    return list
  }

  #tell(place: Place): void {
    this.#host.tellLevel(place, { t: 'templates', templates: this.#levelOf(place) })
  }
}
