import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SETTING } from '../src/constants/settings.ts'
import { testMap } from '../src/testing/maps.ts'
import type { TableKept } from '../src/world/kept.ts'
import { TURN_STEP_MS } from '../src/world/turns.ts'
import type { AtTable } from '../src/world/world.ts'
import { ofType, type Inbox, type TestState } from '../src/testing/system.ts'
import { EAST, GM, LOOK, NORTH, ROOM, WEST, contentOf, makeWorld } from '../src/testing/world.ts'

/** A hall with a goblin in sight of where characters arrive, and a turn timer of half a minute. */
const HALL = {
  ...testMap({ id: 'hall', legend: { '.': 'floor', '#': 'wall' }, rows: ['##########', '#........#', '#........#', '##########'] }),
  creatures: [{ id: 'goblin', name: 'Goblin', kind: 'monster' as const, x: 6, y: 1, facing: WEST, speed: 30, events: [] }],
}
const GOBLIN = 'test/hall/goblin'
const TIMED = { [SETTING.turnTimer]: '30' }
const ADA = 'ada-character'

const encounterOf = (inbox: Inbox) => ofType(inbox, 'encounter').at(-1)?.encounter ?? null
/** What a table kept, as its store would read it back. */
const stored = (kept: TableKept): TableKept => JSON.parse(JSON.stringify(kept)) as TableKept

/** A fight in the hall, kept as its table keeps it, with ada on her turn: one square moved and 20 seconds left. */
function keptFight() {
  const known = new Map<string, AtTable>()
  const first = makeWorld(contentOf(HALL), TIMED, undefined, known)
  const ada = first.join('ada')
  first.world.tick()
  assert.equal(encounterOf(ada.inbox)?.turn, ADA)
  ada.step(2, 1, EAST)
  first.run(10)
  assert.equal(ofType(ada.inbox, 'turn').at(-1)?.turn?.ways.walk?.left, 5)
  return { kept: stored(first.world.keep()), known }
}

test('a table keeps its fight whole, and it comes back held: nothing in it moves until everyone in it is back', () => {
  const { kept, known } = keptFight()
  assert.deepEqual(kept.fights?.map(({ round, turn, msLeft, waiting }) => ({ round, turn, msLeft, waiting })),
    [{ round: 1, turn: 0, msLeft: 20_000, waiting: [] }])
  assert.deepEqual(kept.fights?.[0]?.members.map(member => member.id), [ADA, GOBLIN])

  const again = makeWorld(contentOf(HALL), TIMED, kept, known)
  const gm = again.join('gm', GM)
  const held = encounterOf(gm.inbox)
  assert.deepEqual(held && { held: held.held, turn: held.turn, msLeft: held.msLeft, round: held.round }, { held: true, turn: ADA, msLeft: 20_000, round: 1 })
  assert.deepEqual(again.world.at(ADA), { x: 2, y: 1, facing: EAST }, 'her character is on the map, her player away')
  again.run(60)
  assert.equal(encounterOf(gm.inbox)?.turn, ADA, 'held, its timer waits')

  const ada = again.join('ada')
  assert.equal(ada.id, ADA)
  const going = encounterOf(ada.inbox)
  assert.deepEqual(going && { held: going.held, turn: going.turn, msLeft: going.msLeft }, { held: undefined, turn: ADA, msLeft: 20_000 },
    'everyone back, it goes on')
  assert.equal(ofType(ada.inbox, 'turn').at(-1)?.turn?.ways.walk?.left, 5, 'her turn as it was, the movement she spent spent')
  again.run(19)
  assert.equal(encounterOf(ada.inbox)?.turn, ADA)
  again.run(1)
  assert.equal(encounterOf(ada.inbox)?.turn, GOBLIN, 'and its time runs out as it would have')
})

