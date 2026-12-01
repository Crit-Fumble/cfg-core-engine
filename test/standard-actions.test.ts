import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ofType } from '../src/testing/system.ts'
import { MOST_ON_LEVEL } from '../src/world/templates.ts'
import { GM, GOBLIN, KEEPER, ROUND_MS, SOUTH, arena, arenaMap, contentOf, makeWorld, turnsUntil } from '../src/testing/world.ts'

const hiddenOf = (inbox: Parameters<typeof ofType>[0], id: string) => ofType(inbox, 'actor.hidden').filter(each => each.id === id).at(-1)?.hidden

test('hidden from every foe\'s sight, a character hides: its side sees it faint, a hostile creature does not fight it; a search finds it', () => {
  const { join, run } = arena()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  // Bo stands apart from her, as nobody may end a turn in another's space.
  gm.say({ t: 'place', id: bo.id, x: 2, y: 2 })
  // The goblin sees her, and the fight is on: on her turn, in its sight, she may not hide.
  run(1)
  turnsUntil(ada.inbox, ada.id, { [bo.id]: bo })
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  assert.deepEqual(ofType(ada.inbox, 'notice').at(-1), { t: 'notice', text: 'A foe sees you.' })
  gm.say({ t: 'encounter.end' })
  // Behind the wall she does.
  gm.say({ t: 'place', id: ada.id, x: 4, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 4 })
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  run(ROUND_MS / 1000)
  assert.equal(hiddenOf(ada.inbox, ada.id), 'faint')
  assert.equal(hiddenOf(bo.inbox, ada.id), 'faint', 'another of the party sees her faint')
  assert.equal(hiddenOf(gm.inbox, ada.id), 'faint')
  // Round the wall's end, the goblin walks past and does not see her to fight her.
  gm.say({ t: 'place', id: GOBLIN, x: 4, y: 2 })
  run(2 * ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'hits ada\'s character.'), false)
  ada.say({ t: 'say', text: 'Over here!' })
  assert.equal(hiddenOf(bo.inbox, ada.id), null, 'speaking aloud, she gives herself away')
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  run(ROUND_MS / 1000)
  // A hidden creature is not drawn for the party at all, and a search finds it.
  gm.say({ t: 'control', id: GOBLIN })
  gm.say({ t: 'select', cost: 'go', verb: 'hide' })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 4 })
  run(ROUND_MS / 1000)
  assert.equal(ofType(bo.inbox, 'actor.remove').at(-1)?.id, GOBLIN, 'out of the party\'s sight, it is not drawn for them at all')
  assert.equal(hiddenOf(gm.inbox, GOBLIN), 'faint')
  gm.say({ t: 'place', id: bo.id, x: 7, y: 2 })
  bo.say({ t: 'select', cost: 'go', verb: 'search' })
  run(ROUND_MS / 1000)
  assert.equal(hiddenOf(bo.inbox, GOBLIN), null, 'found, it is drawn again for everyone')
  assert.equal(hiddenOf(gm.inbox, GOBLIN), null)
})

test('cover is measured from the one acting to its target: the wall between cuts it off whole, and from beside it, nothing', () => {
  // The arena's wall stands at squares 5, 3 and 5, 4: the innkeeper east of it, and Ada west of it, then beside it.
  for (const [x, said] of [[4, 'Innkeeper is studied, 1 of it blocked and 0 behind others.'], [7, 'Innkeeper is studied.']] as const) {
    const { join, run } = arena()
    const ada = join('ada')
    const gm = join('gm', GM)
    // The goblin, held by the Game Master, starts no fight.
    gm.say({ t: 'control', id: GOBLIN })
    gm.say({ t: 'place', id: ada.id, x, y: 4 })
    gm.say({ t: 'place', id: KEEPER, x: 6, y: 4 })
    ada.say({ t: 'target', id: KEEPER })
    ada.say({ t: 'select', cost: 'go', verb: 'study' })
    run(ROUND_MS / 1000)
    assert.equal(ofType(gm.inbox, 'improvised').at(-1)?.text, said)
  }
})

