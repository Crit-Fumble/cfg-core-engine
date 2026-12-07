import { SPRITE_PICTURE } from '../config/sprites.ts'
import { RING_COLORS } from '../config/token.ts'
import type { DrawnStyle, TokenStyle } from '../types/token.ts'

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
