import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HIT, ofType } from '../../testing/system.ts'
import { GM, hallWithCreatures, turnsUntil } from '../../testing/world.ts'

const WOLF = 'test/hall/wolf'
const KEEPER = 'test/hall/keeper'
const hitPoints = (value: number) => [{ label: 'Hit Points', short: 'HP', kind: 'pool', value, max: 10 }]

test('a Game Master drives a creature to hit a character: on its turn the hit is taken at once, and its bars go to who may see them', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 6, y: 1 })
  gm.say({ t: 'control', id: WOLF })
  assert.ok(ofType(gm.inbox, 'verbs').at(-1)?.verbs.some(verb => verb.id === 'hit'), 'whoever drives the wolf is told what it may do')
  gm.say({ t: 'target', id: ada.id })
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.equal(ofType(ada.inbox, 'actor.add').find(add => add.actor.id === WOLF)?.actor.disposition, 'hostile', 'attacking her, it turns hostile')
  assert.ok(ofType(ada.inbox, 'encounter').at(-1)?.encounter, 'and the fight starts at once')
  turnsUntil(ada.inbox, WOLF, { [ada.id]: ada, [bo.id]: bo })
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text.startsWith('hits')), false, 'nothing is taken before its turn')
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  const hit = ofType(ada.inbox, 'log').find(line => line.text.startsWith('hits'))
  assert.deepEqual(hit, { t: 'log', id: WOLF, name: 'Gray wolf', text: 'hits ada\'s character.' }, 'on its turn, the hit is taken at once')
  assert.deepEqual(ofType(ada.inbox, 'bars').at(-1), { t: 'bars', id: ada.id, bars: hitPoints(10 - HIT) })
  assert.deepEqual(ofType(gm.inbox, 'bars').filter(bars => bars.id === ada.id).at(-1)?.bars, hitPoints(10 - HIT), 'and the Game Master sees them')
  assert.equal(ofType(bo.inbox, 'bars').some(bars => bars.id === ada.id), false, 'another player does not')
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'Your Go is spent this turn.' }, 'once a turn')
  gm.say({ t: 'turn.end' })
  turnsUntil(ada.inbox, WOLF, { [ada.id]: ada, [bo.id]: bo })
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.deepEqual(ofType(ada.inbox, 'bars').at(-1)?.bars, hitPoints(10 - 2 * HIT), 'and again on its next turn')
})

test('one who directs the scene is told in a fight what the verbs of the creature they drive would come to on its target, and why, as things change', () => {
  const { join } = hallWithCreatures()
  const [ada, bo, gm] = [join('ada'), join('bo'), join('gm', GM)]
  const aim = (inbox = gm.inbox) => ofType(inbox, 'verbs').at(-1)?.aim
  gm.say({ t: 'place', id: ada.id, x: 6, y: 1 })
  gm.say({ t: 'control', id: WOLF })
  gm.say({ t: 'target', id: ada.id })
  assert.equal(aim(), undefined, 'out of a fight, a hostile verb starts one, and rolls nothing')
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  const beside = { label: 'Harder', tone: 'amber', why: 'ada\'s character is beside it' }
  assert.deepEqual(aim(), { id: ada.id, name: 'ada\'s character', away: '5 ft', foreseen: [{ verb: 'hit', with: 'Hands', notes: [beside] }] })
  // What changes on its target, or round it, is told at once.
  gm.say({ t: 'status', id: ada.id, status: 'dazed', on: true })
  assert.deepEqual(aim()?.foreseen[0]?.notes, [{ label: 'Easier', tone: 'green', why: 'ada\'s character is dazed' }, beside])
  gm.say({ t: 'place', id: ada.id, x: 3, y: 1 })
  assert.deepEqual([aim()?.away, aim()?.foreseen], ['20 ft', []], 'out of its reach, nothing')
  // A player is not told: what would change a roll may be more than their character knows.
  ada.say({ t: 'target', id: WOLF })
  assert.deepEqual([ofType(ada.inbox, 'verbs').at(-1)?.targets, aim(ada.inbox), aim(bo.inbox)], [[WOLF], undefined, undefined])
})

test('a player targets one, or with add, as Foundry\'s Shift-click, several, the first its target; add again takes one away', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada')
  const targets = () => ofType(ada.inbox, 'verbs').at(-1)?.targets
  ada.say({ t: 'target', id: WOLF })
  ada.say({ t: 'target', id: KEEPER, add: true })
  assert.deepEqual(targets(), [WOLF, KEEPER])
  ada.say({ t: 'target', id: WOLF, add: true })
  assert.deepEqual(targets(), [KEEPER], 'the wolf taken away, the keeper is the target')
  ada.say({ t: 'target', id: WOLF })
  assert.deepEqual(targets(), [WOLF], 'without add, the one alone')
  ada.say({ t: 'target', id: null })
  assert.deepEqual(targets(), [])
})

