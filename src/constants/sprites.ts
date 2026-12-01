/**
 * The 2D actors characters and creatures are drawn as (owner, 2026-11-30): by default Dungeon Crawl Stone Soup's tiles
 * (PlayTable's browser/public/dcss/, from its tools/dcss.ts), and as a choice, or where DCSS has none, Kenney's 1-Bit Pack, colored, each a 16-pixel
 * sprite cut out of its tilesheet by its column and row (tools/kenney.ts) into its own picture. Either stands on a pawn as a
 * token does (as PlayTable draws it). People a player's character may be; the rest are creatures' by their kind.
 */

/** The folder the sprites are cut into, under the site's root. */
const SPRITE_FOLDER = 'kenney/1-bit-pack/actors'

/** A sprite's picture, by its name. */
export const spritePath = (name: string): string => `${SPRITE_FOLDER}/${name}.png`

/** Whether a picture is one of the sprites. */
export const SPRITE_PICTURE = /^kenney\/1-bit-pack\/actors\/[a-z-]{1,40}\.png$/

/** People, by name, their column and row in the tilesheet: a character may be any of them. */
export const PEOPLE: Readonly<Record<string, readonly [number, number]>> = {
  'robed-mage': [24, 0], 'commoner': [25, 0], 'rogue': [26, 0], 'knight': [27, 0], 'guard': [28, 0], 'soldier': [29, 0], 'ranger': [30, 0],
  'wizard': [31, 0], 'priest': [24, 1], 'hunter': [25, 1], 'maiden': [26, 1], 'monk': [27, 1], 'brawler': [28, 1], 'hooded': [29, 1],
  'cleric': [30, 1], 'druid': [31, 1], 'cloaked': [24, 2], 'elf': [25, 2], 'duelist': [30, 2], 'witch': [31, 2], 'dwarf': [25, 3],
  'helmed': [26, 3], 'king': [28, 3], 'queen': [29, 3], 'halfling': [30, 3], 'woman': [24, 4], 'man': [25, 4], 'traveler': [26, 4],
  'bandit': [27, 4], 'merchant': [28, 4], 'villager': [29, 4], 'farmer': [30, 4], 'adventurer': [24, 9], 'thug': [25, 9], 'gnome': [26, 9],
  'smith': [28, 9], 'squire': [29, 9], 'scout': [30, 9], 'sage': [31, 9],
}

/** Creatures that are not people, by name, their column and row in the tilesheet. */
export const CREATURES: Readonly<Record<string, readonly [number, number]>> = {
  'goblin': [26, 2], 'devil': [27, 2], 'mummy': [28, 2], 'troll': [29, 2], 'skeleton': [31, 4], 'orc': [27, 3], 'frogfolk': [31, 3],
  'scorpion': [24, 5], 'crab': [25, 5], 'insect': [26, 5], 'beetle': [27, 5], 'eye-beast': [28, 5], 'squid': [29, 5], 'spider': [30, 5],
  'mite': [31, 5], 'child': [24, 6], 'imp': [25, 6], 'slime': [26, 6], 'zombie': [27, 6], 'blob': [28, 6], 'bones': [29, 6],
  'golem': [30, 6], 'automaton': [31, 6], 'ogre': [24, 7], 'duck': [25, 7], 'bird': [26, 7], 'cow': [27, 7], 'horse': [28, 7],
  'pig': [29, 7], 'cat': [30, 7], 'dog': [31, 7], 'giant': [24, 8], 'kraken': [25, 8], 'bat': [26, 8], 'ghost': [27, 8], 'snake': [28, 8],
  'crocodile': [29, 8], 'bear': [30, 8], 'rat': [31, 8],
}

/** Every sprite, people and creatures. */
export const SPRITES: Readonly<Record<string, readonly [number, number]>> = { ...PEOPLE, ...CREATURES }

/** A Dungeon Crawl Stone Soup monster tile's picture, by its path in the release's `mon/` folder. */
export const dcssMonster = (path: string): string => `dcss/mon/${path}`

/** A creature's picture by the engine's kind, where its game system names none for it. */
export const KIND_PICTURE: Readonly<Record<'npc' | 'animal' | 'monster', string>> = {
  npc: dcssMonster('human.png'), animal: dcssMonster('animals/jackal.png'), monster: dcssMonster('ogre.png'),
}
