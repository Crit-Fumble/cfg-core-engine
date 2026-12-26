/**
 * A scene as content: rows of characters, each standing for one cell, with a legend saying which
 * tiles each character places in its cell. Every cell also has the scene's ground under it.
 * Things, such as a barrel, a table or a tree, are not in a cell's stack: each is placed freely,
 * anywhere on the scene, and counts in the cell it stands in. A tile comes from the catalog
 * (content/tiles.json), which says what it does and how it is drawn. The server reads a scene to
 * judge every step; the browser reads the same scene to draw it.
 *
 * A scene is whole Super Tiles of its world (config/space.ts): the rows are the box round the
 * Super Tiles it holds, a Base Tile to a character, and one on a Super Tile it does not hold is
 * OUTSIDE_SCENE. A scene has levels, each its own rows in the same box: the ground, and any number
 * above and below it. A level builds whichever of the scene's Super Tiles it likes, and the scene
 * holds every Super Tile any of its levels builds. Its ways lead from one level to another, to
 * another scene or to another world. The engine calls one level of a scene a map where it is only
 * the ground being walked on.
 */
import type { GameEvent } from '../events.ts'
import type { CreatureDef } from '../creature.ts'
import type { Vec } from '../grid.ts'
import type { SceneGrid } from '../scale.ts'
import type { Hex, SceneAt } from '../space.ts'
import type { Options } from '../system/info.ts'

/**
 * How a tile is drawn: a model from a Kenney pack, sized one of two ways. Kit pieces that tile
 * with each other keep the kit's own unit (`feetPerUnit`); anything else is drawn `feet` wide,
 * across the longer side of its footprint, and as tall as the model's own proportions make it.
 */
export type TileArt = {
  /** The pack's folder under a game's public kenney/ folder. */
  pack: string
  /** The model's file in the pack's models folder, without .glb. */
  model: string
  feetPerUnit?: number
  feet?: number
  /** How far above the ground it sits, in feet. */
  lift?: number
  /** Each one is turned a quarter at random, the same way every time for its cell, so a row of them does not look stamped out. */
  varies?: boolean
  /** Drawn as a length running on to each neighbor holding the same tile, like a wall or a fence. */
  joins?: boolean
  /** The model a joining tile is drawn with where it runs on to no neighbor. */
  lone?: string
  /** A part of the model moved from where it stands, as a door's leaf or a chest's lid is where it is open. */
  moved?: MovedPart
}

/**
 * A part of a model moved, by the part's name in the file: turned clockwise seen from above, hinged on its east edge; tipped
 * back about where the model has it hang; both in degrees; or raised so many feet.
 */
export type MovedPart = { part: string; turn?: number; tip?: number; raise?: number }

export type Tile = {
  name: string
  /** A thing, placed freely rather than in a cell, taking this many of the square's places; none for something underfoot. */
  places?: number
  /** A thing of it holds Items, as a chest does (owner, 2026-11-29), unless its own window says it does not. */
  container?: boolean
  /** A floor tile covers its cell's ground, under anything else placed there. A cell has one at most. */
  floor?: boolean
  /** Nothing can enter a cell holding a tile that blocks. */
  blocks?: boolean
  /**
   * Solid ground nobody has built in, such as the rock round a dungeon's rooms: it blocks, and
   * nothing is drawn in its cell, not even the ground or the grid, so the built cells stand alone.
   */
  unbuilt?: boolean
  /** What kind of terrain it makes its cell, by name; a game system says what each kind costs to cross. */
  terrain?: string
  /**
   * Whether a creature may climb it, in its cell or from a square beside it, and so hold a height
   * there. A tile that blocks, a wall, may be climbed unless it says it may not.
   */
  climbable?: boolean
  /** Water or another liquid this deep, in feet: deep enough (utils/height.ts), a creature swims in it, down to its depth. */
  liquid?: number
  /** Earth, sand or mud this deep, in feet, that a creature with a Burrow Speed may burrow down into. */
  soil?: number
  /**
   * A chasm this deep, in feet (owner, 2026-11-30): nothing stands at the floor's height in its cell, its floor that far down,
   * and over a level below it opens onto that level instead (utils/height.ts).
   */
  chasm?: number
  /** Its color on the minimap, and wherever it is drawn without art. */
  color?: string
  /**
   * On a map travelers cross, the kind of country it makes its cell, by name, and whether it is a good road there; a game
   * system says how fast a group may go through each (5e's Travel Terrain).
   */
  travel?: { terrain?: string; road?: boolean }
  art?: TileArt
  /** What may be done with each thing of it, and what comes of that, where neither the thing nor its Actor says (utils/thing-uses.ts). */
  interactions?: Interaction[]
  events?: GameEvent[]
  /** The tile this is, standing open: a door's or a chest's. A thing becomes it as it is opened, and it is in no list to place from. */
  openOf?: string
}

