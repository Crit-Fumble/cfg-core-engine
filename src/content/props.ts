/**
 * Props as Actors (utils/props.ts): the engine's pack of them, an Actor for each thing of its catalog, and a
 * scene's props kept as Foundry Token documents of them (owner, 2026-11-28), read through their Actors and written back
 * with what they hold apart from them, as creatures' tokens are (tokens.ts). A prop's token says the catalog tile it is
 * drawn as, which marks it a prop's; stands with its top-left corner half a square up and left of the prop's middle,
 * as a token one square across does; and keeps its turn as its rotation, its size as its texture's scale, and a picture or a
 * model of its own as its texture's source, as a Foundry token keeps its image. What an Actor says a prop does is checked as
 * a scene file's props are, so an Actor never brings in an interaction or an event a file could not hold.
 */
import type { WorldDocument } from '../types/documents.ts'
import type { GameEvent } from '../types/events.ts'
import { SURFACE_KEYS } from '../config/map.ts'
import type { TokenFile } from '../types/map/files.ts'
import { type Interaction, type Thing, type Tile } from '../types/map/map.ts'
import { actorSource } from '../utils/actors.ts'
import type { SheetView } from '../types/creation.ts'
import { PROP_TYPE, PROPS_PACK, propFlags, propLook, propTile } from '../utils/props.ts'
import type { DocumentPack } from '../types/system/system.ts'
import { stableId } from '../utils/ids.ts'
import { eventsOf, interactionsOf } from '../utils/thing-uses.ts'
import { eventsShape, interactionsShape } from './schemas/events.ts'

/** How far a prop's middle stands from its token's top-left corner each way, in squares; and how finely its place is kept. */
const HALF = 0.5
const PLACED_TO = 100

/** The Actor id a catalog thing has in the pack, the same every time. */
const propActorId = (tile: string): string => stableId(`${PROPS_PACK}/${tile}`)

/** A catalog thing's Actor, by Foundry's UUID. */
export const propUuid = (tile: string): string => `Compendium.${PROPS_PACK}.Actor.${propActorId(tile)}`

const packs = new WeakMap<Readonly<Record<string, Tile>>, DocumentPack>()

/** The pack of an Actor for each thing of a catalog, one that opens as it stands closed: its name, and its tile. */
export function propsPack(tiles: Readonly<Record<string, Tile>>): DocumentPack {
  const kept = packs.get(tiles)
  if (kept) return kept
  const documents = Object.entries(tiles).filter(([, tile]) => tile.places !== undefined && !tile.openOf).map(([id, tile]): WorldDocument => ({
    _id: propActorId(id), name: tile.name, type: PROP_TYPE, img: null, system: {}, flags: { playtable: { tile: id } },
  }))
  const pack: DocumentPack = { id: PROPS_PACK, label: 'Props', type: 'Actor', documents }
  packs.set(tiles, pack)
  return pack
}

/** What a prop Actor says each thing placed from it does, as checked as a file's things are; none where it says nothing fit, or nothing. */
function propUses(actor: WorldDocument): { interactions?: Interaction[]; events?: GameEvent[] } {
  const flags = propFlags(actor)
  const interactions = interactionsShape.safeParse(flags.interactions)
  const events = eventsShape.safeParse(flags.events)
  return {
    ...(interactions.success ? { interactions: interactions.data } : {}),
    ...(events.success ? { events: events.data as GameEvent[] } : {}),
  }
}

/** A thing read through its Actor: its name the Actor's, and the Actor's interactions, events and look where it has none of its own. */
export function thingThrough(thing: Thing, actor: WorldDocument | null): Thing {
  if (!actor) return thing
  const uses = propUses(actor)
  const look = thing.src === undefined ? propLook(actor) : {}
  return {
    ...thing, name: actor.name, ...look,
    ...(thing.interactions === undefined && uses.interactions ? { interactions: uses.interactions } : {}),
    ...(thing.events === undefined && uses.events ? { events: uses.events } : {}),
  }
}

