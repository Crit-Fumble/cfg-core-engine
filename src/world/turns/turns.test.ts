import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ENGINE_SETTINGS, SETTING } from '../../config/settings.ts'
import { settingOf } from '../../utils/settings.ts'
import type { GameMap } from '../../types/map/map.ts'
import { testMap } from '../../testing/maps.ts'
import { BEAT_MS } from './beats.ts'
import { TURN_STEP_MS } from './movement.ts'
import { ofType, type Inbox } from '../../testing/system.ts'
import type { EventCommand } from '../../types/events.ts'
import { EAST, GM, GOBLIN, KEEPER, ROUND_MS, WALK_MS, WEST, arena, arenaMap, contentOf, eventOf, makeWorld, turnsUntil } from '../../testing/world.ts'

const FIELD_GOBLIN = 'test/field/goblin'
/** The world's turn timer and time to answer a reaction, in seconds, as the settings leave them. */
const TURN_SECONDS = Number(settingOf(ENGINE_SETTINGS, {}, SETTING.turnTimer))
const REACTION_MS = Number(settingOf(ENGINE_SETTINGS, {}, SETTING.reactionTime)) * 1000

/** A long hall, 30 squares by 2, with a goblin 11 squares from where characters arrive: in its sight, and far from its other end. */
function field(): GameMap {
  const row = `#${'.'.repeat(30)}#`
  return {
    ...testMap({ id: 'field', legend: { '.': 'floor', '#': 'wall' }, rows: ['#'.repeat(32), row, row, '#'.repeat(32)] }),
    creatures: [{ id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 12, y: 1, facing: WEST, speed: 30, events: [] }],
  }
}

const encounterOf = (inbox: Inbox) => ofType(inbox, 'encounter').at(-1)?.encounter ?? null
const notices = (inbox: Inbox) => ofType(inbox, 'notice').map(notice => notice.text)

test('on its turn a character moves as far as its turn\'s movement goes, a Dash as far again; out of its turn it neither moves nor acts', () => {
  const { world, join, wait } = makeWorld(contentOf(field()))
  const ada = join('ada')
  const cy = join('cy')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: cy.id, x: 28, y: 2 })
  world.tick()
  const encounter = encounterOf(ada.inbox)
  assert.deepEqual(encounter?.order.map(one => one.id), [ada.id, FIELD_GOBLIN], 'cy, far off, is not in it')
  assert.equal(encounter?.turn, ada.id)
  for (let x = 2; x <= 7; x++) {
    ada.step(x, 1, EAST)
    wait(TURN_STEP_MS)
  }
  assert.deepEqual(world.at(ada.id), { x: 7, y: 1, facing: EAST }, 'six squares, each quick to show')
  assert.deepEqual(ofType(ada.inbox, 'turn').at(-1)?.turn?.ways.walk, { left: 0, square: 1 })
  ada.step(8, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 7, y: 1, facing: EAST })
  assert.equal(notices(ada.inbox).at(-1), 'You have no movement left this turn.')
  assert.deepEqual(ofType(ada.inbox, 'position').at(-1), { t: 'position', x: 7, y: 1, facing: EAST }, 'and she is put back')
  // Meanwhile cy, in no fight, walks at the pace of the world's clock.
  cy.step(27, 2, WEST)
  wait(WALK_MS)
  cy.step(26, 2, WEST)
  assert.deepEqual(world.at(cy.id), { x: 26, y: 2, facing: WEST })
  // A Dash, taken at once, gives as much movement again; her one cost spent, she may take nothing else.
  ada.say({ t: 'select', cost: 'go', verb: 'dash' })
  assert.deepEqual(ofType(ada.inbox, 'verbs').at(-1)?.selected, { go: 'dash' }, 'what she took is what she has selected this turn')
  for (let x = 8; x <= 11; x++) {
    ada.step(x, 1, EAST)
    wait(TURN_STEP_MS)
  }
  assert.deepEqual(world.at(ada.id), { x: 11, y: 1, facing: EAST }, 'up to the goblin')
  ada.say({ t: 'target', id: FIELD_GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.equal(notices(ada.inbox).at(-1), 'Your Go is spent this turn.')
  ada.say({ t: 'turn.end' })
  assert.equal(encounterOf(ada.inbox)?.turn, FIELD_GOBLIN)
  ada.step(10, 1, WEST)
  assert.equal(notices(ada.inbox).at(-1), 'Wait for your turn.')
  ada.say({ t: 'select', cost: 'go', verb: 'wave' })
  assert.equal(notices(ada.inbox).at(-1), 'Wait for your turn.')
})

