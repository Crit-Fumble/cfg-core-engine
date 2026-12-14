/** A scene's tokens as its files hold them, creatures and props, and how one is drawn, checked with zod (schemas.ts). */
import { SUBJECT_SCALE, TOKEN_SCALE } from '../../config/token.ts'
import { DISPOSITIONS } from '../../config/disposition.ts'
import { z } from 'zod'
import { CREATURE_KINDS } from '../../config/creatures.ts'
import { EVENT_LIMITS } from '../../config/events.ts'
import { THING_SCALE } from '../../config/map.ts'
import { SAY_MAX } from '../../config/protocol.ts'
import type { CreatureDef } from '../../types/creature.ts'
import { type EventCommand, type GameEvent } from '../../types/events.ts'
import type { Facing } from '../../types/grid.ts'
import { isFacing } from '../../utils/facing.ts'
import {
  artSource, cell, COLOR_SHAPE, CREATURE_ID_SHAPE, DEGREES, DOCUMENT_ID_SHAPE, heldItems, hoardTables, MAX_NAME,
  MAX_SIDE, MOST_INTERACTIONS, MOST_TOKEN_SQUARES, speed, STAT_BLOCK_SHAPE, surface, tileId, unflagged,
} from './shapes.ts'
import { interaction, trigger, events } from './events.ts'

/** Foundry's Dynamic Token Ring, as a token keeps it (types/token.ts). */
const tokenRing = z.object({
  enabled: z.boolean().optional(),
  colors: z.object({ ring: z.string().regex(COLOR_SHAPE).optional(), background: z.string().regex(COLOR_SHAPE).optional() }).strict().optional(),
  subject: z.object({ scale: z.number().min(SUBJECT_SCALE.least).max(SUBJECT_SCALE.most).optional() }).strict().optional(),
}).strict()

/** How a token is drawn (types/token.ts). */
export const tokenStyle = z.object({ scale: z.number().min(TOKEN_SCALE.least).max(TOKEN_SCALE.most).optional(), ring: tokenRing.optional() }).strict()

/** A creature's rules before events, `{ when, do }`, each read as an event of one page doing the same. */
const oldRule = z.object({
  when: trigger,
  do: z.array(z.union([
    z.object({ act: z.enum(['say', 'emote', 'ask']), text: z.string().trim().min(1).max(SAY_MAX) }).strict(),
    z.object({ act: z.enum(['approach', 'flee', 'go-home']) }).strict(),
  ])).min(1).max(EVENT_LIMITS.commands),
}).strict()

const fromRules = (rules: z.infer<typeof oldRule>[]): GameEvent[] => rules.map((rule, index) => ({
  id: `rule-${index + 1}`, name: `Rule ${index + 1}`,
  pages: [{ conditions: [], trigger: rule.when, commands: rule.do.map(({ act, ...rest }) => ({ do: act, ...rest }) as EventCommand) }],
}))

export const creature = unflagged(z.preprocess(read => {
  if (!read || typeof read !== 'object' || !('behaviours' in read) || 'events' in read) return read
  const { behaviours, ...rest } = read as { behaviours: unknown }
  const old = z.array(oldRule).max(EVENT_LIMITS.events).safeParse(behaviours)
  return { ...rest, events: old.success ? fromRules(old.data) : behaviours }
}, z.object({
  id: z.string().regex(CREATURE_ID_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  kind: z.enum(CREATURE_KINDS),
  x: cell,
  y: cell,
  facing: z.custom<Facing>(isFacing),
  speed,
  speeds: z.object({ climb: speed.optional(), swim: speed.optional(), fly: speed.optional(), burrow: speed.optional() }).strict().optional(),
  disposition: z.enum(DISPOSITIONS).optional(),
  statBlock: z.string().regex(STAT_BLOCK_SHAPE).optional(),
  // A creature's or a region's events are written only when it has some (scene-file.ts): none read as none.
  events: events.default([]),
  hireable: z.boolean().optional(),
  rideable: z.boolean().optional(),
  trained: z.boolean().optional(),
  token: artSource.optional(),
  figure: z.literal('model').optional(),
  style: tokenStyle.optional(),
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).optional(),
  hidden: z.boolean().optional(),
}).strict())) satisfies z.ZodType<CreatureDef, unknown>

/** Speeds as Foundry's 5e system keeps them, a token's own over its Actor's. */
const movement = z.object({
  walk: speed.optional(), climb: speed.optional(), swim: speed.optional(), fly: speed.optional(), burrow: speed.optional(),
}).strict()

/** How wide or deep a token is, in squares, as Foundry keeps it: a quarter of a square up to a scene's widest. */
const tokenSize = z.number().min(0.25).max(MOST_TOKEN_SQUARES)

/**
 * A creature or a prop as a scene's file keeps it, Foundry's Token document (types/map/files.ts `TokenFile`, content/tokens.ts,
 * props.ts): a creature's on its north-west square, turned in eighths; a prop's anywhere and any way round.
 */
export const token = z.object({
  _id: z.string().regex(CREATURE_ID_SHAPE),
  name: z.string().trim().min(1).max(MAX_NAME),
  actorId: z.string().regex(DOCUMENT_ID_SHAPE).nullable(),
  actorLink: z.literal(false).optional(),
  x: z.number().min(-1).max(MAX_SIDE),
  y: z.number().min(-1).max(MAX_SIDE),
  rotation: z.number().min(0).lt(DEGREES),
  texture: z.object({
    src: artSource, scaleX: z.number().min(THING_SCALE.least).max(THING_SCALE.most), scaleY: z.number().min(THING_SCALE.least).max(THING_SCALE.most),
  }).partial().strict().optional(),
  ring: tokenRing.optional(),
  disposition: z.number().int().min(-2).max(1).optional(),
  hidden: z.boolean().optional(),
  width: tokenSize.optional(),
  height: tokenSize.optional(),
  delta: z.object({ system: z.object({ attributes: z.object({ movement }).strict() }).strict() }).strict().optional(),
  flags: z.object({
    playtable: z.object({
      events: events.optional(), hireable: z.boolean().optional(), rideable: z.boolean().optional(), trained: z.boolean().optional(),
      figure: z.literal('model').optional(),
      source: z.string().max(MAX_NAME).optional(),
      kind: z.enum(CREATURE_KINDS).optional(), statBlock: z.string().regex(STAT_BLOCK_SHAPE).optional(),
      tile: tileId.optional(), interactions: z.array(interaction).max(MOST_INTERACTIONS).optional(), standing: z.boolean().optional(), ...surface,
      container: z.boolean().optional(), items: heldItems.optional(), hoard: hoardTables.optional(),
    }).strict(),
  }).strict().optional(),
}).strict()
  // A creature's token stands on a square and faces one of eight ways; a prop's, which says its tile, anywhere, any way round.
  .refine(each => each.flags?.playtable.tile !== undefined || (Number.isInteger(each.x) && Number.isInteger(each.y) && each.x >= 0 && each.y >= 0),
    'is a creature\'s token off a square')
  .refine(each => each.flags?.playtable.tile !== undefined || each.rotation % 45 === 0, 'is a creature\'s token turned other than in eighths')
