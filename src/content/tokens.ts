/**
 * A scene's creatures as its file keeps them, Foundry's Token documents (owner, 2026-11-28; types/map/files.ts
 * `TokenFile`), and back. A token is read through its Actor, as Foundry's unlinked token is: its kind, Speeds and
 * stat block are its Actor's, the world's copy or, where that is not kept, the pack Actor it came from; its own Speeds
 * in `delta` stand over its Actor's; and a token with no Actor to read keeps its kind and stat block itself. What a
 * creature holds that its Actor does not, and only that, is written back on the token.
 */
import type { TokenStyle } from '../types/token.ts'
import type { CreatureDef } from '../types/creature.ts'
import type { WorldDocument } from '../types/documents.ts'
import type { TokenFile } from '../types/map/files.ts'
import type { OwnSpeeds } from '../types/movement.ts'
import { actorKind, actorMovement, actorSource, actorStatBlock, DISPOSITION_NUMBER, dispositionOf, movementOf } from '../utils/actors.ts'
import { facingOfRotation, rotationOfFacing } from '../utils/light.ts'

/** Where a scene's tokens find their Actors: a world's Actor by id, and a pack's by its UUID. */
export type ActorLookup = { get(world: string, id: string): WorldDocument | undefined; source(uuid: string): WorldDocument | undefined }
export const NO_ACTORS: ActorLookup = { get: () => undefined, source: () => undefined }

/** The Actor a token reads: the world's copy, or the pack Actor it came from; null for none. */
export function actorOf(token: Pick<TokenFile, 'actorId' | 'flags'>, world: string, actors: ActorLookup): WorldDocument | null {
  const kept = token.actorId ? actors.get(world, token.actorId) : undefined
  const source = token.flags?.playtable.source
  return kept ?? (source ? actors.source(source) : undefined) ?? null
}

/** How a creature's token is drawn, as Foundry keeps it on the token (types/token.ts); none for its picture's defaults. */
function styleOf(token: TokenFile): TokenStyle | undefined {
  const scale = token.texture?.scaleX
  const style: TokenStyle = { ...(scale && scale !== 1 ? { scale } : {}), ...(token.ring ? { ring: token.ring } : {}) }
  return Object.keys(style).length ? style : undefined
}

/** A creature from its token, read through its Actor. */
export function creatureOf(token: TokenFile, actor: WorldDocument | null): CreatureDef {
  const own = token.flags?.playtable ?? {}
  const base = actor ? actorMovement(actor) : null
  const moves = token.delta ? movementOf({ ...(base ? { walk: base.speed, ...base.speeds } : {}), ...token.delta.system.attributes.movement }) : base
  const { speed, speeds } = moves ?? movementOf({})
  const statBlock = actor ? actorStatBlock(actor) : (own.statBlock ?? null)
  const disposition = dispositionOf(token.disposition)
  return {
    id: token._id, name: token.name, kind: actor ? actorKind(actor) : (own.kind ?? 'npc'), x: token.x, y: token.y,
    facing: facingOfRotation(token.rotation), speed,
    ...(Object.keys(speeds).length ? { speeds } : {}), events: own.events ?? [], ...(own.hireable ? { hireable: true } : {}),
    ...(own.rideable ? { rideable: true } : {}), ...(own.trained === undefined ? {} : { trained: own.trained }),
    ...(token.texture?.src ? { token: token.texture.src } : {}), ...(own.figure ? { figure: own.figure } : {}),
    ...(styleOf(token) ? { style: styleOf(token) } : {}),
    ...(disposition ? { disposition } : {}), ...(statBlock ? { statBlock } : {}), ...(token.actorId ? { actorId: token.actorId } : {}),
    ...(token.hidden ? { hidden: true } : {}),
  }
}

const sameSpeeds = (a: { speed: number; speeds: OwnSpeeds }, b: { speed: number; speeds: OwnSpeeds }): boolean =>
  a.speed === b.speed && JSON.stringify(Object.entries(a.speeds).sort()) === JSON.stringify(Object.entries(b.speeds).sort())

/**
 * A creature's token, with what it holds apart from its Actor: none of what its Actor says alike, all of it with no Actor to
 * read; and as wide and deep as its size makes it, `size` squares, where that is not Foundry's one.
 */
export function tokenOf(creature: CreatureDef, actor: WorldDocument | null, size = 1): TokenFile {
  const scale = creature.style?.scale
  const moves = { speed: creature.speed, speeds: creature.speeds ?? {} }
  const own = actor ? !sameSpeeds(moves, actorMovement(actor)) : true
  const source = actor ? actorSource(actor) : null
  const playtable = {
    ...(creature.events.length ? { events: creature.events } : {}), ...(creature.hireable ? { hireable: true } : {}),
    ...(creature.rideable ? { rideable: true } : {}), ...(creature.trained === undefined ? {} : { trained: creature.trained }),
    ...(creature.figure ? { figure: creature.figure } : {}), ...(source ? { source } : {}),
    ...(actor ? {} : { kind: creature.kind, ...(creature.statBlock ? { statBlock: creature.statBlock } : {}) }),
  }
  return {
    _id: creature.id, name: creature.name, actorId: creature.actorId ?? null, actorLink: false, x: creature.x, y: creature.y,
    rotation: rotationOfFacing(creature.facing), ...(creature.disposition ? { disposition: DISPOSITION_NUMBER[creature.disposition] } : {}),
    ...(creature.hidden ? { hidden: true } : {}), ...(size === 1 ? {} : { width: size, height: size }),
    ...(creature.token || scale ? { texture: { ...(creature.token ? { src: creature.token } : {}), ...(scale ? { scaleX: scale, scaleY: scale } : {}) } } : {}),
    ...(creature.style?.ring ? { ring: creature.style.ring } : {}),
    ...(own ? { delta: { system: { attributes: { movement: { walk: moves.speed, ...moves.speeds } } } } } : {}),
    ...(Object.keys(playtable).length ? { flags: { playtable } } : {}),
  }
}
