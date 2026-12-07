import type { SoundId } from '../types/sounds.ts'

/**
 * The sounds the game plays (owner, 2026-11-27: Kenney's CC0 audio, PlayTable's browser/public/kenney/): each its
 * name and its file there, and whether it is a loop an ambient sound placed on a level plays over and
 * over (the Music Loops); the rest (RPG Audio's doors, coins and the like) an event plays once.
 */
export const SOUNDS = {
  'door-open': { label: 'A door opening', file: 'rpg-audio/sounds/doorOpen_1.ogg' },
  'door-close': { label: 'A door closing', file: 'rpg-audio/sounds/doorClose_1.ogg' },
  'creak': { label: 'A creak', file: 'rpg-audio/sounds/creak1.ogg' },
  'latch': { label: 'A latch', file: 'rpg-audio/sounds/metalLatch.ogg' },
  'coins': { label: 'Coins', file: 'rpg-audio/sounds/handleCoins.ogg' },
  'book': { label: 'A book opening', file: 'rpg-audio/sounds/bookOpen.ogg' },
  'footsteps': { label: 'Footsteps', file: 'rpg-audio/sounds/footstep00.ogg' },
  'blade': { label: 'A blade drawn', file: 'rpg-audio/sounds/drawKnife1.ogg' },
  'chop': { label: 'A chop', file: 'rpg-audio/sounds/chop.ogg' },
  'pot': { label: 'A metal pot', file: 'rpg-audio/sounds/metalPot1.ogg' },
  'descent': { label: 'Music: Infinite Descent', file: 'music-loops/loops/Infinite Descent.ogg', loop: true },
  'sad-descent': { label: 'Music: Sad Descent', file: 'music-loops/loops/Sad Descent.ogg', loop: true },
  'night': { label: 'Music: Night at the Beach', file: 'music-loops/loops/Night at the Beach.ogg', loop: true },
  'stroll': { label: 'Music: Mischief Stroll', file: 'music-loops/loops/Mishief Stroll.ogg', loop: true },
} as const satisfies Readonly<Record<SoundId, { label: string; file: string; loop?: true }>>

const SOUND_IDS = Object.keys(SOUNDS) as SoundId[]
/** The sounds an ambient sound placed on a level or a scene's music may play: the loops. */
export const LOOPS = SOUND_IDS.filter(id => 'loop' in SOUNDS[id])
/** The sounds an event plays, once each: every one but the loops (owner, 2026-11-27). */
export const ONE_SHOTS = SOUND_IDS.filter(id => !('loop' in SOUNDS[id]))

/** How far an ambient sound placed on a level is heard at most, in feet, and the step its reach is set in. */
export const MOST_SOUND_FEET = 120
export const SOUND_STEP_FEET = 5

/** How loud an ambient sound placed is unless it says otherwise, from 0 to 1, as Foundry's starts. */
export const SOUND_VOLUME = 0.5