test('a creature brought to 0 dies and is gone from its map; a character down lies down, and her turns pass at once', () => {
  const { world, join, run } = hallWithCreatures()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 6, y: 1 })
  ada.say({ t: 'target', id: WOLF })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  ada.say({ t: 'turn.end' })
  // Fighting by itself, the wolf bites back on its turn.
  run(2)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter?.turn, ada.id)
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.deepEqual(ofType(ada.inbox, 'actor.remove').at(-1), { t: 'actor.remove', id: WOLF }, 'the wolf, at 5 Hit Points, falls to the second hit')
  assert.equal(world.creatureAt(WOLF), null)
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.targets, [], 'and nobody aims at it any more')
  assert.equal(ofType(ada.inbox, 'log').filter(line => line.text === 'hits Gray wolf.').length, 2)
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null, 'with no foe left, the fight is over')
  // The innkeeper, driven by the Game Master, beats her down: down, she may do nothing, and her turns pass by themselves.
  ada.say({ t: 'select', cost: 'go', verb: 'dash' })
  gm.say({ t: 'place', id: KEEPER, x: 5, y: 1 })
  gm.say({ t: 'control', id: KEEPER })
  gm.say({ t: 'target', id: ada.id })
  gm.say({ t: 'select', cost: 'go', verb: 'hit' })
  for (let round = 0; round < 4 && ofType(ada.inbox, 'encounter').at(-1)?.encounter; round++) {
    turnsUntil(ada.inbox, KEEPER, { [ada.id]: ada })
    gm.say({ t: 'select', cost: 'go', verb: 'hit' })
    gm.say({ t: 'turn.end' })
  }
  assert.deepEqual(ofType(ada.inbox, 'bars').at(-1)?.bars, hitPoints(0))
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1), { t: 'verbs', verbs: [], selected: {}, targets: [], effects: [], status: 'down' })
  assert.deepEqual(ofType(gm.inbox, 'actor.down'), [{ t: 'actor.down', id: ada.id, down: true, fallen: true }], 'everyone there sees her fall, once')
  assert.equal(ofType(ada.inbox, 'encounter').at(-1)?.encounter, null, 'with none of the party up, the fight is over')
  const cy = join('cy')
  assert.equal(ofType(cy.inbox, 'zone').at(-1)?.actors.find(actor => actor.id === ada.id)?.down, true, 'and one who comes later sees her lying')
  gm.say({ t: 'control', id: null })
  gm.say({ t: 'rest', id: ada.id, kind: 'long' })
  gm.say({ t: 'rest', id: cy.id, kind: 'long' })
  run(6)
  assert.deepEqual(ofType(cy.inbox, 'actor.down').at(-1), { t: 'actor.down', id: ada.id, down: false, fallen: false }, 'rested, she gets up')
})

test('one who directs the scene brings a fallen character back, as a Foundry Game Master edits its Hit Points; nobody else may', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada', { state: { hp: 0 } })
  const bo = join('bo')
  const gm = join('gm', GM)
  bo.say({ t: 'revive', id: ada.id })
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'is brought back.'), false)
  gm.say({ t: 'revive', id: ada.id })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'is brought back.'))
  assert.equal(ofType(ada.inbox, 'verbs').at(-1)?.status, 'up')
})

test('a player puts what their character carries in its hand, a Game Master what a creature does; nobody else may, and those who see it are told', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  ada.say({ t: 'equip', id: ada.id, item: 'Stick', place: 'hand' })
  assert.deepEqual(ofType(ada.inbox, 'gear').at(-1)?.gear.items[0]?.at, ['hand'])
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'holds a Stick.' })
  assert.deepEqual(ofType(gm.inbox, 'gear').filter(gear => gear.id === ada.id).at(-1)?.gear.items[0]?.at, ['hand'], 'the Game Master sees it')
  bo.say({ t: 'equip', id: ada.id, item: 'Stick', place: null })
  assert.deepEqual(ofType(ada.inbox, 'gear').at(-1)?.gear.items[0]?.at, ['hand'], 'another player may not touch it')
  gm.say({ t: 'equip', id: WOLF, item: 'Stick', place: 'hand' })
  assert.deepEqual(ofType(gm.inbox, 'gear').filter(gear => gear.id === WOLF).at(-1)?.gear.items[0]?.at, ['hand'])
  ada.say({ t: 'equip', id: ada.id, item: 'Sword', place: 'hand' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'It carries no Sword.' })
})

test('one who directs the scene reads a character\'s sheet, sets its Hit Points and gives a creature what to carry, by hand; nobody else may', () => {
  const { join } = hallWithCreatures()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  bo.say({ t: 'sheet', id: ada.id })
  bo.say({ t: 'bar', id: ada.id, bar: 'HP', value: 1 })
  assert.equal(ofType(bo.inbox, 'sheet').length, 0)
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text.startsWith('has 1')), false, 'a player changes nothing by hand')
  gm.say({ t: 'sheet', id: ada.id })
  assert.deepEqual(ofType(gm.inbox, 'sheet').at(-1),
    { t: 'sheet', id: ada.id, sheet: { title: 'ada\'s character', subtitle: 'A test character', sections: [] } })
  gm.say({ t: 'bar', id: ada.id, bar: 'HP', value: 4 })
  assert.deepEqual(ofType(ada.inbox, 'log').at(-1), { t: 'log', id: ada.id, text: 'has 4 Hit Points now.' })
  assert.deepEqual(ofType(ada.inbox, 'bars').at(-1)?.bars, hitPoints(4), 'her bars follow')
  gm.say({ t: 'give', id: WOLF, item: 'Stick', count: 2 })
  assert.deepEqual(ofType(gm.inbox, 'log').at(-1), { t: 'log', id: WOLF, name: 'Gray wolf', text: 'is given 2 × Stick.' })
  gm.say({ t: 'give', id: ada.id, item: 'Sword', count: 1 })
  assert.deepEqual(ofType(gm.inbox, 'notice').at(-1), { t: 'notice', text: 'Only a Stick is given here.' })
})