test('when the world\'s turn timer runs out the character takes the system\'s verb for doing nothing, and the turn passes; with no timer it waits', () => {
  const timed = makeWorld(contentOf(field()), { [SETTING.turnTimer]: '30' })
  const ada = timed.join('ada')
  timed.world.tick()
  assert.equal(encounterOf(ada.inbox)?.msLeft, 30_000)
  timed.run(29)
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
  timed.run(1)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'searches.'))
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'runs out of time, and takes Search.'), 'and the game log says why')
  assert.equal(encounterOf(ada.inbox)?.turn, FIELD_GOBLIN)

  const untimed = makeWorld(contentOf(field()), { [SETTING.turnTimer]: 'none' })
  const bo = untimed.join('bo')
  untimed.world.tick()
  assert.equal(encounterOf(bo.inbox)?.msLeft, null)
  untimed.run(2 * TURN_SECONDS)
  assert.equal(encounterOf(bo.inbox)?.turn, bo.id, 'it is still hers')

  const usual = makeWorld(contentOf(field()))
  const cy = usual.join('cy')
  usual.world.tick()
  assert.equal(encounterOf(cy.inbox)?.msLeft, TURN_SECONDS * 1000, 'a world that sets none has the engine\'s own')
})

test('one who comes into sight waits for the next round to join; a director ends anyone\'s turn and breaks a tie, a player only ends their own', () => {
  const { world, join } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  world.tick()
  const bo = join('bo')
  // Bo comes in on her square, and nobody may end a turn in another's space: she steps off it first.
  ada.step(2, 1, EAST)
  ada.say({ t: 'turn.end' })
  assert.deepEqual(encounterOf(ada.inbox)?.waiting, [{ id: bo.id, name: 'bo\'s character' }], 'bo, beside her, waits')
  bo.step(2, 2, EAST)
  assert.equal(notices(bo.inbox).at(-1), 'You join the fight as the next round begins.')
  const told = ada.inbox.length
  bo.say({ t: 'turn.end' })
  assert.equal(ofType(ada.inbox.slice(told), 'encounter').length, 0, 'a player may not end another\'s turn')
  gm.say({ t: 'turn.end' })
  const next = encounterOf(ada.inbox)
  assert.deepEqual([next?.round, next?.waiting, next?.order.length], [2, [], 3], 'the Game Master ends the goblin\'s, and bo joins as round 2 begins')
  gm.say({ t: 'encounter.order', ids: [GOBLIN] })
  assert.deepEqual(encounterOf(ada.inbox)?.order[0]?.id, GOBLIN, 'a director puts the goblin first')
  ada.say({ t: 'encounter.order', ids: [ada.id] })
  assert.deepEqual(encounterOf(ada.inbox)?.order[0]?.id, GOBLIN, 'a player may not')
})

test('one that starts a fight hidden surprises its foes: they roll Initiative surprised', () => {
  const { world, join, run } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 4, y: 4 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 4 })
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  run(6)
  gm.say({ t: 'place', id: ada.id, x: 4, y: 2 })
  gm.say({ t: 'place', id: GOBLIN, x: 6, y: 2 })
  world.tick()
  assert.equal(encounterOf(ada.inbox), null, 'hidden, she is not seen')
  ada.say({ t: 'target', id: GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  const goblin = encounterOf(ada.inbox)?.order.find(one => one.id === GOBLIN)
  assert.deepEqual([goblin?.initiative, goblin?.surprised], [5, true])
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === GOBLIN && line.text === 'rolls Initiative: 5.'))
})

test('on its turn another\'s square is open to an ally and closed to a foe; a turn cannot end by choice in another\'s space', () => {
  const { world, join, wait } = arena()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: bo.id, x: 1, y: 2 })
  world.tick()
  turnsUntil(ada.inbox, ada.id, { [bo.id]: bo })
  gm.say({ t: 'place', id: GOBLIN, x: 3, y: 1 })
  ada.step(2, 1, EAST)
  wait(TURN_STEP_MS)
  ada.step(3, 1, EAST)
  assert.equal(notices(ada.inbox).at(-1), 'Someone is in the way.')
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST })
  wait(TURN_STEP_MS)
  ada.step(1, 2, WEST)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 2, facing: WEST }, 'bo\'s square is open to her')
  ada.say({ t: 'turn.end' })
  assert.equal(notices(ada.inbox).at(-1), 'A turn cannot end in another creature\'s space: move out of it first.')
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
  wait(TURN_STEP_MS)
  ada.step(2, 2, EAST)
  ada.say({ t: 'turn.end' })
  assert.notEqual(encounterOf(ada.inbox)?.turn, ada.id, 'out of it, she may')
})