/**
 * What a Game Master may set on one placed tile or thing, in place of what its kind of tile says,
 * as Foundry configures one placed tile: whether it may be climbed, and how deep its liquid and its
 * soil are.
 */
export type Surface = Pick<Tile, 'climbable' | 'liquid' | 'soil' | 'chasm'>

/** A tile placed in a cell, turned clockwise by `turn` degrees, and what this one does in place of its kind's. */
export type Placed = { tile: string; turn?: number } & Surface

/**
 * A thing placed freely: its id on its level, its tile, where its middle stands in squares from the
 * scene's north-west corner, its turn clockwise and its size against its kind's, what this one does in
 * place of its kind's, what a character may do with it, and its events (types/events.ts), set off as
 * a character does one of those. A thing loaded without an id is given one (`t<level>-<n>`), kept on save.
 */
export type Thing = {
  id?: string; tile: string; x: number; y: number; turn?: number; scale?: number; interactions?: Interaction[]; events?: GameEvent[]
  /** The world's prop Actor it was placed from (PlayTable's utils/props.ts), and its name as read through it. */
  actorId?: string; name?: string
  /**
   * What it is drawn as in place of its tile's art (owner, 2026-11-28): a picture or a 3D model, as a Tile may be
   * (utils/models.ts), its own or its Actor's, one square across at its size; and whether a picture stands upright, turned
   * with it, rather than lying flat. Its tile still says what it does in play.
   */
  src?: string; standing?: boolean
  /**
   * Whether it holds Items (owner, 2026-11-29), where its tile's kind says otherwise; and what it holds as built, each by its
   * name and how many. A character beside one takes what it holds; what play makes of it is its table's (world/loot.ts).
   */
  container?: boolean; items?: HeldItem[]
  /**
   * The world's Rollable Tables a container's hoard rolls on as it is first opened in play, by their ids, each drawn once and
   * a table named twice drawn twice; what they draw is put in it with what it holds as built (world/loot.ts).
   */
  hoard?: string[]
} & Surface

/** An Item held on the map, as gear is carried: by its name, as the game system names it, and how many. */
export type HeldItem = { name: string; count: number }

/** How a character does something with a thing, as 5e names it: the Utilize, Search or Study action, or the free object interaction. */
export type InteractionKind = 'utilize' | 'interact' | 'search' | 'study'

/** How a thing that opens stands: open where its tile is another's open one (`openOf`), else closed. */
export type ThingState = 'closed' | 'open'

/**
 * Something a character beside a thing may do with it, as its tile comes or a Game Master sets it: its id on the thing,
 * its name ("Open"), how it is done, which says what it costs, and, for one done only to a thing standing closed or open,
 * which. What comes of it is the thing's events' to say (owner, 2026-11-27: events do the work, as RPG Maker's): a check,
 * words, the thing becoming another tile or gone.
 */
export type Interaction = { id: string; name: string; kind: InteractionKind; when?: ThingState }

/**
 * What makes a scene a Starting Scene: a player may make a character for it and start there, with
 * the character creation options it sets. Only the game system knows what the options mean.
 */
export type StartScene = { creation: Options }

/** A side of a level's box. */
export type Side = 'north' | 'east' | 'south' | 'west'

/** A square of a scene on one of its levels, 0 the ground. */
export type Spot = Vec & { level: number }

/**
 * Where a way leads: a scene, this one unless it names another, of this world unless it names
 * another, and where on it. A level and a square of it; a level alone, at its spawn; the square a
 * way of the scene stands on; or a side of a level's box, as far along it as the character left
 * the side it crossed. Naming nothing more than the scene, it is the scene's spawn.
 */
