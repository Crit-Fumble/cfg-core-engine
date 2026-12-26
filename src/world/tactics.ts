/**
 * How a creature fights by itself on its turn in an encounter, when nobody drives it. No dice decide
 * it, so the same turn plays the same way: it takes the nearest fighter of the other side it can see,
 * still up and not hidden (the lower id of two as near), and strikes it with the first hostile verb its
 * game system offers it whose cost it has not spent this turn and whose reach covers it; out of reach,
 * it walks up to it, a beat at a time, and Dashes when it has no movement left to get there.
 */
import type { Verb } from '../types/actions.ts'
import type { Space } from '../types/footprint.ts'
import { shapeOf, squaresApart } from '../utils/footprint.ts'
import { chosenVerb } from '../utils/verbs.ts'
import { foes, type Present } from './encounters.ts'
import type { Place } from './places.ts'
import type { Seer } from './vision.ts'

/** What a creature does next on its turn: strikes a foe with a verb, walks toward one until within reach of it, or nothing more. */
type Beat = { take: Verb; target: string | null } | { toward: string; around: Space; within: number } | null

/** Whether one on a map notices another, by its own senses (encounters.ts). */
export type Notices = (place: Place, viewer: Seer, target: Seer) => boolean

/** A fighter as one that sees or is seen. */
export const seer = (each: Present): Seer => ({ id: each.fighter.id, ...shapeOf(each) })

/** The nearest foe a creature notices, up and not hidden; the lower id of two as near. */
function nearestFoe(place: Place, me: Present, others: readonly Present[], notices: Notices): Present | null {
  return others
    .filter(other => other.up && !other.hidden && foes(me.side, other.side) && notices(place, seer(me), seer(other)))
    .sort((a, b) => squaresApart(me, a) - squaresApart(me, b) || a.fighter.id.localeCompare(b.fighter.id))[0] ?? null
}

/** What a creature does next on its turn, with the costs it has spent this turn (see above). */
export function beat(place: Place, me: Present, others: readonly Present[], verbs: readonly Verb[], spent: ReadonlySet<string>, notices: Notices): Beat {
  const foe = nearestFoe(place, me, others, notices)
  const hostile = verbs.filter(verb => verb.hostile && !verb.unavailable)
  if (!foe || !hostile.length) return null
  const away = squaresApart(me, foe)
  const strike = hostile.find(verb => !spent.has(verb.cost) && (verb.reach ?? 1) >= away)
  if (strike) return { take: strike, target: foe.fighter.id }
  return { toward: foe.fighter.id, around: shapeOf(foe), within: hostile[0]!.reach ?? 1 }
}

/** What a creature is meant to take on its turn: a verb for one of the system's costs, and who on, by their id (fights/plans.ts). */
export type Planned = { cost: string; verb: string; target: string | null }

/**
 * What a creature does next to take what it is meant to: takes it, its target within reach, or walks toward its target; null once
 * it cannot, the verb offered no longer or its cost spent, or its target gone.
 */
export function planned(me: Present, others: readonly Present[], verbs: readonly Verb[], spent: ReadonlySet<string>, plan: Planned): Beat {
  const verb = chosenVerb(verbs, plan.verb, plan.cost)
  if (!verb || verb.unavailable || spent.has(verb.cost)) return null
  const target = plan.target === null ? null : others.find(other => other.fighter.id === plan.target)
  if (target === undefined) return null
  if (!target || verb.reach === undefined || squaresApart(me, target) <= verb.reach) return { take: verb, target: plan.target }
  return { toward: target.fighter.id, around: shapeOf(target), within: verb.reach }
}

/** The verb that gives a creature more movement this turn (5e's Dash) and that it may still take, sparing a cost if it can: its first hostile verb's, unless one is named. */
export function moreMovement(verbs: readonly Verb[], spent: ReadonlySet<string>, sparing?: string): Verb | null {
  const striking = sparing ?? verbs.find(verb => verb.hostile && !verb.unavailable)?.cost
  const open = verbs.filter(verb => verb.moves && !verb.unavailable && !spent.has(verb.cost))
  return open.find(verb => verb.cost !== striking) ?? open[0] ?? null
}