test('a turn that runs out in another\'s space ends all the same, and the system says what that does', () => {
  const { world, join, wait, run } = arena()
  const ada = join('ada')
  const bo = join('bo')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: bo.id, x: 2, y: 1 })
  world.tick()
  turnsUntil(ada.inbox, ada.id, { [bo.id]: bo })
  wait(TURN_STEP_MS)
  ada.step(2, 1, EAST)
  run(TURN_SECONDS)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === ada.id && line.text === 'stands in another\'s square.'))
  assert.notEqual(encounterOf(ada.inbox)?.turn, ada.id)
})

test('a follower nobody drives is driven by its leader\'s player for its turn, and given back as its turn ends', () => {
  const { world, join, run } = arena()
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: KEEPER, x: 2, y: 1 })
  gm.say({ t: 'follow', id: KEEPER, leader: ada.id })
  world.tick()
  assert.deepEqual(encounterOf(ada.inbox)?.order.map(one => one.id), [ada.id, GOBLIN, KEEPER], 'it fights on her side')
  ada.say({ t: 'turn.end' })
  for (let beat = 0; beat < 20 && encounterOf(ada.inbox)?.turn === GOBLIN; beat++) run(1)
  assert.equal(encounterOf(ada.inbox)?.turn, KEEPER)
  assert.deepEqual(ofType(ada.inbox, 'controlling').at(-1), { t: 'controlling', id: KEEPER }, 'she drives it')
  assert.equal(ofType(ada.inbox, 'turn').at(-1)?.turn?.actor, KEEPER)
  ada.say({ t: 'turn.end' })
  assert.deepEqual(ofType(ada.inbox, 'controlling').at(-1), { t: 'controlling', id: null }, 'and lets it go')
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
})

/** Ada and a goblin the Game Master drives side by side in a fight, on the goblin's turn: she hit it once on hers. */
function besideAGoblin(settings: Readonly<Record<string, string>> = {}) {
  const made = arena(settings)
  const { join, world } = made
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 7, y: 1 })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 1 })
  gm.say({ t: 'control', id: GOBLIN })
  ada.say({ t: 'target', id: GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  ada.say({ t: 'turn.end' })
  world.tick()
  assert.equal(encounterOf(ada.inbox)?.turn, GOBLIN)
  return { ...made, ada, gm }
}

const opportunityAttacks = (inbox: Inbox) => ofType(inbox, 'log').filter(line => line.text === 'makes an Opportunity Attack on Goblin.').length

test('a character whose reach a foe leaves is asked whether to take its Opportunity Attack; the foe waits meanwhile', () => {
  const { ada, gm, wait, world } = besideAGoblin()
  gm.step(9, 1, EAST)
  const asked = ofType(ada.inbox, 'reaction.ask').at(-1)
  assert.deepEqual(asked && { ...asked, id: '' }, {
    t: 'reaction.ask', id: '', actor: ada.id, label: 'Opportunity Attack', by: GOBLIN, byName: 'Goblin', msLeft: REACTION_MS,
  })
  wait(TURN_STEP_MS)
  gm.step(10, 1, EAST)
  assert.equal(notices(gm.inbox).at(-1), 'Wait while the others react.')
  ada.say({ t: 'reaction.answer', id: asked!.id, take: true })
  assert.equal(opportunityAttacks(ada.inbox), 1)
  assert.deepEqual(ofType(ada.inbox, 'reaction.gone').at(-1), { t: 'reaction.gone', id: asked!.id })
  assert.equal(world.creatureAt(GOBLIN), null, 'its second hit kills the goblin')
})

test('one who cannot see a foe leave its reach is not asked about an Opportunity Attack: it needs sight', () => {
  const { ada, gm } = besideAGoblin()
  gm.say({ t: 'status', id: ada.id, status: 'blind', on: true })
  gm.step(9, 1, EAST)
  assert.equal(ofType(ada.inbox, 'reaction.ask').length, 0)
  assert.equal(notices(gm.inbox).includes('Wait while the others react.'), false)
})

test('a reaction nobody answers in time is let go; a player who says so takes their reactions by themselves', () => {
  const first = besideAGoblin()
  first.gm.step(9, 1, EAST)
  first.run(REACTION_MS / 1000)
  assert.equal(opportunityAttacks(first.ada.inbox), 0)
  assert.equal(ofType(first.ada.inbox, 'reaction.gone').length, 1)
  first.wait(TURN_STEP_MS)
  first.gm.step(10, 1, EAST)
  assert.deepEqual(first.world.creatureAt(GOBLIN), { x: 10, y: 1, facing: EAST }, 'the goblin goes on')

  const second = besideAGoblin()
  second.ada.say({ t: 'reactions', mode: 'auto' })
  second.gm.step(9, 1, EAST)
  assert.equal(ofType(second.ada.inbox, 'reaction.ask').length, 0)
  assert.equal(opportunityAttacks(second.ada.inbox), 1)
})

test('one an Opportunity Attack drops is back in the square it left, and its turn is over', () => {
  const { world, join } = arena()
  const ada = join('ada', { state: { hp: 3 } })
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 7, y: 1 })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 1 })
  world.tick()
  ada.step(6, 1, WEST)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === GOBLIN && line.text === 'makes an Opportunity Attack on ada\'s character.'),
    'the goblin takes it by itself')
  assert.deepEqual(world.at(ada.id), { x: 7, y: 1, facing: WEST })
  assert.equal(ofType(ada.inbox, 'actor.down').at(-1)?.down, true)
  assert.equal(encounterOf(ada.inbox), null, 'with none of the party up, the fight is over')
})

