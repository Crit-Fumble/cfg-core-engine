/**
 * The rings drawn at the feet of characters and creatures (map-scene.ts), as Foundry's token borders: one round
 * each one selected and a wider one round each target, so both show on one creature, in its disposition's color and
 * carried by its pawn so they go where it goes; and the ring of a point of the ground selected, a thing or a way, in
 * the rails' glow.
 */
import { Mesh, MeshBasicMaterial, RingGeometry, type Object3D } from 'three'
import type { Disposition } from '../models/disposition.ts'
import type { Ground } from '../models/view.ts'

/** A selection with no disposition, such as a thing, is ringed in the rails' glow. */
export const SELECTED_COLOR = 0xa855f7
/** A character or a creature selected or targeted is ringed in its disposition's color, as Foundry's token borders are. */
const DISPOSITION_COLOR: Readonly<Record<Disposition, number>> = { friendly: 0x22c55e, neutral: 0xeab308, hostile: 0xef4444, secret: 0x9ca3af }
const SIZES = { selected: { inner: 0.3, outer: 0.44 }, target: { inner: 0.46, outer: 0.54 } } as const
/** How high over the floor each ring is drawn, under the pawn's feet and over its shadow. */
const LIFT = { selected: 0.04, target: 0.06 } as const
const SEGMENTS = 32

type Kind = keyof typeof SIZES

/** A character's or a creature's pawn as its rings need it: what carries them, and how it stands toward the players. */
type Ringed = { body: Object3D; disposition: Disposition }

export type Rings = {
  /** Rings these characters and creatures as selected, by id, or a point of the ground; null, nothing. */
  select(mark: { actors: readonly string[] } | Ground | null): void
  /** Rings these characters and creatures as targets, by id. */
  target(ids: readonly string[]): void
  /** A pawn drawn anew takes the rings it should carry. */
  drawn(id: string, pawn: Ringed): void
  dispose(): void
}

export function createRings(root: Object3D, pawnOf: (id: string) => Ringed | undefined): Rings {
  const shapes = { selected: ringOf('selected'), target: ringOf('target') }
  const skins = new Map((Object.keys(DISPOSITION_COLOR) as Disposition[]).map(each => [each, new MeshBasicMaterial({ color: DISPOSITION_COLOR[each] })]))
  const groundSkin = new MeshBasicMaterial({ color: SELECTED_COLOR })
  const ground = new Mesh(shapes.selected, groundSkin)
  ground.rotation.x = -Math.PI / 2
  const marked = { selected: new Map<string, Mesh>(), target: new Map<string, Mesh>() }
  const ids: Record<Kind, readonly string[]> = { selected: [], target: [] }

  function carry(kind: Kind, id: string, pawn: Ringed): void {
    const ring = marked[kind].get(id) ?? new Mesh(shapes[kind])
    ring.material = skins.get(pawn.disposition)!
    ring.rotation.x = -Math.PI / 2
    ring.position.set(0, LIFT[kind], 0)
    marked[kind].set(id, ring)
    pawn.body.add(ring)
  }

  function mark(kind: Kind, now: readonly string[]): void {
    ids[kind] = now
    for (const ring of marked[kind].values()) ring.removeFromParent()
    for (const id of now) {
      const pawn = pawnOf(id)
      if (pawn) carry(kind, id, pawn)
    }
  }

  return {
    select(selected) {
      ground.removeFromParent()
      if (selected && !('actors' in selected)) {
        ground.position.set(selected.x, LIFT.selected, selected.z)
        root.add(ground)
      }
      mark('selected', selected && 'actors' in selected ? selected.actors : [])
    },
    target: now => mark('target', now),
    drawn(id, pawn) {
      for (const kind of ['selected', 'target'] as const) if (ids[kind].includes(id)) carry(kind, id, pawn)
    },
    dispose() {
      for (const each of [shapes.selected, shapes.target, groundSkin, ...skins.values()]) each.dispose()
    },
  }
}

function ringOf(kind: Kind): RingGeometry {
  return new RingGeometry(SIZES[kind].inner, SIZES[kind].outer, SEGMENTS)
}
