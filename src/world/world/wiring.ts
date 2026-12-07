/**
 * What the world (world.ts) hands its parts to make its services with (happenings.ts, fighting.ts, moving.ts, talking.ts,
 * maps.ts): the world itself, what it was made with and what its table kept, and what its services share.
 */
import type { Rng } from '../../types/dice.ts'
import type { Vec } from '../../types/grid.ts'
import type { TableKept } from '../../types/kept.ts'
import type { ServerMessage } from '../../types/protocol/server.ts'
import type { Logged } from '../../types/system/actions.ts'
import type { GameSystem } from '../../types/system/system.ts'
import type { Journeys } from '../journeys.ts'
import type { Place, Player } from '../places.ts'
import type { Presence } from '../presence.ts'
import type { Fighter } from '../verbs.ts'
import type { Zones } from '../zones.ts'
import type { World, WorldOptions } from './world.ts'

export type Wiring = {
  world: World
  options: WorldOptions
  kept: TableKept
  system: GameSystem
  rng: Rng
  now(): number
  /** Sends a player a message, passed through what their character sees (vision.ts). */
  send(playerId: string, message: ServerMessage): void
  players(): IterableIterator<Player>
  player(id: string): Player | undefined
  others(place: Place, at: Vec, except: unknown): number
  placesOf(state: unknown, place: Place): number
  placeAt(world: string, scene: string, level: number): Place | undefined
  sendPace(player: Player): void
  /** Sends a fighter's pace to whoever drives it: its player, or the one driving a creature. */
  paceOf(fighter: Fighter): void
  sendZone(playerId: string): void
  log(player: Player, line: Logged): void
  tellOthers(player: Player, message: ServerMessage, also?: string | null): void
  /** What else a player is shown as their zone is sent (World.zoneShown). */
  zoneShown(player: Player): void
  /** The parts of the world only it holds. */
  presence(): Presence
  journeys(): Journeys
  zones(): Zones
  /** What the world did to a character or a creature, told in the game log, and what follows from it (World.#befall). */
  befall(fighter: Fighter | null, lines: readonly Logged[]): void
}