test('a shove pushes its target as far away as the system says, while there is room; what a study or an urging comes to waits for the GM', () => {
  const { world, join, run } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: GOBLIN, x: 9, y: 4 })
  gm.say({ t: 'control', id: GOBLIN })
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'place', id: KEEPER, x: 1, y: 4 })
  ada.say({ t: 'target', id: KEEPER })
  ada.say({ t: 'select', cost: 'go', verb: 'study' })
  run(ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'bars').some(bars => bars.id === KEEPER), false, 'studying shows her nothing of itself')
  assert.equal(ofType(gm.inbox, 'improvised').at(-1)?.text, 'Innkeeper is studied.', 'what she recalls is the GM\'s to say')
  ada.say({ t: 'select', cost: 'go', verb: 'urge' })
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'That is nothing your character can do now.', 'a verb with options is taken as one of them')
  ada.say({ t: 'select', cost: 'go', verb: 'urge/kindly' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'urges Innkeeper kindly.'))
  assert.equal(ofType(gm.inbox, 'improvised').at(-1)?.text, 'Innkeeper is urged with kindly (15) and does as urged: what it does is yours to say.',
    'with no event for it, a success waits for the GM')
  // Won over, as an event's Set disposition would have it, so shoving it starts no fight.
  world.creatures.turn(KEEPER, 'friendly')
  // Shoved from the east, the innkeeper is pushed west, into the wall: it stays. From the north it goes two squares south.
  ada.say({ t: 'select', cost: 'go', verb: 'shove' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === KEEPER && line.text === 'has nowhere to be pushed to.'))
  gm.say({ t: 'place', id: KEEPER, x: 2, y: 2 })
  gm.say({ t: 'place', id: ada.id, x: 2, y: 1 })
  ada.say({ t: 'move', x: 2, y: 1, facing: SOUTH })
  ada.say({ t: 'select', cost: 'go', verb: 'shove' })
  run(ROUND_MS / 1000)
  const moves = ofType(ada.inbox, 'actor.move').filter(move => move.id === KEEPER).slice(-2).map(move => [move.x, move.y])
  assert.deepEqual(moves, [[2, 3], [2, 4]])
})

test('one who directs the scene sets a status on a creature, as Foundry\'s token HUD does; everyone on the map sees it, and a player may not', () => {
  const { join } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  ada.say({ t: 'status', id: KEEPER, status: 'dazed', on: true })
  assert.equal(ofType(ada.inbox, 'actor.statuses').length, 0, 'a player sets none')
  gm.say({ t: 'status', id: KEEPER, status: 'dazed', on: true })
  assert.deepEqual(ofType(ada.inbox, 'actor.statuses').at(-1), { t: 'actor.statuses', id: KEEPER, statuses: ['dazed'] })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === KEEPER && line.text === 'is dazed.'))
  const bo = join('bo')
  assert.deepEqual(ofType(bo.inbox, 'actor.statuses').at(-1)?.statuses, ['dazed'], 'one who comes in later is told')
  gm.say({ t: 'status', id: KEEPER, status: 'dazed', on: false })
  assert.deepEqual(ofType(ada.inbox, 'actor.statuses').at(-1)?.statuses, [])
})

test('a verb with an area of effect is taken on those standing on the squares the game system lays; ' +
  'what a system leaves to a Game Master waits for one', () => {
  const { join, run } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'control', id: GOBLIN })
  gm.say({ t: 'place', id: KEEPER, x: 4, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 4, y: 3 })
  ada.say({ t: 'target', id: KEEPER })
  ada.say({ t: 'select', cost: 'go', verb: 'blast' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'blasts Goblin and Innkeeper.'), 'both beside the target, its square too')
  ada.say({ t: 'select', cost: 'go', verb: 'ponder' })
  run(ROUND_MS / 1000)
  assert.deepEqual(ofType(gm.inbox, 'improvised').at(-1)?.text, 'Ponder: what does it learn?')
})