test('the world\'s settings give a follower\'s turn to a Game Master directing the scene, or to the follower itself', () => {
  for (const [how, driven] of [['director', true], ['self', false]] as const) {
    const { world, join } = arena({ [SETTING.followers]: how })
    const ada = join('ada')
    const gm = join('gm', GM)
    gm.say({ t: 'place', id: KEEPER, x: 2, y: 1 })
    gm.say({ t: 'follow', id: KEEPER, leader: ada.id })
    world.tick()
    ada.say({ t: 'turn.end' })
    gm.say({ t: 'turn.end' })
    assert.equal(encounterOf(ada.inbox)?.turn, KEEPER)
    assert.equal(ofType(gm.inbox, 'controlling').at(-1)?.id === KEEPER, driven, `${how}: the Game Master drives it`)
    assert.equal(ofType(ada.inbox, 'controlling').some(each => each.id === KEEPER), false, `${how}: its leader's player does not`)
  }
})

test('the world\'s settings give a commanded creature\'s turn to its commander, who is cued', () => {
  const { world, join } = arena({ [SETTING.commanded]: 'commander' })
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'command', id: GOBLIN, on: true })
  ada.say({ t: 'target', id: GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  world.tick()
  ada.say({ t: 'turn.end' })
  assert.equal(encounterOf(ada.inbox)?.turn, GOBLIN)
  assert.deepEqual(ofType(gm.inbox, 'cue').at(-1), { t: 'cue', actor: GOBLIN, why: 'Its turn in the fight has come.', by: null })
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: GOBLIN })
})

test('the world\'s settings ask a Game Master directing the scene about a creature\'s reaction, give the time to answer, and take what nobody answers', () => {
  const { world, join, run } = arena({ [SETTING.creatureReactions]: 'director', [SETTING.reactionTime]: '10', [SETTING.unanswered]: 'take' })
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 7, y: 1 })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 1 })
  world.tick()
  ada.step(6, 1, WEST)
  const asked = ofType(gm.inbox, 'reaction.ask').at(-1)
  assert.deepEqual(asked && [asked.actor, asked.msLeft], [GOBLIN, 10_000], 'the Game Master is asked about the goblin\'s')
  run(10)
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === GOBLIN && line.text === 'makes an Opportunity Attack on ada\'s character.'),
    'unanswered, it is taken')
})

test('the world\'s settings say how far a hostile creature notices a character and starts a fight', () => {
  const near = makeWorld(contentOf(field()), { [SETTING.noticeFeet]: '30' })
  const ada = near.join('ada')
  near.world.tick()
  assert.equal(encounterOf(ada.inbox), null, '11 squares off is past 30 feet')
  const far = makeWorld(contentOf(field()), { [SETTING.noticeFeet]: '60' })
  const bo = far.join('bo')
  far.world.tick()
  assert.ok(encounterOf(bo.inbox))
})