/** A prop Actor's sheet: what it is drawn as, and what each placed from it does unless that one says otherwise. */
export function propSheet(actor: WorldDocument, tiles: Readonly<Record<string, Tile>>): SheetView {
  const tile = propTile(actor)
  const uses = { tile: tile ?? '', ...propUses(actor) }
  const [interactions, events] = [interactionsOf(uses, tiles), eventsOf(uses, tiles)]
  return {
    title: actor.name, subtitle: 'Prop',
    sections: [
      { label: 'Details', rows: [{ label: 'Drawn as', value: tile ? (tiles[tile]?.name ?? tile) : 'Nothing in the catalog' }] },
      { label: 'Interactions', items: interactions.length ? interactions.map(each => each.name) : ['None: each placed one has its own, if any.'] },
      { label: 'Events', items: events.length ? events.map(each => each.name) : ['None: each placed one has its own, if any.'] },
    ],
  }
}

/** Whether a token is a prop's: it says the catalog tile it is drawn as. */
export const isPropToken = (token: TokenFile): boolean => token.flags?.playtable.tile !== undefined

/** A placed prop from its token, read through its Actor. */
export function thingOfToken(token: TokenFile, actor: WorldDocument | null): Thing {
  const { tile = '', interactions, events, climbable, liquid, soil, standing, container, items, hoard } = token.flags?.playtable ?? {}
  const { scaleX: scale, src } = token.texture ?? {}
  const thing: Thing = {
    id: token._id, tile, x: token.x + HALF, y: token.y + HALF, ...(src ? { src, ...(standing ? { standing } : {}) } : {}),
    ...(token.rotation ? { turn: token.rotation } : {}), ...(scale !== undefined && scale !== 1 ? { scale } : {}),
    ...(token.actorId ? { actorId: token.actorId } : {}), ...(interactions ? { interactions } : {}), ...(events ? { events } : {}),
    ...(climbable === undefined ? {} : { climbable }), ...(liquid === undefined ? {} : { liquid }), ...(soil === undefined ? {} : { soil }),
    ...(container === undefined ? {} : { container }), ...(items?.length ? { items } : {}), ...(hoard?.length ? { hoard } : {}),
  }
  return thingThrough(thing, actor)
}

/** A placed prop's token, named as `name` says, with what it holds apart from its Actor, and the pack Actor that came from. */
export function tokenOfThing(thing: Thing, actor: WorldDocument | null, name: string): TokenFile {
  const kept = thingForFile(thing, actor)
  const source = actor ? actorSource(actor) : null
  const surface = Object.fromEntries(SURFACE_KEYS.flatMap(key => (kept[key] === undefined ? [] : [[key, kept[key]]])))
  const playtable = {
    tile: thing.tile, ...(kept.interactions ? { interactions: kept.interactions } : {}), ...(kept.events ? { events: kept.events } : {}),
    ...(source ? { source } : {}), ...(kept.standing ? { standing: true } : {}), ...surface,
    ...(thing.container === undefined ? {} : { container: thing.container }), ...(thing.items?.length ? { items: thing.items } : {}),
    ...(thing.hoard?.length ? { hoard: thing.hoard } : {}),
  }
  const scaled = thing.scale !== undefined && thing.scale !== 1
  const texture = { ...(kept.src ? { src: kept.src } : {}), ...(scaled ? { scaleX: thing.scale, scaleY: thing.scale } : {}) }
  return {
    _id: thing.id ?? '', name: actor?.name ?? thing.name ?? name, actorId: thing.actorId ?? null, actorLink: false,
    x: Math.round((thing.x - HALF) * PLACED_TO) / PLACED_TO, y: Math.round((thing.y - HALF) * PLACED_TO) / PLACED_TO, rotation: thing.turn ?? 0,
    ...(Object.keys(texture).length ? { texture } : {}),
    flags: { playtable },
  }
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

/** A thing as its scene's file keeps it: without its Actor's name, and without interactions, events or a look alike its Actor's. */
function thingForFile(thing: Thing, actor: WorldDocument | null): Thing {
  if (!actor) return thing
  const uses = propUses(actor)
  const look = propLook(actor)
  const { name: _name, interactions, events, src, standing, ...rest } = thing
  return {
    ...rest,
    ...(src !== undefined && (src !== look.src || (standing ?? false) !== (look.standing ?? false)) ? { src, ...(standing ? { standing } : {}) } : {}),
    ...(interactions !== undefined && !same(interactions, uses.interactions) ? { interactions } : {}),
    ...(events !== undefined && !same(events, uses.events) ? { events } : {}),
  }
}
