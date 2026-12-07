/**
 * What a map's scene (map-scene.ts) marks on its floor that is not drawn of the map: the square a character walks to, and while
 * building, where each of its creatures starts, each region on its level, and each light and sound.
 */
import { EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, PlaneGeometry, RingGeometry, type Object3D } from 'three'
import type { CreatureKind } from '../../types/creature.ts'
import type { GameMap } from '../../types/map/map.ts'
import { cellPoint } from '../cells.ts'

export const MARK = { inner: 0.3, outer: 0.44, color: 0xe0b057, lift: 0.02 }

/** Where each kind of creature starts is marked, while building, by a ring of this color. */
const START_COLOR: Readonly<Record<CreatureKind, number>> = { npc: 0x6fb3d9, animal: 0x7fc98a, monster: 0xd9534f }
/** A region on the level is marked, while building, by a faint sheet over its squares with its edge drawn; a light by a ring of lamplight. */
const REGION = { color: 0xb48cff, opacity: 0.16, lift: 0.04 }
const LAMP = { color: 0xffd36b, inner: 0.18, outer: 0.32, lift: 0.05 }
const SOUND_COLOR = 0x6fb3d9

/**
 * Marks on `root`, while building, where each of the map's creatures starts, each region on its level, and each light and sound;
 * returns what it made, to free.
 */
export function markBuilding(map: GameMap, root: Object3D): { dispose(): void }[] {
  const startRing = new RingGeometry(MARK.inner, MARK.outer, 24)
  const startSkins = new Map<CreatureKind, MeshBasicMaterial>()
  for (const creature of map.creatures) {
    let skin = startSkins.get(creature.kind)
    if (!skin) startSkins.set(creature.kind, (skin = new MeshBasicMaterial({ color: START_COLOR[creature.kind] })))
    const ring = new Mesh(startRing, skin)
    ring.rotation.x = -Math.PI / 2
    const middle = cellPoint(map.grid, creature)
    ring.position.set(middle.x, MARK.lift, middle.z)
    root.add(ring)
  }
  const regionSheet = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2)
  const regionEdge = new EdgesGeometry(regionSheet)
  const regionSkin = new MeshBasicMaterial({ color: REGION.color, transparent: true, opacity: REGION.opacity, depthWrite: false })
  const regionLine = new LineBasicMaterial({ color: REGION.color })
  for (const { area } of map.regions.filter(region => region.level === map.level)) {
    const marked = new Group().add(new Mesh(regionSheet, regionSkin), new LineSegments(regionEdge, regionLine))
    marked.scale.set(area.width, 1, area.height)
    marked.position.set(area.x + area.width / 2, REGION.lift, area.y + area.height / 2)
    root.add(marked)
  }
  // While building, each light is ringed; how the level is lit is shaded for one who directs it (fog.ts).
  const lampRing = new RingGeometry(LAMP.inner, LAMP.outer, 24).rotateX(-Math.PI / 2)
  const lampSkin = new MeshBasicMaterial({ color: LAMP.color })
  const soundSkin = new MeshBasicMaterial({ color: SOUND_COLOR })
  for (const [at, skin] of [...map.lights.map(each => [each, lampSkin] as const), ...map.sounds.map(each => [each, soundSkin] as const)]) {
    const ring = new Mesh(lampRing, skin)
    ring.position.set(cellPoint(map.grid, at).x, LAMP.lift, cellPoint(map.grid, at).z)
    root.add(ring)
  }
  return [startRing, ...startSkins.values(), regionSheet, regionEdge, regionSkin, regionLine, lampRing, lampSkin, soundSkin]
}
