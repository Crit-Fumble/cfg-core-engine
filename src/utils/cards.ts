/**
 * Card stacks as Foundry v13 keeps them (owner, 2026-11-30: doc sheets): a Cards document of a `type`, a deck, a hand or a
 * pile, holding its `cards`, each with its `faces` (a name and a picture each), the `face` it shows (null for its back), its
 * `back`, whether it is `drawn` from its deck, and the deck it came from (`origin`). A card dealt or drawn from a deck stays in
 * it marked drawn, and a copy of it, by the same id, goes where it was dealt; passed on from a hand or a pile, it leaves.
 * The preset deck is Kenney's Playing Cards Pack (CC0, PlayTable's browser/public/kenney/playing-cards/).
 */
import type { DrawMode } from '../types/cards.ts'
import type { WorldDocument } from '../types/documents.ts'
import type { EveryOf } from '../types/lists.ts'
import { isFileLink } from './files.ts'

export type CardFace = { name?: string; img?: string | null; text?: string }
export type Card = {
  _id: string
  name?: string
  suit?: string
  value?: number | null
  faces?: CardFace[]
  face?: number | null
  back?: CardFace
  drawn?: boolean
  origin?: string | null
  sort?: number
  [field: string]: unknown
}
export const STACK_TYPES = ['deck', 'hand', 'pile'] as const
export type StackType = (typeof STACK_TYPES)[number]
const drawModes = ['top', 'bottom', 'random'] as const
export const DRAW_MODES: EveryOf<DrawMode, typeof drawModes> = drawModes
/** The most cards one deal, draw or pass moves. */
export const MOST_MOVED = 200

const PLAYING_CARDS = 'kenney/playing-cards/cards'
const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as const
const RANKS = ['A', '02', '03', '04', '05', '06', '07', '08', '09', '10', 'J', 'Q', 'K'] as const
const RANK_NAME: Readonly<Record<string, string>> = { A: 'Ace', J: 'Jack', Q: 'Queen', K: 'King' }

const isCard = (value: unknown): value is Card => Boolean(value) && typeof value === 'object' && typeof (value as { _id?: unknown })._id === 'string'

/** A stack's kind, a deck where it says none Foundry knows. */
export const stackType = (stack: WorldDocument): StackType => ((STACK_TYPES as readonly unknown[]).includes(stack.type) ? stack.type as StackType : 'deck')

/** A stack's cards, in their order, the top first. */
export const cardsOf = (stack: WorldDocument): Card[] =>
  (Array.isArray(stack.cards) ? stack.cards.filter(isCard) : []).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0))

/** What a card shows: its face's, or its back's while it shows none. */
export const shownFace = (card: Card): CardFace => (typeof card.face === 'number' ? card.faces?.[card.face] ?? {} : card.back ?? {})

/** A card's name as it shows: its face's, or the card's own, its back hiding it. */
export const cardName = (card: Card): string =>
  (typeof card.face === 'number' ? shownFace(card).name || card.name : card.back?.name) || card.name || 'A card'

/** The picture a card shows, where it is one PlayTable may load: the preset deck's, or a member's file; null for any other. */
export function cardPicture(card: Card): string | null {
  const img = shownFace(card).img
  return typeof img === 'string' && (img.startsWith(`${PLAYING_CARDS}/`) || isFileLink(img, 'image')) ? img : null
}

/** A card turned over, as Foundry's flip: its back to its first face, each face to the next, the last to its back. */
export function flipped(card: Card): Card {
  const faces = card.faces?.length ?? 0
  const face = typeof card.face === 'number' ? (card.face + 1 < faces ? card.face + 1 : null) : faces ? 0 : null
  return { ...card, face }
}

/** Which of a deck's cards not drawn are taken, `count` of them, from where `how` says; `rng` is a die of so many sides. */
export function taken(cards: readonly Card[], count: number, how: DrawMode, rng: (sides: number) => number): Card[] {
  const free = cards.filter(card => !card.drawn)
  if (how === 'bottom') return free.slice(-count).reverse()
  if (how === 'top') return free.slice(0, count)
  const pool = [...free]
  const chosen: Card[] = []
  while (chosen.length < count && pool.length) chosen.push(pool.splice(rng(pool.length) - 1, 1)[0]!)
  return chosen
}

/** Cards in a new order, as Foundry's shuffle sets each a new sort. */
export function shuffled(cards: readonly Card[], rng: (sides: number) => number): Card[] {
  const order = [...cards]
  for (let index = order.length - 1; index > 0; index--) {
    const other = rng(index + 1) - 1
    ;[order[index], order[other]] = [order[other]!, order[index]!]
  }
  return order.map((card, index) => ({ ...card, sort: (index + 1) * 10 }))
}

/** The preset deck: the fifty-two cards and two jokers of Kenney's Playing Cards Pack, face down, each its own new id. */
export function standardDeck(newId: () => string): Card[] {
  const back = { name: 'Card back', img: `${PLAYING_CARDS}/card_back.png` }
  const cards: Card[] = SUITS.flatMap(suit => RANKS.map((rank, index): Card => {
    const name = `${RANK_NAME[rank] ?? String(Number(rank))} of ${suit[0]!.toUpperCase()}${suit.slice(1)}`
    return { _id: '', name, suit, value: index + 1, faces: [{ name, img: `${PLAYING_CARDS}/card_${suit}_${rank}.png` }], face: null, back }
  }))
  for (const colour of ['red', 'black'] as const) {
    const name = `${colour === 'red' ? 'Red' : 'Black'} Joker`
    cards.push({ _id: '', name, suit: 'joker', value: null, faces: [{ name, img: `${PLAYING_CARDS}/card_joker_${colour}.png` }], face: null, back })
  }
  return cards.map((card, index) => ({ ...card, _id: newId(), drawn: false, sort: (index + 1) * 10 }))
}
