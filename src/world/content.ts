/**
 * What a world plays on: its worlds and their scenes, by `sceneKey`. A game reads them from where it keeps them (PlayTable
 * from a folder of files) and may change them as play goes; the world only reads them.
 */
import type { GameMap, WorldInfo } from '../types/map/map.ts'

export type WorldContent = { worlds: ReadonlyMap<string, WorldInfo>; scenes: ReadonlyMap<string, GameMap> }
