/** A scene as its files keep it on disk, in the shapes of Foundry's documents, before it is read into a GameMap (map.ts). */
import type { TokenStyle } from '../token.ts'
import type { GameEvent } from '../events.ts'
import type { CreatureDef, CreatureKind } from '../creature.ts'
import type { Vec } from '../grid.ts'
import type {
  Floor, GameMap, HeldItem, Interaction, LightLevel, Placed, PlacedLight, PlacedSound, Region, RoadEncounters, SceneTexture, SceneTile,
  StartScene, Surface, Thing, Way,
} from './map.ts'

/** A light as a scene's file keeps it, Foundry's AmbientLight document in squares: `x` and `y` its middle, its reach under `config`. */
export type LightFile = {
  _id: string; x: number; y: number; rotation?: number; walls?: boolean; hidden?: boolean; config: { bright: number; dim: number; angle?: number }
}

/** A sound as a scene's file keeps it, Foundry's AmbientSound in squares: `x` and `y` its middle; it loops (`repeat`). */
export type SoundFile = Omit<PlacedSound, 'id'> & { _id: string; repeat?: boolean }

/** A Tile as a scene's file keeps it, Foundry's TileDocument in squares: its picture or model as `texture.src`, standing under PlayTable's flags. */
export type TileFile = {
  _id: string; texture: SceneTexture; x: number; y: number; width: number; height: number
  rotation?: number; alpha?: number; hidden?: boolean; elevation?: number; flags?: { playtable: { standing?: boolean } }
}

/**
 * A creature as a scene's file keeps it (owner, 2026-11-28), a Foundry Token document: its id, name and square, its
 * Actor (`actorId`, an unlinked copy, `actorLink` false), its turn in degrees as Foundry turns one (0 toward the south,
 * clockwise), how it stands toward the players by
 * Foundry's numbers, and what it holds apart from its Actor in `delta` (its Speeds). PlayTable's own extras are under
 * `flags.playtable`: its events and whether it is for hire; the pack Actor its Actor came from, so it is read where the
 * world's copy is not kept; and, for one with no Actor to read, its kind and stat block.
 */
export type TokenFile = {
  _id: string; name: string; actorId: string | null; actorLink?: false; x: number; y: number; rotation: number; disposition?: number
  hidden?: boolean
  /** How wide and deep it is drawn in Foundry, in squares, written by its size and not read: in play its stat block's size decides (owner, 2026-11-28). */
  width?: number; height?: number
  /** A prop's picture or model in place of its kind's art, and its size against its kind's, as Foundry's token texture. */
  texture?: { src?: string; scaleX?: number; scaleY?: number }
  /** Foundry's Dynamic Token Ring (types/token.ts). */
  ring?: TokenStyle['ring']
  delta?: { system: { attributes: { movement: Partial<Record<'walk' | 'climb' | 'swim' | 'fly' | 'burrow', number>> } } }
  /**
   * PlayTable's own: a creature's events, being for hire, the pack Actor it came from, and with no Actor to read its kind and stat
   * block; a prop's tile, which says it is a prop's (PlayTable's utils/props.ts), and what it has apart from its Actor.
   */
  flags?: {
    playtable: {
      events?: GameEvent[]; hireable?: boolean; rideable?: boolean; trained?: boolean; figure?: 'model'; source?: string; kind?: CreatureKind
      statBlock?: string
      tile?: string; interactions?: Interaction[]; standing?: boolean; container?: boolean; items?: HeldItem[]; hoard?: string[]
    } & Surface
  }
}

/** A level other than the ground as a scene's file holds it: with no ground of its own, it has the ground level's. */
export type LevelFile = Pick<Floor, 'level' | 'height' | 'rows'> & {
  ground?: string; things?: Thing[]; creatures?: CreatureDef[]; tokens?: TokenFile[]; light?: LightLevel; lights?: (PlacedLight | LightFile)[]
  sounds?: (PlacedSound | SoundFile)[]; background?: SceneTexture
  /** Its Tiles, as the builder sends them; a file keeps them as Foundry's `tiles`. */
  sceneTiles?: SceneTile[]; tiles?: TileFile[]
}

/**
 * A scene as its file holds it, and as the builder sends it to be saved. The ground level is the
 * file's own `ground`, `rows`, `things` and `creatures`, 10 feet tall unless it says otherwise, and
 * the other levels are in `levels`. A legend entry may be one tile id alone, a way on the ground
 * need not say its level, and a scene that is not a Starting Scene need not say so.
 */
export type MapFile = Pick<GameMap, 'id' | 'name' | 'grid' | 'at' | 'ground' | 'rows'> & {
  /** The scene's spawn, on the ground level unless it says another. */
  spawn: Vec & { level?: number }
  legend: Record<string, string | (string | Placed)[]>
  start?: StartScene
  height?: number
  things?: Thing[]
  /** Its creatures, as the builder sends them; a file keeps them as `tokens`. */
  creatures?: CreatureDef[]
  tokens?: TokenFile[]
  /** The ground level's light where none shines, Bright Light unless it says otherwise, and its lights: the builder's, or a file's. */
  light?: LightLevel
  lights?: (PlacedLight | LightFile)[]
  sounds?: (PlacedSound | SoundFile)[]
  /** The scene's music, one loop by its path as an ambient sound's (owner, 2026-11-27: Foundry's playlist, RPG Maker's map music). */
  music?: string
  /** Whether each party and each solo player plays a copy of its own (owner, 2026-11-29); kept under `flags.playtable`. */
  instance?: boolean
  /** On a map travelers cross, the Rollable Tables its encounters on the way roll on; kept under `flags.playtable`. */
  encounters?: RoadEncounters
  /** The folder of the Scenes directory it is in, by id; none, or null, for none. */
  folder?: string | null
  /** Where it is placed among the scenes of its folder, as Foundry's Scene `sort`; none for 0. */
  sort?: number
  /** The ground level's background, and its Tiles, as the builder sends them and as the file keeps them. */
  background?: SceneTexture
  sceneTiles?: SceneTile[]
  tiles?: TileFile[]
  levels?: LevelFile[]
  ways?: Way[]
  regions?: (Region | RegionFile)[]
  events?: GameEvent[]
}

/** A region as a scene's file keeps it, Foundry's RegionDocument in squares: its box one rectangle, PlayTable's own under its flags. */
export type RegionFile = {
  _id: string; name: string; shapes: [{ type: 'rectangle'; x: number; y: number; width: number; height: number }]
  flags: { playtable: Pick<Region, 'level' | 'hazard'> & { events?: GameEvent[] } }
}
