/**
 * The world's places and the players in them, as the world service and its creatures share them:
 * one level of a scene, with the geometry steps on it are judged by and its exits, and where in it
 * a character stands. The functions here find room on a map for a character to stand, and name a
 * player for a line kept for later.
 */
import { cellsOf } from '../utils/footprint.ts'
import type { RollMode } from '../types/chat.ts'
import type { ChosenAction, MovementAction } from '../types/movement.ts'
import type { Facing, Terrain, Vec } from '../types/grid.ts'
import type { GameMap } from '../types/map/map.ts'
import type { Mode } from '../types/mode.ts'
import type { PartyRole, Who } from '../types/role.ts'
import type { Look, SheetView } from '../types/creation.ts'
import type { ActorView } from '../types/protocol/server.ts'
import type { Role } from '../types/role.ts'
import type { GridRules } from '../types/system/info.ts'
import { ROLE_LABEL } from '../config/roles.ts'
import { nearestFree } from '../utils/grid.ts'
import { isCrowded, isOpen, mapSize } from '../utils/map.ts'
import { directs } from '../utils/roles.ts'
import type { Landing } from '../utils/ways.ts'

/**
 * A level of a scene: the scene shown at that level, the geometry a creature's steps on it are
 * judged by, its exits by cell key and where each leads, and the geometry a player's character
 * walks, which steps into its exits as well.
 */
export type Place = { map: GameMap; terrain: Terrain; exits: Map<string, Landing>; walkable: Terrain }

/**
 * Where a character or a creature stands and the way it faces, how high it is above its level's
 * floor, in feet, the way it moves, and the way it prefers to, if any (utils/height.ts).
 */
export type Body = {
  at: Vec; facing: Facing; elevation: number; action: MovementAction; prefer: ChosenAction | null
  /** Lying where it fell: down, as its game system says (fights.ts); none for one standing. And fallen, down or dead, not only lying down. */
  down?: boolean
  fallen?: boolean
}

/** Whether a body lies down and whether it has fallen, as a view says it: nothing for one standing. */
export const lyingView = ({ down, fallen }: Body): Pick<ActorView, 'down' | 'fallen'> => ({
  ...(down ? { down: true } : {}), ...(fallen ? { fallen: true } : {}),
})

/** A body standing on the floor, walking. */
/**
 * A player's role in a world, by their reach: what they may do there, whichever world they stand in now. What one does to
 * something of another world (its events, its chat, its characters) goes by their role in that world, never their own's.
 */
export const roleIn = (player: Player, world: string): Role => player.reach.get(world) ?? 'player'

export const standing = (at: Vec, facing: Facing): Body => ({ at: { ...at }, facing, elevation: 0, action: 'walk', prefer: null })

/** How high a body is and how it moves, as a view says it: nothing for one walking on the floor. */
export const heightView = ({ elevation, action }: Body): Pick<ActorView, 'elevation' | 'action'> =>
  ({ ...(elevation ? { elevation } : {}), ...(action === 'walk' ? {} : { action }) })

/** A step's timing: when it ends, the squares of movement it costs, and whether it is hurried and could be. */
export type Step = { endsAt: number; cost: number; dashable: boolean; dashed: boolean }