test('in an encounter one\'s turn ends, as the game system says, as it ends it, before the next one\'s starts', () => {
  const { world, join } = makeWorld(contentOf(field()))
  const ada = join('ada', { state: { counts: true } })
  world.tick()
  ada.say({ t: 'turn.end' })
  const told = ofType(ada.inbox, 'log').filter(line => line.id === ada.id).map(line => line.text).filter(text => text.endsWith('a turn.'))
  assert.deepEqual(told, ['starts a turn.', 'ends a turn.'])
  assert.equal(encounterOf(ada.inbox)?.turn, FIELD_GOBLIN)
})

/** The long hall with a goblin whose events say these steps each round. */
function rallying(commands: EventCommand[]): GameMap {
  const map = field()
  return { ...map, creatures: map.creatures.map(each => ({ ...each, events: [eventOf('rally', { on: 'round' }, commands)] })) }
}

test('a creature\'s events set off each round run as each of its turns starts in a fight, not as the world\'s rounds pass', () => {
  const { world, join, wait } = makeWorld(contentOf(rallying([{ do: 'say', text: 'For the clan!' }])))
  const ada = join('ada')
  world.tick()
  const rallied = () => ofType(ada.inbox, 'log').filter(line => line.id === FIELD_GOBLIN && line.text === 'says, "For the clan!"').length
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
  wait(3 * ROUND_MS)
  world.tick()
  assert.equal(rallied(), 0, 'not yet its turn')
  ada.say({ t: 'turn.end' })
  assert.equal(rallied(), 1, 'its turn starts')
})

test('a creature\'s events for one coming near run in a fight too', () => {
  const map = field()
  const spot = eventOf('spot', { on: 'near', within: 3 }, [{ do: 'say', text: 'There!' }])
  const watchful = { ...map, creatures: map.creatures.map(each => ({ ...each, events: [spot] })) }
  const { world, join } = makeWorld(contentOf(watchful))
  const ada = join('ada')
  const gm = join('gm', GM)
  world.tick()
  assert.ok(encounterOf(ada.inbox))
  gm.say({ t: 'place', id: ada.id, x: 10, y: 1 })
  world.tick()
  assert.ok(ofType(ada.inbox, 'log').some(line => line.id === FIELD_GOBLIN && line.text === 'says, "There!"'))
})

test('where a creature\'s events send it, its turn goes, in place of the tactic it fights by', () => {
  const { world, join, wait } = makeWorld(contentOf(rallying([{ do: 'flee' }])))
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: FIELD_GOBLIN, x: 4, y: 1 })
  world.tick()
  gm.say({ t: 'turn.end' })
  for (let beat = 0; beat < 12; beat++) {
    wait(BEAT_MS)
    world.tick()
  }
  assert.equal(world.creatureAt(FIELD_GOBLIN)?.x, 7, 'three squares from her, it runs east, until it is 6 away, and its turn ends there')
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
})

test('what one chose while exploring is not carried into a fight: it waits for its first turn with nothing taken', () => {
  const { world, join } = makeWorld(contentOf(field()))
  const ada = join('ada', { state: { quick: 5 } })
  ada.say({ t: 'select', cost: 'go', verb: 'ponder' })
  world.tick()
  assert.equal(encounterOf(ada.inbox)?.turn, FIELD_GOBLIN, 'the goblin is quicker')
  assert.deepEqual(world.fights.verbs.selectedOf(world.seats.player(ada.id)!), [], 'her Ponder is let go')
})

test('Hide goes by sight alone, however far: a goblin too far off to notice her for a fight still sees her in the light', () => {
  const { world, join, run } = makeWorld(contentOf(field()), { [SETTING.noticeFeet]: '30' })
  const ada = join('ada')
  world.tick()
  assert.equal(encounterOf(ada.inbox), null)
  ada.say({ t: 'select', cost: 'go', verb: 'hide' })
  run(ROUND_MS / 1000)
  assert.equal(notices(ada.inbox).at(-1), 'A foe sees you.')
})

