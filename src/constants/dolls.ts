/**
 * Dolls (owner, 2026-11-30): a character drawn as Dungeon Crawl Stone Soup draws its player, a species' body with layers over
 * it, each a tile of the release's `player/` folder (PlayTable's browser/public/dcss/player/, from its tools/dcss.ts). A doll is always kept as one
 * picture, its layers drawn once onto it, so everything that shows a character's picture shows it as it shows any other: the
 * starter dolls are drawn ahead (tools/dolls.ts) into `dolls/`, and a player's own, made in the Pictures window, is sent to
 * their files as any picture is. Making one is a choice: uploading a picture of one's own is as it always was.
 */

/** A doll's layers, in the order they are drawn, bottom first, each a folder of the release's player tiles. */
export const DOLL_SLOTS = [
  { id: 'cloak', label: 'Cloak' }, { id: 'base', label: 'Body' }, { id: 'boots', label: 'Boots' }, { id: 'legs', label: 'Legs' },
  { id: 'body', label: 'Armor or clothes' }, { id: 'gloves', label: 'Gloves' }, { id: 'beard', label: 'Beard' }, { id: 'hair', label: 'Hair' },
  { id: 'head', label: 'Headgear' }, { id: 'hand1', label: 'Weapon' }, { id: 'hand2', label: 'Shield or off hand' },
] as const

export type DollSlot = (typeof DOLL_SLOTS)[number]['id']
/** A doll: a tile's name, without `.png`, for each slot it fills; a body always. */
export type Doll = { base: string } & Partial<Record<Exclude<DollSlot, 'base'>, string>>

/** How many pixels across a doll is kept: the tiles' 32, each pixel drawn 8 across, so it stays crisp wherever it is shown. */
export const DOLL_PIXELS = 256

/** A doll's tiles, in the order they are drawn, by their addresses under the site's root. */
export const dollLayers = (doll: Doll): string[] =>
  DOLL_SLOTS.flatMap(slot => (doll[slot.id] ? [`dcss/player/${slot.id}/${doll[slot.id]}.png`] : []))

/** The answer that keeps the doll a character's picture was made from, to make it again: `slot/name` for each layer. */
export const LOOK_DOLL = 'look-doll'

/** A doll as its answer keeps it, and back; null for an answer that is no doll. */
export const dollAnswer = (doll: Doll): string[] => DOLL_SLOTS.flatMap(slot => (doll[slot.id] ? [`${slot.id}/${doll[slot.id]}`] : []))
export function dollOf(answer: unknown): Doll | null {
  if (!Array.isArray(answer)) return null
  const doll: Record<string, string> = {}
  for (const each of answer) {
    const [slot, name] = typeof each === 'string' ? each.split('/') : []
    if (slot && name && DOLL_SLOTS.some(known => known.id === slot) && /^[a-z0-9_-]{1,40}$/.test(name)) doll[slot] = name
  }
  return doll.base ? (doll as Doll) : null
}

/** A starter doll's picture, by its id. */
export const dollPicture = (id: string): string => `dolls/${id}.png`

/** Whether a picture is a starter doll's. */
export const DOLL_PICTURE = /^dolls\/[a-z-]{1,40}\.png$/

