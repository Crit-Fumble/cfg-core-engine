import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Intent } from '../../types/protocol/protocol.ts'
import { ofType, type Inbox } from '../../testing/system.ts'
import { GM, GOBLIN, KEEPER, ROUND_MS, arena, hallWithCreatures, turnsUntil } from '../../testing/world.ts'

const WOLF = 'test/hall/wolf'
const HIT_IT: Intent = { do: 'take', cost: 'go', verb: 'hit', target: null }
const meant = (inbox: Inbox, id: string) => ofType(inbox, 'means').filter(each => each.id === id).map(each => each.means)
const said = (inbox: Inbox, id: string) => ofType(inbox, 'log').filter(line => line.id === id && !line.text.startsWith('rolls Initiative')).map(line => line.text)
const notices = (inbox: Inbox) => ofType(inbox, 'notice').map(notice => notice.text)

test('a commander is told what a creature may do, and one it is to hit starts a fight: on its turn it walks up and hits them, those who direct the scene told before', () => {
  const { join, run } = hallWithCreatures()
  const [ada, bot, gm] = [join('ada'), join('bot', GM), join('gm', GM)]
  bot.say({ t: 'command', id: WOLF, on: true })
  const offers = ofType(bot.inbox, 'offers')
  assert.deepEqual([offers.length, offers[0]?.actor, offers[0]?.verbs.some(verb => verb.id === 'hit')], [1, WOLF, true])
  assert.equal(ofType(gm.inbox, 'offers').length, 0, 'its commander alone')
  bot.say({ t: 'intent', actor: WOLF, intent: { ...HIT_IT, target: ada.id } })
  const means = { name: 'Gray wolf', text: 'Hands at ada\'s character', target: ada.id }
  for (const { inbox } of [bot, gm]) assert.deepEqual(meant(inbox, WOLF), [means])
  assert.equal(ofType(ada.inbox, 'means').length, 0, 'a player is told nothing of it')
  assert.ok(ofType(ada.inbox, 'encounter').at(-1)?.encounter, 'the fight starts at once')
  turnsUntil(ada.inbox, WOLF, { [ada.id]: ada })
  assert.deepEqual(said(ada.inbox, WOLF).filter(text => text.startsWith('hits')), [], 'nothing before its turn')
  // One who comes in meanwhile is told too.
  assert.deepEqual(meant(join('late', GM).inbox, WOLF), [means])
  run(10)
  assert.deepEqual(said(ada.inbox, WOLF).filter(text => text.startsWith('hits')), ['hits ada\'s character.'])
  assert.deepEqual(meant(gm.inbox, WOLF), [means, null], 'done, it means nothing more')
})

test('on its turn a creature takes what it is meant to in place of what it would by itself, on whom its commander says', () => {
  const { world, join, run } = arena()
  const [ada, bo, bot] = [join('ada'), join('bo'), join('bot', GM)]
  bot.say({ t: 'place', id: ada.id, x: 8, y: 1 })
  bot.say({ t: 'place', id: bo.id, x: 7, y: 2 })
  world.tick()
  bot.say({ t: 'command', id: GOBLIN, on: true })
  bot.say({ t: 'intent', actor: GOBLIN, intent: { do: 'take', cost: 'go', verb: 'wave', target: bo.id } })
  turnsUntil(ada.inbox, GOBLIN, { [ada.id]: ada, [bo.id]: bo })
  run(3)
  assert.deepEqual(said(ada.inbox, GOBLIN), ['waves at bo\'s character.'], 'not the hit on ada, beside it, that it would take by itself')
})

test('out of a fight, a verb that starts none is taken once, at the round\'s end', () => {
  const { join, wait, world } = hallWithCreatures()
  const [ada, bot] = [join('ada'), join('bot', GM)]
  bot.say({ t: 'place', id: ada.id, x: 2, y: 2 })
  bot.say({ t: 'command', id: WOLF, on: true })
  bot.say({ t: 'intent', actor: WOLF, intent: { do: 'take', cost: 'go', verb: 'ponder', target: null } })
  assert.deepEqual(meant(bot.inbox, WOLF), [{ name: 'Gray wolf', text: 'Ponder', target: null }])
  for (let round = 0; round < 3; round++) {
    wait(ROUND_MS)
    world.tick()
  }
  assert.deepEqual(said(ada.inbox, WOLF), ['ponders.'])
  assert.deepEqual(meant(bot.inbox, WOLF).at(-1), null)
})

test('what a creature means to do is over once another takes it over, or its commander sends it elsewhere or gives it up', () => {
  const { join, world, wait } = arena()
  const [ada, bot, gm] = [join('ada'), join('bot', GM), join('gm', GM)]
  const plan = (): void => {
    bot.say({ t: 'command', id: KEEPER, on: true })
    bot.say({ t: 'intent', actor: KEEPER, intent: { do: 'take', cost: 'go', verb: 'wave', target: ada.id } })
    assert.deepEqual(meant(gm.inbox, KEEPER).at(-1), { name: 'Innkeeper', text: 'Wave on ada\'s character', target: ada.id })
  }
  const over = (why: string): void => {
    wait(100)
    world.tick()
    assert.equal(meant(gm.inbox, KEEPER).at(-1), null, why)
  }
  plan()
  gm.say({ t: 'control', id: KEEPER })
  over('taken over')
  bot.say({ t: 'intent', actor: KEEPER, intent: { do: 'take', cost: 'go', verb: 'wave', target: ada.id } })
  over('and not its commander\'s to say while someone drives it')
  gm.say({ t: 'control', id: null })
  plan()
  bot.say({ t: 'intent', actor: KEEPER, intent: { do: 'stay' } })
  over('told to stay')
  plan()
  bot.say({ t: 'command', id: KEEPER, on: false })
  over('given up')
})

test('a commander is told why a creature will not take what they say, and nobody else says what it takes', () => {
  const { join } = arena()
  const [ada, bot, gm] = [join('ada'), join('bot', GM), join('gm', GM)]
  bot.say({ t: 'command', id: KEEPER, on: true })
  bot.say({ t: 'intent', actor: KEEPER, intent: { do: 'take', cost: 'go', verb: 'fly', target: null } })
  assert.equal(notices(bot.inbox).at(-1), 'That is nothing Innkeeper can do now.')
  bot.say({ t: 'intent', actor: KEEPER, intent: { do: 'take', cost: 'go', verb: 'wave', target: null } })
  assert.equal(notices(bot.inbox).at(-1), 'Wave needs a target on its map.')
  for (const other of [ada, gm]) other.say({ t: 'intent', actor: KEEPER, intent: { do: 'take', cost: 'go', verb: 'ponder', target: null } })
  assert.equal(ofType(gm.inbox, 'means').length, 0)
})
