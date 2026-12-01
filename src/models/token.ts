/**
 * How a token is drawn (owner, 2026-11-30: "like Foundry, users should be able to adjust their exact token settings"), as a
 * Foundry token keeps it: its picture's scale (`texture.scaleX`/`scaleY`, one for both here) and its Dynamic Token Ring
 * (`ring`): whether it is drawn, its ring's and its background's colors, and the picture's scale inside it. With the ring
 * off, the picture stands as it is, cut out against nothing.
 */
import { SPRITE_PICTURE } from '../constants/sprites.ts'

export type TokenStyle = {
  scale?: number
  ring?: { enabled?: boolean; colors?: { ring?: string; background?: string }; subject?: { scale?: number } }
}

/** A token's scale and its ring's subject scale, least and most, as Foundry bounds them. */
export const TOKEN_SCALE = { least: 0.25, most: 3 }
export const SUBJECT_SCALE = { least: 0.5, most: 3 }

/** The ring's colors where a token names none. */
export const RING_COLORS = { ring: '#f4f1f8', background: '#3d1f4a' }

/** A token's style as drawn: every setting given, a picture's own or else its default. */
export type DrawnStyle = { scale: number; ring: boolean; ringColor: string; background: string; subject: number }

/**
 * A token's style as drawn: the ring on, by default, for the 1-Bit Pack's 2D actors, which need its background and ring, and off
 * for any other picture, as Foundry's ring is (owner, 2026-11-30).
 */
export function drawnStyle(picture: string | null, style: TokenStyle | undefined): DrawnStyle {
  return {
    scale: style?.scale ?? 1,
    ring: style?.ring?.enabled ?? (picture !== null && SPRITE_PICTURE.test(picture)),
    ringColor: style?.ring?.colors?.ring ?? RING_COLORS.ring,
    background: style?.ring?.colors?.background ?? RING_COLORS.background,
    subject: style?.ring?.subject?.scale ?? 1,
  }
}
