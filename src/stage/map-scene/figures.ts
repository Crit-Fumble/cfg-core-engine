/**
 * How a pawn is drawn, for the pawns (pawns.ts): a capsule a ray picks it by, with the game's animated person standing in it when
 * there is art for one and else drawn with a nose; a shadow under it; see-through or solid, lying down or standing. The shapes and
 * skins every pawn shares are made once, and let go of with the scene.
 */
import {
  BoxGeometry, CapsuleGeometry, CircleGeometry, Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, type Material,
} from 'three'
import type { ActorView } from '../../types/protocol/server.ts'
import type { Art, Character } from '../art.ts'

/** A Medium creature in a 5-foot square: a little over half the square wide, its eyes near the top. */
const PAWN_RADIUS = 0.28
export const PAWN_HEIGHT = 1.05
export const EYE_HEIGHT = 0.9
/** How much of a hiding pawn shows, drawn for those who may see it. */
const FAINT_OPACITY = 0.4
/** How far a pawn lying down is raised, in squares, so its back rests on the floor rather than in it. */
const LYING_LIFT = 0.12
const NOSE = { width: 0.16, height: 0.12, depth: 0.2 }
const SELF_COLOR = 0xd9a441
const OTHER_COLOR = 0x6fb3d9
const NOSE_COLOR = 0x20242c

export type Figures = {
  /**
   * What is drawn of a character's or a creature's pawn: its body, the figure in it that lies down and that a ray picks, the person
   * drawn for it when there is art for one, and its shadow. `self` is the player's own.
   */
  make(actor: ActorView, self: boolean): { body: Group; figure: Group; character: Character | null; shadow: Mesh }
  /** Draws a pawn's figure see-through, or solid again: its parts take a faint copy of their skin, kept apart from every other pawn's. */
  fade(figure: Group, faint: boolean): void
  /** Lays a pawn's figure on its back across its square, or stands it up. */
  lay(figure: Group, down: boolean): void
  dispose(): void
}

/** How the pawns of a map's scene are drawn, with `art` or plain. */
export function createFigures(art: Art | null): Figures {
  const capsule = new CapsuleGeometry(PAWN_RADIUS, PAWN_HEIGHT - 2 * PAWN_RADIUS)
  // Under a character above the floor, a shadow, so how high it is reads from any angle.
  const shadowShape = new CircleGeometry(PAWN_RADIUS * 1.4, 24)
  const shadowSkin = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
  const nose = new BoxGeometry(NOSE.width, NOSE.height, NOSE.depth)
  const selfSkin = new MeshLambertMaterial({ color: SELF_COLOR })
  const otherSkin = new MeshLambertMaterial({ color: OTHER_COLOR })
  const noseSkin = new MeshLambertMaterial({ color: NOSE_COLOR })

  return {
    make(actor, self) {
      const body = new Group()
      const figure = new Group()
      // The capsule is what a ray picks a pawn by. With art it is not drawn, and a person stands in it.
      const trunk = new Mesh(capsule, self ? selfSkin : otherSkin)
      trunk.position.y = PAWN_HEIGHT / 2
      const character = art?.character(actor.id, actor.look) ?? null
      if (character) {
        trunk.visible = false
        figure.add(trunk, character.root)
      } else {
        // The nose sits on the pawn's north side, and the pawn turns clockwise from there.
        const face = new Mesh(nose, noseSkin)
        face.position.set(0, EYE_HEIGHT, -PAWN_RADIUS)
        figure.add(trunk, face)
      }
      body.add(figure)
      const shadow = new Mesh(shadowShape, shadowSkin)
      shadow.rotation.x = -Math.PI / 2
      return { body, figure, character, shadow }
    },

    fade(figure, faint) {
      figure.traverse(part => {
        if (!(part instanceof Mesh)) return
        const solid = part.userData.solid as Material | undefined
        if (faint && !solid) {
          const ghost = (part.material as Material).clone()
          Object.assign(ghost, { transparent: true, opacity: FAINT_OPACITY, depthWrite: false })
          part.userData.solid = part.material
          part.material = ghost
        } else if (!faint && solid) {
          ;(part.material as Material).dispose()
          part.material = solid
          delete part.userData.solid
        }
      })
    },

    lay(figure, down) {
      figure.rotation.x = down ? Math.PI / 2 : 0
      figure.position.set(0, down ? LYING_LIFT : 0, down ? -PAWN_HEIGHT / 2 : 0)
    },

    dispose() {
      for (const item of [capsule, nose, selfSkin, otherSkin, noseSkin, shadowShape, shadowSkin]) item.dispose()
    },
  }
}
