/**
 * How a token is drawn (owner, 2026-11-30: "like Foundry, users should be able to adjust their exact token settings"), as a
 * Foundry token keeps it: its picture's scale (`texture.scaleX`/`scaleY`, one for both here) and its Dynamic Token Ring
 * (`ring`): whether it is drawn, its ring's and its background's colors, and the picture's scale inside it. With the ring
 * off, the picture stands as it is, cut out against nothing.
 */
export type TokenStyle = {
  scale?: number
  ring?: { enabled?: boolean; colors?: { ring?: string; background?: string }; subject?: { scale?: number } }
}

/** A token's style as drawn: every setting given, a picture's own or else its default. */
export type DrawnStyle = { scale: number; ring: boolean; ringColor: string; background: string; subject: number }
