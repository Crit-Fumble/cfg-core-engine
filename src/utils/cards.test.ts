import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cardName, cardPicture, flipped, standardDeck, taken, type Card } from './cards.ts'

let ids = 0
const newId = (): string => `card${String(++ids).padStart(12, '0')}`

test('the preset deck is Kenney\'s fifty-two cards and two jokers, face down; a card flips through its faces to its back', () => {
  const deck = standardDeck(newId)
  assert.equal(deck.length, 54)
  assert.equal(new Set(deck.map(card => card._id)).size, 54)
  const ace = deck[0]!
  assert.equal(cardName(ace), 'Card back', 'face down, its back shows')
  assert.equal(cardPicture(ace), 'kenney/playing-cards/cards/card_back.png')
  const up = flipped(ace)
  assert.equal(cardName(up), 'Ace of Spades')
  assert.equal(cardPicture(up), 'kenney/playing-cards/cards/card_spades_A.png')
  assert.equal(flipped(up).face, null, 'its one face turned again shows its back')
  assert.equal(cardPicture({ _id: 'x', face: 0, faces: [{ img: 'cards/dark-gold/ace.webp' }] }), null, 'a picture from Foundry\'s own folders is not loaded')
  const cards: Card[] = deck.slice(0, 4).map((card, index) => ({ ...card, drawn: index === 0 }))
  assert.deepEqual(taken(cards, 2, 'top', () => 1).map(card => card._id), [cards[1]!._id, cards[2]!._id], 'drawn cards are passed over')
  assert.deepEqual(taken(cards, 1, 'bottom', () => 1).map(card => card._id), [cards[3]!._id])
})