test('in an encounter a hazard is judged as each of one\'s turns starts there, not as the world\'s rounds pass', () => {
  const map = { ...field(), regions: [{ id: 'ice', name: 'Ice', level: 0, area: { x: 1, y: 1, width: 2, height: 2 }, events: [], hazard: 'ice' }] }
  const { world, join, wait } = makeWorld(contentOf(map))
  const ada = join('ada')
  const gm = join('gm', GM)
  world.tick()
  const told = () => ofType(ada.inbox, 'log').filter(line => line.id === ada.id && line.text.includes('ice')).map(line => line.text)
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
  assert.deepEqual(told(), ['steps onto the ice.', 'slips on the ice (1).'], 'onto it, then her first turn starts there')
  wait(3 * ROUND_MS)
  world.tick()
  assert.equal(told().length, 2, 'the world\'s rounds pass her by')
  ada.say({ t: 'turn.end' })
  turnsUntil(ada.inbox, ada.id, { [FIELD_GOBLIN]: gm })
  assert.equal(told().at(-1), 'slips on the ice (2).', 'her next turn')
})

test('a verb that costs movement wants that much left: one lying down gets up for half its turn\'s movement, before it has moved too far', () => {
  const { world, join, wait } = makeWorld(contentOf(field()))
  const ada = join('ada', { state: { lying: true } })
  world.tick()
  assert.equal(encounterOf(ada.inbox)?.turn, ada.id)
  for (let x = 2; x <= 5; x++) {
    ada.step(x, 1, EAST)
    wait(TURN_STEP_MS)
  }
  ada.say({ t: 'select', cost: 'up', verb: 'rise' })
  assert.equal(notices(ada.inbox).at(-1), 'You have not enough movement left for that.', 'four squares moved, and rising takes three of six')
  assert.equal(ofType(ada.inbox, 'log').some(line => line.text === 'gets up.'), false)
})

test('a creature lying down on its own turn gets up first, its movement the less for it', () => {
  const { world, join, run } = makeWorld(contentOf({ ...field(), creatures: field().creatures.map(each => ({ ...each, statBlock: 'lying' })) }))
  const ada = join('ada')
  world.tick()
  ada.say({ t: 'turn.end' })
  run(1)
  const lines = ofType(ada.inbox, 'log').filter(line => line.id === FIELD_GOBLIN).map(line => line.text)
  assert.deepEqual(lines, ['rolls Initiative: 10.', 'gets up.'], 'the first thing it does on its turn')
  run(10)
  assert.deepEqual(world.creatureAt(FIELD_GOBLIN)?.x, 12 - 9, 'three squares of six, and six more for its Dash: one short of her, where twelve would reach')
})

test('a player starts no rest while a fight is on', () => {
  const { world, join } = makeWorld(contentOf(field()))
  const ada = join('ada', { state: { hp: 4 } })
  world.tick()
  assert.ok(encounterOf(ada.inbox))
  ada.say({ t: 'rest', id: ada.id, kind: 'long' })
  assert.equal(notices(ada.inbox).at(-1), 'Not while a fight is on.')
})

test('a Large foe is in reach from beside any square of its space, and stepping away from there draws an Opportunity Attack', () => {
  // The goblin made Large: its space 2 by 2 from 8, 1; Ada beside its south-east square, two squares from its north-west one.
  const map = arenaMap()
  map.creatures = map.creatures.map(each => (each.id === 'goblin' ? { ...each, statBlock: 'large' } : each))
  const { join, world } = makeWorld(contentOf(map))
  const ada = join('ada')
  const gm = join('gm', GM)
  gm.say({ t: 'place', id: ada.id, x: 10, y: 2 })
  gm.say({ t: 'place', id: GOBLIN, x: 8, y: 1 })
  gm.say({ t: 'control', id: GOBLIN })
  ada.say({ t: 'target', id: GOBLIN })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  ada.say({ t: 'select', cost: 'go', verb: 'hit' })
  assert.ok(ofType(ada.inbox, 'log').some(line => line.text === 'hits Goblin.'), 'in reach of its far square')
  assert.equal(notices(ada.inbox).includes('Your target is out of reach.'), false)
  ada.say({ t: 'turn.end' })
  world.tick()
  assert.equal(encounterOf(ada.inbox)?.turn, GOBLIN)
  gm.step(7, 1, WEST)
  assert.equal(ofType(ada.inbox, 'reaction.ask').at(-1)?.label, 'Opportunity Attack', 'its space left her reach')
})