export type Player = {
  /** How the world names this player to everyone: a Player by their character's id, so it is the same each time they come back. */
  id: string
  /** Who identity says this is. Never sent to anyone. */
  who: Who
  /** How they came in: a Player has a character, a Game Master none. */
  mode: Mode
  /** The character a Player plays: its id among their characters, its name and its look. */
  /** How large it stands beside a Medium one (GameSystem movement `drawnScale`), with none for 1. */
  character: { id: string; name: string; look: Look; view?: SheetView; drawn?: number } | null
  /** Their role in the world they are in (`reach`'s for it), worked out again as they go into another. */
  role: Role
  /** The worlds they may be in, by the host's grants, and their role in each (PlayTable's shared/utils/platform.ts reachOf). */
  reach: ReadonlyMap<string, Role>
  /** The copy of an instanced scene they play in, by its key and name: their party's, or their own solo; none for one who directs. */
  copy: { key: string; name: string } | null
  /** The party they play with, by id and name, whose party chat they see wherever they are; none for one solo or directing. */
  party: { id: string; name: string; role: PartyRole } | null
  /** The level of a scene the player is on. */
  place: Place
  /** Where the player's character stands and faces; null for a Game Master, who has none. */
  body: Body | null
  /** The character in play as the game system keeps it: how it moves, and what it may do. The world never looks inside. */
  state: unknown
  /** The verb the player has selected for each of the system's costs, by the cost's id (world/verbs.ts). */
  selected: Record<string, string>
  /** The creature or character the player's verbs are taken on, by its id, or null for none. */
  target: string | null
  /** Its targets after the first (verbs.ts Fighter). */
  others?: string[]
  /** The last `verbs` sent to the player, so it is sent again only when it changes. */
  verbsSent: string
  /** The step the character is taking, or took last: when it ends by the world's clock, and how it is timed. */
  step: Step
  /** The last `pace` sent to the player, so it is sent again only when it changes. */
  paceSent: string
  /** When the player last spoke, oldest first, for the limit on how often they may. */
  spokeAt: number[]
  /** The creature the player plays now, by its id, or null. */
  controlling: string | null
  /** The creature the player's character rides (owner, 2026-11-30; mounts.ts), by its id, or null. */
  mount: string | null
  /** How the player takes the reactions of whatever they drive: asked each time, or by themselves (reactions.ts). */
  reactions: 'ask' | 'auto'
  /** How the player makes their character's choices, as they said, by the choice's id (prompts.ts), kept with the table. */
  choices: Record<string, 'ask' | 'always'>
  /** The roll mode the rules' rolls for what the player drives are made in, as their browser keeps it (Foundry's `core.rollMode`). */
  rollMode: RollMode
  /**
   * Whether the player is away: their character stays on its map, as a Foundry token does, for
   * creatures to find and a fight to hold, until they come back. A Game Master is never away.
   */
  away: boolean
  /** While they are away, the one directing the scene who plays their character for them, by id; null for nobody. */
  driver: string | null
  /**
   * On a map travelers cross, the group's token their character rides in (riding.ts), by its Group actor's id and name; null
   * for one walking its own token there, `alone` while it chose to, until it leaves that map.
   */
  riding: { id: string; name: string } | null
  alone: boolean
  /** Away from the road in an encounter on the way (roads.ts), the hex it left, to go back to; null for one on no such encounter. */
  road: Landing | null
}

/** How many of a cell's places the characters and creatures standing in it take. */
type Occupancy = (at: Vec) => number

/** A player's character as everyone on its map sees it. */
export const playerView = (player: Player, body: Body, places = 1): ActorView =>
  ({
    id: player.id, x: body.at.x, y: body.at.y, facing: body.facing, ...heightView(body), ...lyingView(body),
    ...(player.character ? { look: player.character.look } : {}), ...(places === 1 ? {} : { places }),
    ...(player.character?.drawn ? { drawn: player.character.drawn } : {}),
    ...(player.riding ? { group: { ...player.riding } } : {}), ...(player.mount ? { mount: player.mount } : {}),
  })

/** Where a character taking `own` of a square's places arriving on a map is put: its spawn, or the nearest cell to it that is not crowded. */
export function arrival({ map, terrain }: Place, grid: GridRules, occupants: Occupancy, own = 1): Vec {
  const room = (at: Vec): boolean => !isCrowded(map, grid, at, occupants(at), own)
  return { ...(nearestFree(terrain, map.spawn, room) ?? map.spawn) }
}

/**
 * The open square with room nearest to one that is not open, ring by ring outward and the squares of a ring from north-west to
 * south-east; for a space `size` squares across, its north-west square where each of its squares is open with room; the spawn
 * if there is none.
 */
export function nearestOpen({ map }: Place, from: Vec, grid: GridRules, occupants: Occupancy, own = 1, size = 1): Vec {
  const { width, height } = mapSize(map)
  const fits = (at: Vec): boolean => cellsOf({ at, size }).every(cell => isOpen(map, cell) && !isCrowded(map, grid, cell, occupants(cell), own))
  for (let ring = 1; ring < Math.max(width, height); ring++) {
    for (let y = from.y - ring; y <= from.y + ring; y++) {
      for (let x = from.x - ring; x <= from.x + ring; x++) {
        if (Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) === ring && fits({ x, y })) return { x, y }
      }
    }
  }
  return { ...map.spawn }
}

/** Where one going to a square lands: on it if it is open and has room, or else on the nearest square that does. */
export function landOn(place: Place, at: Vec, grid: GridRules, occupants: Occupancy, own = 1): Vec {
  const fits = isOpen(place.map, at) && !isCrowded(place.map, grid, at, occupants(at), own)
  return fits ? { ...at } : nearestOpen(place, at, grid, occupants, own)
}

/** What a line kept for later calls a player: their character, with the role of one who directs; or their name and role, or their role. */
export function keptName({ character, role, who }: Player): string {
  if (!character) return who.name ? `${who.name} (${ROLE_LABEL[role]})` : ROLE_LABEL[role]
  return directs(role) ? `${character.name} (${ROLE_LABEL[role]})` : character.name
}