export type Destination = {
  world?: string
  scene?: string
  level?: number
  x?: number
  y?: number
  way?: string
  side?: Side
}

/**
 * Where a world lies within a scene of another, as a game of chess lies on a table in a park: the
 * scene, and where on it one who walks out of the world comes out.
 */
export type Within = Destination & { world: string; scene: string }

/** A world: its id, name and the game system it is played in, its Provincial Tiles, and where it lies within another, if it does. */
export type WorldInfo = { id: string; name: string; system: string; provincialTiles: Hex[]; within: Within | null }

/** What a way is: one that is walked onto, one that is used, or the edge of a level's box. */
export type WayKind = 'stairs' | 'teleporter' | 'elevator' | 'edge'

/**
 * A way from where a character stands to somewhere else. Stairs take a character who walks onto
 * them. A teleporter takes one who uses it, standing on or beside it; a door that leads elsewhere is one (owner, 2026-11-27: door ways fold into
 * teleporters, named as the builder likes), and one that opens and closes is a thing. An elevator
 * stands on the same square of each of its levels and takes one who uses it to the level they
 * choose. An edge takes one who walks off its side of the level's box. A way is named to players
 * by its name, or by its kind.
 */
/**
 * The encounters on the way of a map travelers cross (owner, 2026-12-12): the world's Rollable Tables, by id, rolled as each hour
 * of a journey passes, the map's own and, for a country the game's catalog names (`travel.terrain`), that country's in their place.
 */
export type RoadEncounters = { tables?: string[]; countries?: Record<string, string[]> }

export type Way =
  | { id: string; kind: 'stairs' | 'teleporter'; name?: string; at: Spot; to: Destination }
  | { id: string; kind: 'elevator'; name?: string; at: Vec; levels: number[] }
  | { id: string; kind: 'edge'; name?: string; level: number; side: Side; to: Destination }

/** How lit a place is, as the SRD's Vision and Light has it: Bright Light, Dim Light or Darkness. */
export type LightLevel = 'dark' | 'dim' | 'bright'

/**
 * A light placed on a level, as Foundry's AmbientLight document (owner, 2026-11-28), in squares and feet: its id on the
 * level, the square it stands in, how far it sheds Bright Light and how far its light reaches in all (`dim`, Foundry's
 * meaning: a torch's 20 and 40), its emission angle in degrees (360, all round, unless it says less) aimed by its
 * rotation as Foundry aims one (0 toward the south, turning clockwise), whether walls stop it (unless `walls` is false),
 * and whether it is turned off (`hidden`, as Foundry's light HUD hides one).
 */
export type PlacedLight = {
  id: string; x: number; y: number; bright: number; dim: number; angle?: number; rotation?: number; walls?: boolean; hidden?: boolean
}

/**
 * An ambient sound placed on a level, as Foundry's AmbientSound document (owner, 2026-11-28), in squares and feet: its id
 * on the level, the square it plays from, the sound it loops (`path`: a loop of the game's, or one of a member's sound
 * files, utils/sounds.ts), how far it is heard, how loud from 0 to 1, whether it is muffled heard through a wall (unless
 * `walls` is false), whether it fades with distance (unless `easing` is false), and whether it is turned off (`hidden`).
 */
export type PlacedSound = {
  id: string; x: number; y: number; path: string; radius: number; volume: number; walls?: boolean; easing?: boolean; hidden?: boolean
}

/**
 * A picture laid on a scene, by Foundry's TextureData (`src`): one of a member's files, by its link
 * (utils/files.ts); a Tile's may be a 3D model instead (utils/models.ts). Foundry's other fields (offset, scale, fit,
 * tint) come as they are needed.
 */
export type SceneTexture = { src: string }

/**
 * A Tile, as Foundry's TileDocument (owner, 2026-11-28): a picture or a 3D model placed on a level (`src`: a member's
 * file by its link, or a catalog model by its path, utils/models.ts), its top-left corner and how wide and deep it is in
 * squares, turned clockwise in degrees, how opaque from 0 to 1, hidden from all but those who direct the scene, raised above
 * its level's floor in feet, and a picture lying flat as Foundry draws one or standing upright on its near edge, as the
 * owner asked for each Tile. Its id is unique on its level. The engine calls it a scene tile, as `tiles` names the catalog.
 */
