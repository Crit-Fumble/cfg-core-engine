/**
 * The shape check for what a client sends on /ws. The message types live in types/protocol/;
 * the schema here must accept exactly those.
 */
import { CHOSEN_ACTIONS } from '../config/movement.ts'
import { TEMPLATE_KINDS } from '../config/templates.ts'
import { z } from 'zod'
import { isFacing } from '../utils/facing.ts'
import type { Facing } from '../types/grid.ts'
import { ROLL_MODES } from '../config/chat.ts'
import { EVENT_LIMITS, FLAG_SHAPE, MOST_VARIABLE } from '../config/events.ts'
import { SAY_MAX } from '../config/protocol.ts'
import type { ClientMessage } from '../types/protocol/protocol.ts'
import { MODES } from '../config/modes.ts'
import { ROLES } from '../config/roles.ts'
import { MOST_LEVELS, TALLEST_LEVEL_FEET } from '../config/space.ts'
import { TABLE_ID_SHAPE } from '../utils/table-ids.ts'
import { DRAW_MODES, MOST_MOVED } from '../utils/cards.ts'

const TOKEN_MAX = 128
const ID_MAX = 64
/** A world document's id, as world-documents.ts keeps one. */
const DOCUMENT_ID = /^[A-Za-z0-9_-]{1,64}$/
/** The longest name an Item dropped on the map has, as a world document's name may be. */
const ITEM_NAME_MAX = 255
/** The longest id of what holds events: a region's names its world and scene too. */
const HOLDER_MAX = 200
const FARTHEST_CELL = 100_000
/** The most fighters an order may name. */
const MOST_IN_ORDER = 64
/** The most a Game Master sets a pool to, or gives or takes at once, by hand. */
const MOST_SET = 999
/** The highest DC a Game Master calls a check against. */
const MOST_DC = 40

const cell = z.number().int().min(-FARTHEST_CELL).max(FARTHEST_CELL)
const contentId = z.string().min(1).max(ID_MAX)
const level = z.number().int().min(-MOST_LEVELS).max(MOST_LEVELS)
/** Feet above a level's floor, or below it in water. */
const height = z.number().int().min(-TALLEST_LEVEL_FEET).max(TALLEST_LEVEL_FEET)