/** The starter dolls: a body of each of the SRD's species DCSS draws, in a class's kit; the pregens stand as six of them. */
export const STARTER_DOLLS: readonly { id: string; label: string; doll: Doll }[] = [
  {
    id: 'human-fighter', label: 'Human fighter',
    doll: { base: 'human_f', hair: 'fem_red', legs: 'leg_armour01', boots: 'middle_brown', body: 'half_plate', hand1: 'great_sword_slant' },
  },
  {
    id: 'halfling-rogue', label: 'Halfling rogue',
    doll: { base: 'halfling_m', cloak: 'black', legs: 'pants_black', boots: 'short_brown2', body: 'leather_jacket', hand1: 'dagger' },
  },
  {
    id: 'dwarf-cleric', label: 'Dwarf cleric',
    doll: { base: 'dwarf_f', boots: 'middle_gray', body: 'green_chain', head: 'helm_plume', hand1: 'mace', hand2: 'shield_kite1' },
  },
  { id: 'elf-wizard', label: 'Elf wizard', doll: { base: 'elf_f', body: 'robe_blue', head: 'wizard_blue', hand1: 'staff_mage' } },
  {
    id: 'human-barbarian', label: 'Barbarian',
    doll: { base: 'human_m', hair: 'brown1', legs: 'loincloth_red', boots: 'middle_brown', body: 'animal_skin', hand1: 'battleaxe' },
  },
  {
    id: 'elf-ranger', label: 'Elf ranger',
    doll: { base: 'elf_m', cloak: 'brown', legs: 'pants_darkgreen', boots: 'middle_green', body: 'leather_green', head: 'hood_green', hand1: 'bow' },
  },
  {
    id: 'human-paladin', label: 'Human paladin',
    doll: {
      base: 'human_m', cloak: 'blue', boots: 'middle_gray', body: 'bplate_metal1', head: 'helm_red', hand1: 'long_sword_slant',
      hand2: 'shield_knight_blue',
    },
  },
  { id: 'gnome-wizard', label: 'Gnome wizard', doll: { base: 'gnome_m', body: 'robe_red', head: 'wizard_red', hand1: 'staff_ruby' } },
  {
    id: 'orc-fighter', label: 'Orc fighter',
    doll: { base: 'lorc_m2', legs: 'pants_brown', boots: 'middle_brown', body: 'plate_black', gloves: 'glove_brown', hand1: 'war_axe' },
  },
  {
    id: 'dragonborn-sorcerer', label: 'Dragonborn sorcerer',
    doll: { base: 'draconian_red_m', cloak: 'red', body: 'robe_purple', hand1: 'rod_ruby' },
  },
  {
    id: 'tiefling-warlock', label: 'Tiefling warlock',
    doll: { base: 'demonspawn_red_f', boots: 'middle_purple', body: 'robe_purple', head: 'hood_black2', hand1: 'staff_mage' },
  },
  {
    id: 'human-monk', label: 'Human monk',
    doll: { base: 'human_m', legs: 'pants_black', boots: 'short_brown2', body: 'karate', gloves: 'glove_brown' },
  },
]

/**
 * Make a creature (owner, 2026-11-30: the supplemental set's halves "are meant to be mixed and matched"): a creature DCSS draws
 * two tiles tall, a lower half under an upper one, and for a Pandemonium lord a head over them and wings behind; each a tile of
 * `dcss/mon/` by its path there, without `.png` (tools/dcss.ts). Kept as one picture, as a doll is, 32 tiles' pixels by 64.
 */
export const TALL_SLOTS = [
  { id: 'wings', label: 'Wings', row: 0 }, { id: 'bottom', label: 'Lower half', row: 1 },
  { id: 'top', label: 'Upper half', row: 0 }, { id: 'head', label: 'Head', row: 0 },
] as const

export type TallSlot = (typeof TALL_SLOTS)[number]['id']
export type TallCreature = { bottom: string; top: string } & Partial<Record<Exclude<TallSlot, 'bottom' | 'top'>, string>>

/** A tall creature's tiles, in the order they are drawn, wings first, each with its row: 0 the upper, 1 the lower. */
export const tallLayers = (made: TallCreature): { address: string; row: number }[] =>
  TALL_SLOTS.flatMap(slot => (made[slot.id] ? [{ address: `dcss/mon/${made[slot.id]}.png`, row: slot.row }] : []))

/** The tiles each slot takes, from the monster tiles' paths: a lord's heads and wings by their names, other halves by their ends. */
export function tallTiles(monsters: readonly string[]): Record<TallSlot, string[]> {
  const tiles: Record<TallSlot, string[]> = { wings: [], bottom: [], top: [], head: [] }
  for (const path of monsters) {
    const name = path.replace(/\.png$/, '')
    if (/(^|\/)demon_wings_[a-z_]+_top$/.test(name)) tiles.wings.push(name)
    else if (/(^|\/)demon_head_[a-z_]+_top$/.test(name)) tiles.head.push(name)
    else if (name.endsWith('_top')) tiles.top.push(name)
    else if (name.endsWith('_bottom')) tiles.bottom.push(name)
  }
  return tiles
}

/** The creatures whose two halves are both among the tiles, to begin from, by the lower half's path. */
export const tallStarters = (tiles: Record<TallSlot, string[]>): { id: string; made: TallCreature }[] =>
  tiles.bottom.flatMap(bottom => {
    const top = bottom.replace(/_bottom$/, '_top')
    return tiles.top.includes(top) ? [{ id: bottom.replace(/_bottom$/, ''), made: { bottom, top } }] : []
  })