test('one who directs the scene goes on with a held fight; an away character\'s turn runs out on the timer, or they play it for its player', () => {
  const { kept, known } = keptFight()
  const again = makeWorld(contentOf(HALL), TIMED, kept, known)
  const gm = again.join('gm', GM)
  gm.say({ t: 'control', id: ADA })
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: ADA }, 'they play her character for her')
  gm.step(3, 1, EAST)
  assert.equal(ofType(gm.inbox, 'notice').at(-1)?.text, 'The fight waits for everyone in it to come back, or for a Game Master to go on with it.')
  gm.say({ t: 'encounter.resume' })
  assert.equal(encounterOf(gm.inbox)?.held, undefined)
  gm.step(3, 1, EAST)
  assert.deepEqual(again.world.at(ADA), { x: 3, y: 1, facing: EAST })
  gm.say({ t: 'turn.end' })
  assert.equal(encounterOf(gm.inbox)?.turn, GOBLIN)
  gm.say({ t: 'control', id: null })
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: null }, 'they let go')
  gm.say({ t: 'control', id: ADA })

  const ada = again.join('ada')
  assert.deepEqual(ofType(gm.inbox, 'controlling').at(-1), { t: 'controlling', id: null }, 'her player back, they let go')
  assert.equal(ada.id, ADA)

  const third = makeWorld(contentOf(HALL), TIMED, kept, known)
  const director = third.join('gm', GM)
  director.say({ t: 'encounter.resume' })
  third.run(20)
  assert.ok(ofType(director.inbox, 'log').some(line => line.id === ADA && line.text === 'runs out of time, and takes Search.'),
    'nobody playing it, her turn runs out')
  assert.equal(encounterOf(director.inbox)?.turn, GOBLIN)
})

test('a character whose player is away stays in a fight: its reactions pass, unless its player said it always takes them', () => {
  for (const [mode, attacks, goblin] of [['ask', 0, { x: 6, y: 1, facing: EAST }], ['auto', 1, null]] as const) {
    const { world, join, wait } = makeWorld(contentOf(HALL))
    const ada = join('ada')
    const gm = join('gm', GM)
    ada.say({ t: 'reactions', mode })
    gm.say({ t: 'place', id: ada.id, x: 4, y: 1 })
    gm.say({ t: 'place', id: GOBLIN, x: 5, y: 1 })
    gm.say({ t: 'control', id: GOBLIN })
    // She starts the fight, and on her turn takes her swing.
    ada.say({ t: 'target', id: GOBLIN })
    ada.say({ t: 'select', cost: 'go', verb: 'hit' })
    ada.say({ t: 'select', cost: 'go', verb: 'hit' })
    ada.say({ t: 'turn.end' })
    world.tick()
    assert.equal(encounterOf(gm.inbox)?.turn, GOBLIN)
    world.disconnect(ada.id)
    gm.step(6, 1, EAST)
    wait(TURN_STEP_MS)
    assert.equal(ofType(gm.inbox, 'log').filter(line => line.text === 'makes an Opportunity Attack on Goblin.').length, attacks, mode)
    // Nobody to ask, the goblin does not wait: it steps away, or her second hit kills it.
    assert.deepEqual(world.creatureAt(GOBLIN), goblin)
  }
})

test('a table keeps a character\'s targets, the first and those added as Shift-click adds them, for when it opens again', () => {
  const known = new Map<string, AtTable>()
  const first = makeWorld(contentOf(HALL), {}, undefined, known)
  const ada = first.join('ada')
  first.join('bo')
  ada.say({ t: 'target', id: GOBLIN })
  ada.say({ t: 'target', id: 'bo-character', add: true })
  const kept = stored(first.world.keep())
  assert.equal(kept.characters[ADA]?.target, GOBLIN)
  assert.deepEqual(kept.characters[ADA]?.others, ['bo-character'])
  const again = makeWorld(contentOf(HALL), {}, kept, known)
  assert.deepEqual(again.world.keep().characters[ADA]?.others, ['bo-character'], 'still hers while she is away')
})

