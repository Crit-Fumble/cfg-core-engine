/**
 * What a sound placed on a level or a scene's music plays (owner, 2026-11-28: Foundry's AmbientSound `path`): one of the
 * game's loops by its file (config/sounds.ts), or one of a member's sound files by its link.
 */
import type { SoundId } from '../types/sounds.ts'
import { LOOPS, SOUNDS } from '../config/sounds.ts'
import { fileNameOf, isFileLink } from './files.ts'

/** A loop of the game's, by its path among the app's files. */
export const loopPath = (sound: SoundId): string => `kenney/${SOUNDS[sound].file}`

const LOOP_PATHS: ReadonlyMap<string, SoundId> = new Map(LOOPS.map(id => [loopPath(id), id]))

/** Whether a sound placed or a scene's music may play this: a loop of the game's, or a member's sound file. */
export const isLoopSource = (path: unknown): path is string => (typeof path === 'string' && LOOP_PATHS.has(path)) || isFileLink(path, 'audio')

/** What a sound plays, named as a builder reads it: the game's loop's name, or the member's file's. */
export const loopName = (path: string): string => {
  const loop = LOOP_PATHS.get(path)
  return loop ? SOUNDS[loop].label : (fileNameOf(path) ?? path)
}
