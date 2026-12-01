/**
 * The looks a character may have, whatever the game system: a portrait and a token, each a starter
 * picture (a doll of Dungeon Crawl Stone Soup's tiles, a 2D person of the 1-Bit Pack, or a portrait of a 3D one) or one the
 * player uploads or makes as a doll, and how the character stands on the map, a token on a pawn or a
 * 3D figure, a body and a skin of the people the game draws (Kenney's Animated Characters Bundle;
 * stage/art.ts loads them by these ids). The starter portraits are those people, drawn by
 * PlayTable's tools/portraits.ts.
 */
import { dollPicture, STARTER_DOLLS } from './dolls.ts'
import { PEOPLE, spritePath } from './sprites.ts'

export const LOOK_BODIES: readonly { id: string; label: string }[] = [
  { id: 'characterLargeMale', label: 'Frame A' },
  { id: 'characterLargeFemale', label: 'Frame B' },
]

export const LOOK_SKINS: readonly { id: string; label: string }[] = [
  { id: 'fantasyMaleA', label: 'Adventurer 1' },
  { id: 'fantasyFemaleA', label: 'Adventurer 2' },
  { id: 'fantasyMaleB', label: 'Adventurer 3' },
  { id: 'fantasyFemaleB', label: 'Adventurer 4' },
  { id: 'survivorMaleA', label: 'Survivor 1' },
  { id: 'survivorFemaleA', label: 'Survivor 2' },
]

/** The answers that hold a character's look, among its creation answers. */
export const LOOK_BODY = 'look-body'
export const LOOK_SKIN = 'look-skin'

export const LOOK_PORTRAIT = 'look-portrait'
export const LOOK_TOKEN = 'look-token'
export const LOOK_FIGURE = 'look-figure'
/** How the token is drawn (models/token.ts), kept as its JSON. */
export const LOOK_TOKEN_STYLE = 'look-token-style'

/** The token answer that means the portrait again. */
export const SAME_AS_PORTRAIT = 'same'

export const LOOK_FIGURES: readonly { id: 'pawn' | 'model'; label: string }[] = [
  { id: 'pawn', label: 'A token on a pawn' },
  { id: 'model', label: 'A 3D figure' },
]

/** A starter portrait's picture, by the body and skin it shows. */
export const starterPortrait = (body: string, skin: string): string => `portraits/${body}-${skin}.png`

export const STARTER_PORTRAITS: readonly { id: string; label: string }[] = LOOK_BODIES.flatMap(body =>
  LOOK_SKINS.map(skin => ({ id: starterPortrait(body.id, skin.id), label: `${skin.label}, ${body.label}` })))

/** The 2D people a character may be drawn as (owner, 2026-11-30: 2D actors by default; constants/sprites.ts), as picture choices. */
export const SPRITE_CHOICES: readonly { id: string; label: string }[] = Object.keys(PEOPLE).map(name => ({
  id: spritePath(name), label: name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' '),
}))

/** The starter dolls (owner, 2026-11-30: Dungeon Crawl Stone Soup's player tiles, drawn ahead; constants/dolls.ts), as picture choices. */
export const DOLL_CHOICES: readonly { id: string; label: string }[] = STARTER_DOLLS.map(each => ({ id: dollPicture(each.id), label: each.label }))

/** A starter portrait's address. A look names one, or a picture among a member's files, by its link (utils/files.ts). */
export const STARTER_PORTRAIT = /^portraits\/[A-Za-z]{1,40}-[A-Za-z]{1,40}\.png$/