export type SceneTile = {
  id: string; src: string; x: number; y: number; width: number; height: number
  rotation?: number; alpha?: number; hidden?: boolean; elevation?: number; standing?: boolean
}

/**
 * One level of a scene: how far above the ground's its floor lies and how tall it is, both in feet,
 * the tile under every cell it builds, its rows, things, creatures and spawn, how lit it is where no
 * light shines (the sun in the open, Darkness underground), and its lights. Its background (owner,
 * 2026-11-28: as a Foundry level's) is a picture laid over its box under the grid, in place of the
 * ground tile's look; the ground tile still says what the ground does, and what is painted or placed
 * stands on the picture, as PlayTable's own addition to it.
 */
export type Floor = {
  /** 0 is the ground, 1 the level above it and -1 the level below, and so on. */
  level: number
  /** How far its floor lies above the ground level's, in feet; below the ground, less than 0. */
  elevation: number
  /** From its floor to the floor of the level above, in whole feet. */
  height: number
  ground: string
  rows: string[]
  things: Thing[]
  creatures: CreatureDef[]
  /**
   * Where a character arriving on the level with nowhere else to be is put: the scene's spawn on its
   * own level, and the open square nearest it on any other.
   */
  spawn: Vec
  light: LightLevel
  lights: PlacedLight[]
  sounds: PlacedSound[]
  background?: SceneTexture
  /** Its Tiles (Foundry's), as the engine names them apart from the catalog's tiles. */
  sceneTiles: SceneTile[]
}

/**
 * A scene, shown at one of its levels: `ground`, `rows`, `things`, `creatures` and `spawn` are that
 * level's, and every level, that one too, is in `levels` (utils/map.ts's `floorOf` shows another).
 */
export type GameMap = Floor & {
  /** The scene's id, one of its world's. */
  id: string
  /** The world it is in, by id. */
  world: string
  name: string
  /** Its grid: square or hex, and how far across a cell is (owner, 2026-11-29: any scale, any grid). */
  grid: SceneGrid
  /** Where its box lies in its world, for a scene on its world's layout of tiles (utils/scale.ts onLayout). */
  at: SceneAt
  /** Whether a player may start here, and with what options; null for a scene reached only by moving into it. */
  start: StartScene | null
  /** What each character in the rows of every level places in its cell, from the ground up. */
  legend: Record<string, Placed[]>
  /** Every tile the scene uses, by id. */
  tiles: Record<string, Tile>
  /**
   * Every level of the scene, from the highest down. Rows run from north to south, one string per
   * row and one character per cell from west to east. A level's creatures start there with their
   * behavior; only one who directs the scene is sent them, and for everyone else there are none,
   * and they see the creatures only as they move.
   */
  levels: Floor[]
  ways: Way[]
  /** Its regions, on any of its levels, and its own events (types/events.ts); only one who directs the scene is sent them. */
  regions: Region[]
  events: GameEvent[]
  /** Where a character with nowhere else to be arrives: the scene's spawn, on one of its levels. */
  arrival: Spot
  /** Its music, one loop by its path, heard everywhere on it (utils/sounds.ts); none for none. */
  music?: string
  /** An instance (owner, 2026-11-29): each party, and each solo player, plays a copy of its own; none for one everyone shares. */
  instance?: boolean
  /** On a map travelers cross, the Rollable Tables its encounters on the way roll on (world/roads.ts); none for none. */
  encounters?: RoadEncounters
  /** The folder of the Scenes directory it is in, by id, as Foundry's Scene `folder`; none for none. */
  folder?: string
  /** Where it is placed among the scenes of its folder, as Foundry's Scene `sort`; none for 0. */
  sort?: number
  /** Counts the scene's changes since the server started, so a client knows when what it drew is out of date. */
  rev: number
}

/**
 * A region of a scene (owner, 2026-11-26): an area of one of its levels, a box of squares as Warcraft
 * III's regions are, by its north-west square and its size, with events set off as a character enters
 * it and leaves it (types/events.ts), and a hazard the game system names (5e: an Environmental Effect,
 * Slippery Ice or Extreme Cold), judged by its rules on those in it. Its id is unique in its scene.
 */
export type Region = {
  id: string; name: string; level: number; area: { x: number; y: number; width: number; height: number }; events: GameEvent[]; hazard?: string
}
