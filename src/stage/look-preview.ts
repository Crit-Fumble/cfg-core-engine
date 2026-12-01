/**
 * A character's look on a stage of its own, as the game draws it: the person standing idle on a
 * disc, turning slowly, lit as the map is. For choosing a look while making a character. A player
 * who asks for reduced motion sees it stand still, facing them.
 */
import { CircleGeometry, DirectionalLight, Group, HemisphereLight, Mesh, MeshLambertMaterial } from 'three'
import type { Look } from '../models/creation.ts'
import { loadArt, type Art, type Character } from './art.ts'
import { createRenderHost, type Stage, type StageScene, type Unsupported } from './render-host.ts'

export type LookPreview = {
  /** Shows a look in place of the one on show. */
  show(look: Look): void
  dispose(): void
}

/** Turns a second, as a share of a whole turn. */
const TURN_PER_SECOND = 0.08
const DISC_RADIUS = 0.45
const DISC_COLOR = 0x3d1f4a
/** How far off the camera stands and how high, and the height it looks at, as shares of the person's height. */
const CAMERA = { away: 1.3, up: 0.7, at: 0.5 }
/** The same for a token on a pawn, in squares: far enough off that the token, most of a square wide, fits a narrow preview. */
const PAWN_CAMERA = { away: 1.6, up: 0.75, at: 0.48 }

/** `ready` is told once the art has loaded, or that it could not be: the preview needs the game's art. */
export function createLookPreview(element: HTMLElement, on: { unsupported(reason: Unsupported): void; ready(drawn: boolean): void }): LookPreview {
  const host = createRenderHost(element, on.unsupported)
  const turntable = new Group()
  const disc = new Mesh(new CircleGeometry(DISC_RADIUS, 48), new MeshLambertMaterial({ color: DISC_COLOR }))
  disc.rotation.x = -Math.PI / 2
  let art: Art | null = null
  let camera: Stage['camera'] | null = null
  let shown: Character | null = null
  let wanted: Look | null = null
  let disposed = false

  /** Stands the camera off as far as the look needs: a person framed by its height, a token on a pawn by its width. */
  function frame(look: Look | null): void {
    if (!camera) return
    if (look?.figure === 'pawn') {
      camera.position.set(0, PAWN_CAMERA.up, PAWN_CAMERA.away)
      camera.lookAt(0, PAWN_CAMERA.at, 0)
      return
    }
    const height = (art?.eyeHeight ?? 0.8) / 0.93
    camera.position.set(0, height * CAMERA.up, height * CAMERA.away)
    camera.lookAt(0, height * CAMERA.at, 0)
  }

  function put(look: Look): void {
    if (!art) return
    if (shown) turntable.remove(shown.root)
    shown = art.character('preview', look)
    turntable.add(shown.root)
    frame(look)
    host.invalidate()
  }

  const scene: StageScene = {
    init(stage) {
      const sun = new DirectionalLight(0xffffff, 1.6)
      sun.position.set(-1, 3, 2)
      stage.scene.add(disc, turntable, sun, new HemisphereLight(0xdfe6f0, 0x20242c, 1.2))
      camera = stage.camera
      frame(wanted)
    },
    tick(seconds) {
      if (!Number.isFinite(seconds)) return false
      shown?.update(seconds)
      turntable.rotation.y += seconds * TURN_PER_SECOND * Math.PI * 2
      return true
    },
    dispose() {
      for (const object of [...host.scene.children]) host.scene.remove(object)
      disc.geometry.dispose()
      disc.material.dispose()
    },
  }

  loadArt().then(loaded => {
    if (disposed) return
    art = loaded
    host.show(scene)
    if (wanted) put(wanted)
    on.ready(loaded !== null)
  }, () => on.ready(false))

  return {
    show(look) {
      wanted = look
      put(look)
    },
    dispose() {
      disposed = true
      host.dispose()
    },
  }
}