const clientMessage = z.discriminatedUnion('t', [
  z.object({
    t: z.literal('hello'), v: z.number().int(), token: z.string().max(TOKEN_MAX),
    enter: z.object({
      mode: z.enum(MODES), world: contentId, scene: contentId, character: z.string().min(1).max(ID_MAX).optional(),
      table: z.string().regex(TABLE_ID_SHAPE).optional(),
    }),
  }),
  z.object({ t: z.literal('move'), x: cell, y: cell, facing: z.custom<Facing>(isFacing), elevation: height.optional() }),
  z.object({ t: z.literal('movement'), action: z.enum(CHOSEN_ACTIONS).nullable() }),
  z.object({ t: z.literal('jump'), to: z.object({ x: cell, y: cell }).strict() }),
  z.object({ t: z.literal('mount'), id: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('dismount') }),
  z.object({ t: z.literal('steed'), verb: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('select'), cost: z.string().min(1).max(ID_MAX), verb: z.string().min(1).max(ID_MAX).nullable() }),
  z.object({ t: z.literal('target'), id: z.string().min(1).max(ID_MAX).nullable(), add: z.boolean().optional() }),
  z.object({ t: z.literal('encounter.end') }),
  z.object({ t: z.literal('encounter.resume') }),
  z.object({ t: z.literal('combat'), id: z.string().min(1).max(ID_MAX), on: z.boolean() }),
  z.object({ t: z.literal('hidden'), id: z.string().min(1).max(ID_MAX), hidden: z.boolean() }),
  z.object({ t: z.literal('reset'), what: z.enum(['creature', 'thing', 'scene', 'world']), id: z.string().min(1).max(ID_MAX).optional() })
    .refine(each => each.what === 'world' || each.id !== undefined, 'names what to reset'),
  z.object({ t: z.literal('combat.surprised'), id: z.string().min(1).max(ID_MAX), on: z.boolean() }),
  z.object({ t: z.literal('encounter.begin') }),
  z.object({
    t: z.literal('improvised.check'), id: z.string().min(1).max(ID_MAX), check: z.string().trim().min(1).max(ID_MAX), dc: z.number().int().min(1).max(MOST_DC),
  }),
  z.object({ t: z.literal('sheet'), id: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('bar'), id: z.string().min(1).max(ID_MAX), bar: z.string().min(1).max(ID_MAX), value: z.number().int().min(0).max(MOST_SET) }),
  z.object({
    t: z.literal('give'), id: z.string().min(1).max(ID_MAX), item: z.string().trim().min(1).max(ID_MAX), count: z.number().int().min(-MOST_SET).max(MOST_SET),
  }),
  z.object({
    t: z.literal('item.drop'),
    item: z.object({ name: z.string().trim().min(1).max(ITEM_NAME_MAX), count: z.number().int().min(1).max(MOST_SET) }).strict(),
    to: z.union([
      z.object({ token: z.string().min(1).max(ID_MAX) }).strict(), z.object({ thing: z.string().min(1).max(ID_MAX) }).strict(),
      z.object({ at: z.object({ x: cell, y: cell }).strict() }).strict(),
    ]),
    from: z.string().min(1).max(ID_MAX).nullable(),
  }),
  z.object({ t: z.literal('revive'), id: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('turn.end') }),
  z.object({ t: z.literal('reaction.answer'), id: z.string().min(1).max(ID_MAX), take: z.boolean() }),
  z.object({ t: z.literal('reactions'), mode: z.enum(['ask', 'auto']) }),
  z.object({ t: z.literal('group.leave') }),
  z.object({ t: z.literal('group.split') }),
  z.object({ t: z.literal('road.back') }),
  z.object({ t: z.literal('road.encounter'), id: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('choice.mode'), choice: z.string().min(1).max(ID_MAX), mode: z.enum(['ask', 'always']) }),
  z.object({ t: z.literal('encounter.order'), ids: z.array(z.string().min(1).max(ID_MAX)).max(MOST_IN_ORDER) }),
  z.object({ t: z.literal('equip'), id: z.string().min(1).max(ID_MAX), item: z.string().min(1).max(ID_MAX), place: z.string().min(1).max(ID_MAX).nullable() }),
  z.object({ t: z.literal('rest'), id: z.string().min(1).max(ID_MAX), kind: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('status'), id: z.string().min(1).max(ID_MAX), status: z.string().min(1).max(ID_MAX), on: z.boolean() }),
  z.object({ t: z.literal('say'), text: z.string().min(1).max(SAY_MAX) }),
  z.object({ t: z.literal('act'), text: z.string().min(1).max(SAY_MAX) }),
  z.object({ t: z.literal('chat'), text: z.string().min(1).max(SAY_MAX), rollMode: z.enum(ROLL_MODES) }),
  z.object({ t: z.literal('rollMode'), mode: z.enum(ROLL_MODES) }),
  z.object({ t: z.literal('chat.clear') }),
  z.object({ t: z.literal('table.draw'), id: z.string().regex(DOCUMENT_ID) }),
  z.object({ t: z.enum(['playlist.play', 'playlist.stop']), id: z.string().regex(DOCUMENT_ID), sound: z.string().regex(DOCUMENT_ID).nullable() }),
  z.object({ t: z.literal('playlist.skip'), id: z.string().regex(DOCUMENT_ID) }),
  z.object({
    t: z.literal('cards.deal'), deck: z.string().regex(DOCUMENT_ID), to: z.array(z.string().regex(DOCUMENT_ID)).min(1).max(MOST_IN_ORDER),
    count: z.number().int().min(1).max(MOST_MOVED), how: z.enum(DRAW_MODES),
  }),
  z.object({
    t: z.literal('cards.draw'), hand: z.string().regex(DOCUMENT_ID), deck: z.string().regex(DOCUMENT_ID),
    count: z.number().int().min(1).max(MOST_MOVED), how: z.enum(DRAW_MODES),
  }),
  z.object({
    t: z.literal('cards.pass'), from: z.string().regex(DOCUMENT_ID), to: z.string().regex(DOCUMENT_ID),
    cards: z.array(z.string().regex(DOCUMENT_ID)).min(1).max(MOST_MOVED),
  }),
  z.object({ t: z.enum(['cards.shuffle', 'cards.reset']), id: z.string().regex(DOCUMENT_ID) }),
  z.object({ t: z.literal('cards.flip'), id: z.string().regex(DOCUMENT_ID), card: z.string().regex(DOCUMENT_ID) }),
  z.object({ t: z.literal('playlist.ended'), id: z.string().regex(DOCUMENT_ID), sound: z.string().regex(DOCUMENT_ID), at: z.number().int().min(0) }),
  z.object({
    t: z.literal('journal.show'), id: z.string().regex(DOCUMENT_ID), grant: z.boolean(),
    to: z.array(z.string().min(1).max(ID_MAX)).max(MOST_IN_ORDER).nullable(),
  }),
  z.object({ t: z.literal('chat.delete'), id: z.string().min(1).max(64) }),
  z.object({ t: z.literal('chat.reveal'), id: z.string().min(1).max(64) }),
  z.object({ t: z.literal('chat.private'), id: z.string().min(1).max(64) }),
  z.object({ t: z.literal('fog.reset') }),
  z.object({
    t: z.literal('template.place'),
    template: z.object({
      t: z.enum(TEMPLATE_KINDS), x: z.number().finite().min(0).max(FARTHEST_CELL), y: z.number().finite().min(0).max(FARTHEST_CELL),
      distance: z.number().finite().min(0).max(FARTHEST_CELL * 5), direction: z.number().finite().min(-360).max(720),
    }),
  }),
  z.object({ t: z.literal('template.remove'), id: z.string().min(1).max(ID_MAX) }),
  z.object({ t: z.literal('template.clear') }),
  z.object({ t: z.literal('flag'), name: z.string().regex(FLAG_SHAPE), on: z.boolean().nullable() }),
  z.object({
    t: z.literal('variable'), name: z.string().regex(FLAG_SHAPE), value: z.number().int().min(-MOST_VARIABLE).max(MOST_VARIABLE).nullable(),
  }),
  z.object({
    t: z.literal('call.answer'),
    id: z.string().max(ID_MAX),
    answer: z.union([z.literal('go'), z.literal('stop'), z.number().int().min(0).max(EVENT_LIMITS.choices - 1)]),
    text: z.string().trim().min(1).max(SAY_MAX).optional(),
  }),
  z.object({
    t: z.literal('event.control'), holder: z.string().min(1).max(HOLDER_MAX), event: z.string().regex(FLAG_SHAPE).optional(),
    do: z.enum(['run', 'hold', 'release', 'reset']),
  }),
  z.object({ t: z.literal('resolve'), id: z.string().max(ID_MAX), text: z.string().min(1).max(SAY_MAX) }),
  z.object({ t: z.literal('role.give'), id: z.string().max(ID_MAX), role: z.enum(ROLES) }),
  z.object({ t: z.literal('go'), world: contentId, scene: contentId, level: level.optional() }),
  z.object({ t: z.literal('use'), way: z.string().min(1).max(ID_MAX), level: level.optional() }),
  z.object({ t: z.literal('control'), id: z.string().max(ID_MAX).nullable() }),
  z.object({ t: z.literal('place'), id: z.string().min(1).max(ID_MAX), x: cell, y: cell }),
  z.object({ t: z.literal('go.to'), id: z.string().min(1).max(ID_MAX), x: cell, y: cell }),
  z.object({ t: z.literal('follow'), id: z.string().min(1).max(ID_MAX), leader: z.string().min(1).max(ID_MAX).nullable() }),
  z.object({ t: z.literal('command'), id: z.string().min(1).max(ID_MAX), on: z.boolean() }),
  z.object({
    t: z.literal('intent'), actor: z.string().min(1).max(ID_MAX),
    intent: z.discriminatedUnion('do', [
      z.object({ do: z.enum(['approach', 'flee']), target: z.string().min(1).max(ID_MAX) }).strict(),
      z.object({ do: z.enum(['go-home', 'stay']) }).strict(),
      z.object({ do: z.enum(['say', 'emote']), text: z.string().trim().min(1).max(SAY_MAX) }).strict(),
      z.object({
        do: z.literal('take'), cost: z.string().min(1).max(ID_MAX), verb: z.string().min(1).max(ID_MAX), target: z.string().min(1).max(ID_MAX).nullable(),
      }).strict(),
    ]),
  }),
]) satisfies z.ZodType<ClientMessage>

/** The message, if the text is one the protocol defines with fields of the right kind; otherwise null. */
export function parseClientMessage(text: string): ClientMessage | null {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    return null
  }
  const parsed = clientMessage.safeParse(json)
  return parsed.success ? parsed.data : null
}
