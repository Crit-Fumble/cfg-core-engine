/**
 * The creatures a map holds that no player plays: people the Game Master voices, animals and
 * monsters. A map says where each starts and how it behaves; the server brings them to life,
 * runs their behavior and moves them, and one who directs the scene may take any of them over
 * and play it as a character, then let it go.
 *
 * How it behaves is its events (models/events.ts), data, never code: when something happens, it does
 * a few things. What a creature says or does goes in the game log like anything else on the map.
 */
import type { TokenStyle } from './token.ts'
import type { Disposition } from './disposition.ts'
import type { GameEvent } from './events.ts'
import type { OwnSpeeds } from './movement.ts'
import type { CREATURE_KINDS } from '../constants/creatures.ts'
import type { Facing } from './grid.ts'

export type CreatureKind = (typeof CREATURE_KINDS)[number]

export type CreatureDef = {
  /** Unique on its map. */
  id: string
  name: string
  kind: CreatureKind
  /** Where it starts and goes home to, and which way it faces there. */
  x: number
  y: number
  facing: Facing
  /** Its Speed in feet. */
  speed: number
  /**
   * Its Speeds for climbing, swimming, flying and burrowing, in feet, as Foundry's 5e system names
   * them. With none for climbing or swimming it does either at half its Speed; with none for flying
   * or burrowing it does neither.
   */
  speeds?: OwnSpeeds
  events: GameEvent[]
  /** Whether a player beside it may hire it to follow their character, as a Game Master or a Storyteller made it. */
  hireable?: boolean
  /**
   * Whether a character may ride it, as a Game Master marked it, beside its leader's (owner, 2026-11-30); and whether it is
   * trained to accept a rider, so a rider controls it, in place of what its game system says of its kind (5e: the Mounts table).
   */
  rideable?: boolean
  trained?: boolean
  /**
   * What stands for it on the map (owner, 2026-11-30): its own token picture, else the 2D actor of its stat block or its kind
   * (constants/sprites.ts) on a pawn; or with `figure` 'model' a 3D figure instead.
   */
  token?: string
  figure?: 'model'
  /** How its token is drawn, as Foundry's token settings (models/token.ts); none for its picture's defaults. */
  style?: TokenStyle
  /** How it stands toward the players' characters, as Foundry's token disposition; with none, its kind's (constants/creatures.ts). */
  disposition?: Disposition
  /** The game system's stat block it fights by, by id (GET /api/v1/stat-blocks); with none, the system's own default. */
  statBlock?: string
  /** The world Actor it was placed from, as a Foundry token's `actorId` (owner, 2026-11-28). */
  actorId?: string
  /** Hidden by a Game Master as it starts, as a Foundry token's `hidden`: only those who direct the scene are told of it. */
  hidden?: boolean
}
