/** Dice. Every roll in the game goes through an Rng, so a test can script the faces. */
import { randomInt } from 'node:crypto'

/** Returns a face from 1 to `sides`. */
export type Rng = (sides: number) => number

export const cryptoRng: Rng = sides => randomInt(1, sides + 1)

/** An Rng that deals the given faces in order and fails the test when it runs out or a face cannot be on that die. */
export function scriptedRng(faces: number[]): Rng & { remaining(): number } {
  let next = 0
  const rng = (sides: number): number => {
    const face = faces[next]
    if (face === undefined) throw new Error(`scripted dice ran out at roll ${next + 1} (a d${sides})`)
    if (face < 1 || face > sides) throw new Error(`scripted roll ${next + 1} is ${face}, which a d${sides} cannot show`)
    next += 1
    return face
  }
  return Object.assign(rng, { remaining: () => faces.length - next })
}

export function rollDice(rng: Rng, count: number, sides: number): number[] {
  return Array.from({ length: count }, () => rng(sides))
}

export function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0)
}
