/**
 * How a world is laid out, in tiles, each a cell of its scale (constants/scale.ts) and
 * TILES_ACROSS tiles of the scale below it across:
 *
 *   Base Tile          a 5-foot square, where characters stand
 *   Super Tile         a 50-foot square of Base Tiles
 *   Mega Tile          a 500-foot square of Super Tiles
 *   Provincial Tile    a hex a mile across, holding the Mega Tiles of a block TILES_ACROSS a side
 *                      that lie wholly inside it (utils/space.ts); from one to the next, travel
 *                      takes over from walking
 *   National Tile      a hex 6 miles across
 *   Continental Tile   a hex 60 miles across
 *
 * A world is any number of Provincial Tiles today. A scene is any number of Super Tiles in one
 * Mega Tile. A Super Tile has levels up and down from the ground, each as tall as its builder says,
 * in whole feet (owner, 2026-11-27: any height), and a level walks on to the level of the scene beside
 * it whose floor is as high. Where nobody has built, it is empty air above the ground and stone that
 * cannot be broken below it.
 *
 * A world may lie within a scene of another, as a game of chess lies on a table in a park: one
 * who walks off its edge, where nothing of it lies beside, comes out where it lies.
 */

/** How tall a level is, in feet, when its scene does not say. */
export const LEVEL_FEET = 10
/** The least and the most a level may be tall, in whole feet: any height a builder wants, within numbers the engine keeps sane. */
export const LOWEST_LEVEL_FEET = 1
export const TALLEST_LEVEL_FEET = 10_000
/** The most levels a scene has, its ground among them. */
export const MOST_LEVELS = 32
export const GROUND_LEVEL = 0

/** In a scene's rows, a Base Tile of a Super Tile that the scene does not hold. */
export const OUTSIDE_SCENE = ' '