test('a table opens with every character it keeps on its map, its player away, where it was left; one that is no more leaves it', () => {
  const known = new Map<string, AtTable>()
  const first = makeWorld(contentOf(ROOM), {}, undefined, known)
  const ada = first.join('ada')
  ada.step(2, 1, EAST)
  ada.say({ t: 'reactions', mode: 'auto' })
  first.join('bo')
  const kept = stored(first.world.keep())
  assert.equal(kept.characters[ADA]?.reactions, 'auto', 'her reactions taken by themselves, as she said, while she is away')
  known.delete('bo-character')

  const again = makeWorld(contentOf(ROOM), {}, kept, known)
  assert.deepEqual(again.world.at(ADA), { x: 2, y: 1, facing: EAST })
  assert.equal(again.world.at('bo-character'), null)
  assert.deepEqual(Object.keys(again.world.keep().characters), [ADA], 'bo\'s is deleted, so the table lets it go')
  const gm = again.join('gm', GM)
  again.world.messages.sendPeople(gm.id)
  assert.deepEqual(ofType(gm.inbox, 'zone').at(-1)?.actors, [{ id: ADA, x: 2, y: 1, facing: EAST, look: LOOK }])
  assert.deepEqual(ofType(gm.inbox, 'people').at(-1)?.people.find(person => person.id === ADA)?.away, true)
  const back = again.join('ada')
  assert.deepEqual(ofType(back.inbox, 'reactions').at(-1), { t: 'reactions', mode: 'auto' }, 'and she is told it as she comes back, kept with her character')

  // A level gone sends a character to its scene's spawn, a scene gone to its Starting Scene.
  const where = { world: 'test', scene: 'room', level: 0, at: { x: 3, y: 1 }, facing: EAST }
  const elsewhere: TableKept = {
    ...kept,
    characters: {
      [ADA]: { ...kept.characters[ADA]!, where: { ...where, level: 2 } },
      'bo-character': { ...kept.characters[ADA]!, where: { ...where, scene: 'gone' } },
    },
  }
  known.set('bo-character', { ...known.get(ADA)!, character: 'bo-character', userId: 'bo' })
  const moved = makeWorld(contentOf(ROOM), {}, elsewhere, known)
  assert.deepEqual(moved.world.at(ADA), { x: 1, y: 1, facing: NORTH })
  assert.deepEqual(moved.world.at('bo-character'), { x: 1, y: 1, facing: NORTH })
})

test('a character whose sheet changed comes back with what play made of it carried onto the new sheet', () => {
  const known = new Map<string, AtTable>([
    [ADA, {
      character: ADA, name: 'Ada', look: LOOK, state: { walk: 1, waved: [], rests: 0, hp: 10 }, sheet: 'new', userId: 'ada', world: 'test', scene: 'room',
    }],
  ])
  const kept: TableKept = {
    characters: { [ADA]: { state: { walk: 1, waved: [], rests: 0, hp: 4 }, sheet: 'old', where: null } }, creatures: {}, things: {}, log: [],
  }
  const { world } = makeWorld(contentOf(ROOM), {}, kept, known)
  world.connect({ userId: 'ada', admin: false }, { mode: 'player', world: 'test', scene: 'room' }, known.get(ADA)!)
  const now = world.keep().characters[ADA]
  assert.equal((now?.state as TestState).hp, 4, 'what it lost stays lost')
  assert.equal(now?.sheet, 'new')
})

test('a table keeps whom its creatures follow and what waits for a Game Master', () => {
  const content = contentOf({ ...HALL, creatures: [{ ...HALL.creatures[0]!, id: 'keeper', name: 'Innkeeper', kind: 'npc' as const, x: 3, y: 2 }] })
  const known = new Map<string, AtTable>()
  const first = makeWorld(content, {}, undefined, known)
  const ada = first.join('ada')
  const gm = first.join('gm', GM)
  gm.say({ t: 'follow', id: 'test/hall/keeper', leader: ada.id })
  ada.say({ t: 'act', text: 'I look for a back door.' })
  const kept = stored(first.world.keep())
  assert.equal((kept.creatures['test/hall/keeper'] as { leader?: string }).leader, ADA)

  const again = makeWorld(content, {}, kept, known)
  const director = again.join('gm', GM)
  assert.equal(ofType(director.inbox, 'zone').at(-1)?.actors.find(actor => actor.id === 'test/hall/keeper')?.leader, ADA, 'it still follows her')
  assert.deepEqual(ofType(director.inbox, 'improvised').map(each => each.text), ['I look for a back door.'], 'and what she tried still waits')
  const back = again.join('ada')
  assert.deepEqual(ofType(back.inbox, 'followers').at(-1)?.followers.map(each => each.id), ['test/hall/keeper'])
})
