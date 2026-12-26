/** A scene's events and a thing's interactions, as its files hold them, checked with zod (schemas.ts). */
import type { SoundId } from '../../types/sounds.ts'
import { DISPOSITIONS } from '../../config/disposition.ts'
import { z } from 'zod'
import { EVENT_LIMITS, FLAG_SHAPE, VISUAL_EFFECTS } from '../../config/events.ts'
import { INTERACTION_KINDS } from '../../config/map.ts'
import { SAY_MAX } from '../../config/protocol.ts'
import { ONE_SHOTS } from '../../config/sounds.ts'
import { type EventCommand, type GameEvent } from '../../types/events.ts'
import { branchesOf } from '../../utils/events.ts'
import { formulaError } from '../../utils/formula.ts'
import { MAX_NAME, FARTHEST_NOTICED, MAX_WORDS, THING_ID_SHAPE, MOST_INTERACTIONS, MAX_INTERACTION_NAME, MOST_DC, tileId } from './shapes.ts'

// What comes of an interaction is its thing's events' to say (owner, 2026-11-27): a check and words written with one before are let go.
export const interaction = z.object({
  id: z.string().regex(THING_ID_SHAPE), name: z.string().trim().min(1).max(MAX_INTERACTION_NAME), kind: z.enum(INTERACTION_KINDS),
  when: z.enum(['closed', 'open']).optional(),
})

export const trigger = z.discriminatedUnion('on', [
  z.object({ on: z.literal('round') }).strict(),
  z.object({ on: z.literal('near'), within: z.number().int().min(1).max(FARTHEST_NOTICED) }).strict(),
  z.object({ on: z.literal('hears'), words: z.string().trim().min(1).max(MAX_WORDS) }).strict(),
  z.object({ on: z.literal('autorun') }).strict(),
  z.object({ on: z.literal('dies') }).strict(),
  z.object({ on: z.literal('enters') }).strict(),
  z.object({ on: z.literal('leaves') }).strict(),
  z.object({ on: z.literal('used'), interaction: z.string().regex(THING_ID_SHAPE).optional() }).strict(),
  z.object({
    on: z.literal('influenced'), ways: z.array(z.string().trim().min(1).max(MAX_WORDS)).max(EVENT_LIMITS.ways).optional(),
    result: z.enum(['success', 'failure']).optional(), least: z.number().int().min(1).max(EVENT_LIMITS.total).optional(),
  }).strict(),
])

const flagName = z.string().regex(FLAG_SHAPE)

const condition = z.discriminatedUnion('if', [
  z.object({ if: z.literal('flag'), flag: flagName, is: z.boolean() }).strict(),
  z.object({ if: z.literal('variable'), variable: flagName, compare: z.enum(['=', '!=', '<', '<=', '>', '>=']), value: z.number().int() }).strict(),
  z.object({ if: z.literal('self'), flag: flagName, is: z.boolean() }).strict(),
  z.object({ if: z.literal('fighting'), is: z.boolean() }).strict(),
])

export const conditions = z.array(condition).max(EVENT_LIMITS.commands)

const command: z.ZodType<EventCommand> = z.lazy(() => z.union([
  z.object({ do: z.enum(['say', 'emote', 'ask']), text: z.string().trim().min(1).max(SAY_MAX) }).strict(),
  z.object({ do: z.enum(['approach', 'flee', 'go-home', 'face', 'fight', 'end']) }).strict(),
  z.object({ do: z.literal('disposition'), to: z.enum(DISPOSITIONS) }).strict(),
  z.object({ do: z.enum(['set-flag', 'set-self']), flag: flagName, to: z.boolean() }).strict(),
  z.object({ do: z.literal('set-variable'), variable: flagName, how: z.enum(['set', 'add', 'subtract']), value: z.number().int() }).strict(),
  z.object({ do: z.literal('wait'), rounds: z.number().int().min(1).max(100) }).strict(),
  z.object({ do: z.literal('if'), conditions: conditions.min(1), then: commands, else: commands }).strict(),
  z.object({
    do: z.literal('check'), skill: z.string().trim().min(1).max(MAX_WORDS), dc: z.number().int().min(1).max(MOST_DC), success: commands, failure: commands,
  }).strict(),
  z.object({
    do: z.literal('save'), ability: z.string().trim().min(1).max(MAX_WORDS), dc: z.number().int().min(1).max(MOST_DC), success: commands, failure: commands,
  }).strict(),
  z.object({
    do: z.literal('damage'), formula: z.string().trim().min(1).max(MAX_WORDS).refine(text => formulaError(text) === null, 'is a dice formula, as 2d6 + 1'),
    type: z.string().trim().min(1).max(MAX_WORDS),
  }).strict(),
  z.object({ do: z.literal('condition'), status: z.string().trim().min(1).max(MAX_WORDS), on: z.boolean() }).strict(),
  z.object({ do: z.literal('effect'), effect: z.enum(VISUAL_EFFECTS), on: z.enum(['it', 'them']) }).strict(),
  z.object({ do: z.literal('sound'), sound: z.enum(ONE_SHOTS as [SoundId, ...SoundId[]]) }).strict(),
  z.object({ do: z.literal('become'), tile: tileId }).strict(),
  z.object({ do: z.literal('remove') }).strict(),
  z.object({
    do: z.literal('ask-gm'),
    text: z.string().trim().min(1).max(SAY_MAX),
    choices: z.array(z.object({ label: z.string().trim().min(1).max(MAX_WORDS), then: commands }).strict()).max(EVENT_LIMITS.choices),
    alone: commands.nullable(),
  }).strict(),
]))

export const commands: z.ZodType<EventCommand[]> = z.lazy(() => z.array(command).max(EVENT_LIMITS.commands))

/** How deep a list of commands goes: 1 for one with no branches. */
const depthOf = (list: readonly EventCommand[]): number => 1 + Math.max(0, ...list.flatMap(each => branchesOf(each).map(depthOf)))

const gameEvent = z.object({
  id: z.string().regex(FLAG_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  pages: z.array(z.object({ conditions, trigger, commands }).strict()
    .refine(page => depthOf(page.commands) <= EVENT_LIMITS.depth, `holds branches at most ${EVENT_LIMITS.depth} deep`)).min(1).max(EVENT_LIMITS.pages),
  call: z.literal(true).optional(),
}).strict() satisfies z.ZodType<GameEvent>

export const events = z.array(gameEvent).max(EVENT_LIMITS.events)
  .refine(list => new Set(list.map(each => each.id)).size === list.length, 'has two events with one id')

/** A thing's interactions and events, as a prop Actor gives them to those placed from it (props.ts), checked as a file's are. */
export const interactionsShape = z.array(interaction).max(MOST_INTERACTIONS)

export const eventsShape = events