test('an urging sets off the creature\'s events that fit its way and how it went; those decide, and the Game Master is not asked', () => {
  const trigger = { on: 'influenced' as const, ways: ['Kindly'], result: 'success' as const }
  const won = { conditions: [], trigger, commands: [{ do: 'say' as const, text: 'Very well.' }] }
  const map = arenaMap()
  map.creatures = map.creatures.map(each => (each.id === 'keeper' ? { ...each, events: [{ id: 'won', name: 'Won over', pages: [won] }] } : each))
  const { join, run } = makeWorld(contentOf(map))
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'place', id: KEEPER, x: 1, y: 4 })
  ada.say({ t: 'target', id: KEEPER })
  ada.say({ t: 'select', cost: 'go', verb: 'urge/sternly' })
  run(ROUND_MS / 1000)
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text.includes('Very well')), false, 'a failure, and another way: it does not fit')
  ada.say({ t: 'select', cost: 'go', verb: 'urge/kindly' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text.includes('Very well.')), 'its event decides')
  assert.equal(ofType(gm.inbox, 'improvised').length, 0, 'and no Game Master is asked')
})

test('an area of effect takes in a Large creature when any square of its space is on it, and its blast reaches round its whole space', () => {
  // The goblin made Large, its space 2 by 2 from 6, 2: its north-west square two from the template's, its south-west one beside it.
  const map = arenaMap()
  map.creatures = map.creatures.map(each => (each.id === 'goblin' ? { ...each, statBlock: 'large' } : each))
  const { join, run } = makeWorld(contentOf(map))
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 2 })
  gm.say({ t: 'place', id: KEEPER, x: 9, y: 4 })
  ada.say({ t: 'template.place', template: { t: 'circle', x: 5.5, y: 4.5, distance: 5, direction: 0 } })
  ada.say({ t: 'select', cost: 'go', verb: 'blast' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'blasts Goblin.'), 'on the squares round 5, 4, its square at 6, 3 among them')
})

test('measured templates, as Foundry\'s: anyone places one, its author or one who directs takes it away, a Game Master clears them; ' +
  'an area verb is aimed at its player\'s newest', () => {
  const { join, run, world } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 2, y: 4 })
  gm.say({ t: 'place', id: KEEPER, x: 6, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 3 })
  ada.say({ t: 'template.place', template: { t: 'circle', x: 6.5, y: 4.5, distance: 7, direction: 0 } })
  const placed = ofType(gm.inbox, 'templates').at(-1)?.templates ?? []
  assert.deepEqual(placed.map(each => [each.t, each.distance, each.author]), [['circle', 5, ada.id]], 'everyone on the level is told; its feet in fives')
  // No creature targeted: the area is laid where her template is.
  ada.say({ t: 'select', cost: 'go', verb: 'blast' })
  run(ROUND_MS / 1000)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'blasts Goblin and Innkeeper.'), 'aimed at the template, no target needed')
  ada.say({ t: 'template.place', template: { t: 'ray', x: 2, y: 4, distance: 30, direction: 90 } })
  const ray = ofType(ada.inbox, 'templates').at(-1)!.templates.at(-1)!
  gm.say({ t: 'template.remove', id: ray.id })
  assert.equal(ofType(ada.inbox, 'templates').at(-1)?.templates.length, 1, 'one who directs takes one away')
  ada.say({ t: 'template.clear' })
  assert.equal(ofType(ada.inbox, 'templates').at(-1)?.templates.length, 1, 'a player may not clear them')
  gm.say({ t: 'template.clear' })
  assert.deepEqual(ofType(ada.inbox, 'templates').at(-1)?.templates, [])
  assert.deepEqual(world.keep().templates, {}, 'the table keeps what is left')
  const circle = { t: 'circle', x: 3.5, y: 3.5, distance: 5, direction: 0 } as const
  for (let n = 0; n < MOST_ON_LEVEL; n++) ada.say({ t: 'template.place', template: circle })
  ada.say({ t: 'template.place', template: circle })
  assert.equal(ofType(ada.inbox, 'templates').at(-1)?.templates.length, MOST_ON_LEVEL)
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'This level holds as many templates as it may.')
})
