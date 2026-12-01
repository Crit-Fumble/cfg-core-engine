import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { WorldDocument } from '../src/models/documents.ts'
import type { GroupDocument } from '../src/models/travel.ts'
import { testMap } from '../src/testing/maps.ts'
import { TURN_STEP_MS } from '../src/world/turns.ts'
import { ofType } from '../src/testing/system.ts'
import { contentOf, EAST, makeWorld, ROOM } from '../src/testing/world.ts'

/** A moor of mile-wide hexes, where travelers go at a travel pace; in the test system a mile takes an hour at Normal. */
const MOOR = {
  ...testMap({ id: 'moor', legend: { '.': 'floor' }, rows: ['......', '......', '......'] }), grid: { type: 'hex' as const, distance: 1, units: 'mi' as const },
}
const HOUR_MS = 3_600_000

test('a step across a mile-wide hex takes its journey\'s time at the group\'s pace, shown quickly; the traveler is on the road till then', () => {
  const { join, world, wait } = makeWorld(contentOf(MOOR))
  const ada = join('ada')
  const bo = join('bo')
  const pace = ofType(ada.inbox, 'pace').at(-1)!
  assert.equal(pace.walkMs, TURN_STEP_MS, 'a step shows quickly')
  assert.ok(pace.lines.includes('A hex takes 60 minutes at a Normal pace.'), pace.lines.join(' / '))
  ada.step(2, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST })
  assert.ok((ofType(bo.inbox, 'actor.move').at(-1)?.ms ?? Infinity) <= TURN_STEP_MS, 'and is seen to quickly')
  wait(60_000)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 1, facing: EAST }, 'not before it arrives')
  assert.equal(ofType(ada.inbox, 'notice').at(-1)?.text, 'On the road: you arrive in 59 minutes.')
  wait(HOUR_MS)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'once the hour is up')
})

test('once everyone connected in the world is on the road or resting, its clock skips to the last arrival; else travelers wait on it', () => {
  const { join, world, run } = makeWorld(contentOf(MOOR, ROOM))
  const ada = join('ada', { scene: 'moor' })
  const bo = join('bo', { scene: 'room' })
  ada.step(2, 1, EAST)
  run(12)
  assert.ok(world.time('test') < 60, 'Bo is not traveling: the clock runs as it does')
  world.disconnect(bo.id)
  const before = world.time('test')
  run(12)
  assert.ok(world.time('test') - before >= 3500, `Bo gone, she is the only one connected: the clock skips to her arrival (${world.time('test') - before} s)`)
  ada.step(3, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 3, y: 1, facing: EAST }, 'and she goes on')
})

test('the journey goes at the pace of the traveler\'s group, as its Group actor says', () => {
  const { join, world } = makeWorld(contentOf(MOOR))
  const ada = join('ada')
  const group = world.documents.all('test', 'actors').find(doc => doc.type === 'group')!
  const travel = (group.system as { attributes: { travel: Record<string, unknown> } }).attributes.travel
  world.documents.put('test', 'actors', { ...group, system: { ...group.system, attributes: { travel: { ...travel, pace: 'fast' } } } })
  world.actorsChanged()
  assert.ok(ofType(ada.inbox, 'pace').at(-1)?.lines.includes('A hex takes 30 minutes at a Fast pace.'))
})

test('on a hex map a character steps only to the hexes beside it', () => {
  const { join, world, wait } = makeWorld(contentOf(MOOR))
  const ada = join('ada')
  ada.step(0, 0, EAST)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: EAST }, 'from an odd row, the hex north-west of it is its own column, not the one west')
  ada.step(2, 0, EAST)
  assert.deepEqual(world.at(ada.id), { x: 2, y: 0, facing: EAST }, 'its north-east is the next column')
  wait(HOUR_MS * 2)
  ada.step(1, 1, EAST)
  assert.deepEqual(world.at(ada.id), { x: 1, y: 1, facing: EAST }, 'and from an even row, south-west is the column before')
})

test('a party rides its Group\'s token across a map travelers cross: its leaders take it, the rest step off to walk alone and board again', () => {
  const { join, world, wait } = makeWorld(contentOf(MOOR))
  const party = { id: 'delvers', name: 'The Delvers' }
  const ada = join('ada', { party: { ...party, role: 'game_master' } })
  const bo = join('bo', { party: { ...party, role: 'player' } })
  const group = world.groups.groupOf(world.seats.player(ada.id)!)!
  assert.deepEqual(ofType(bo.inbox, 'zone')[0]?.actors.find(each => each.id === ada.id)?.group, { id: group._id, name: 'The Delvers' }, 'each rides it')
  bo.step(2, 1, EAST)
  assert.match(ofType(bo.inbox, 'notice').at(-1)?.text ?? '', /goes where its leaders take it/)
  ada.step(2, 1, EAST)
  assert.deepEqual([world.at(ada.id), world.at(bo.id)], [{ x: 2, y: 1, facing: EAST }, { x: 2, y: 1, facing: EAST }], 'Bo comes along')
  bo.say({ t: 'group.leave' })
  wait(HOUR_MS * 2)
  bo.step(3, 1, EAST)
  assert.deepEqual([world.at(ada.id)?.x, world.at(bo.id)?.x], [2, 3], 'stepped off, Bo walks alone')
  wait(HOUR_MS * 2)
  bo.step(2, 1, EAST)
  assert.equal(world.seats.player(bo.id)?.riding?.id, group._id, 'stepping onto the token boards it again')
})

test('any member splits off with a Group of its own, roster and all; its token meeting the party\'s rejoins them, the split merged and gone', () => {
  const { join, world, wait } = makeWorld(contentOf(MOOR))
  const party = { id: 'delvers', name: 'The Delvers' }
  join('ada', { party: { ...party, role: 'game_master' } })
  const bo = join('bo', { party: { ...party, role: 'player' } })
  const groups = () => world.documents.all('test', 'actors').filter(doc => doc.type === 'group') as unknown as (WorldDocument & GroupDocument)[]
  bo.say({ t: 'group.split' })
  const split = groups().find(doc => doc.name === 'The Delvers, with bo\'s character')!
  assert.ok(split, 'a Group actor of its own')
  assert.deepEqual(groups().map(doc => doc.system.members.map(m => m.actor)), [['ada-character'], ['bo-character']], 'Bo is on its roster, off the party\'s')
  assert.equal(split.ownership.bo, 3, 'with no Game Master in it, everyone in it leads it')
  world.documents.put('test', 'actors', { ...split, system: { ...split.system, currency: { gp: 7 } } } as never)
  bo.step(2, 1, EAST)
  assert.equal(world.at(bo.id)?.x, 2, 'Bo leads the split\'s token')
  wait(HOUR_MS * 2)
  bo.step(1, 1, EAST)
  assert.equal(groups().length, 1, 'meeting the party\'s token, the split is gone')
  const [merged] = groups()
  assert.deepEqual([merged?.system.members.map(m => m.actor), (merged?.system as { currency?: object }).currency],
    [['ada-character', 'bo-character'], { gp: 7 }])
  assert.equal(world.seats.player(bo.id)?.riding?.id, groups()[0]?._id)
})

test('a split goes when the last of it is deleted', () => {
  const { join, world } = makeWorld(contentOf(MOOR))
  join('ada', { party: { id: 'delvers', name: 'The Delvers', role: 'player' } }).say({ t: 'group.split' })
  world.remove('ada-character')
  assert.deepEqual(world.documents.all('test', 'actors').filter(doc => doc.type === 'group').map(doc => doc.name), ['The Delvers'])
})

test('the country of the hex entered holds the pace to its fastest, as its tiles say (5e\'s Travel Terrain); the group sheet says why', () => {
  const fen = { ...MOOR, ...testMap({ id: 'moor', legend: { '.': 'floor', 'b': 'bog', 'r': 'road' }, rows: ['......', '.rb...', '......'] }), grid: MOOR.grid }
  const { join, world, wait } = makeWorld(contentOf(fen))
  const ada = join('ada')
  const group = world.documents.all('test', 'actors').find(doc => doc.type === 'group')!
  const travel = (group.system as { attributes: { travel: Record<string, unknown> } }).attributes.travel
  world.documents.put('test', 'actors', { ...group, system: { ...group.system, attributes: { travel: { ...travel, pace: 'fast' } } } })
  world.actorsChanged()
  ada.step(2, 1, EAST)
  wait(HOUR_MS / 2 + 60_000)
  ada.step(1, 1, EAST)
  assert.match(ofType(ada.inbox, 'notice').at(-1)?.text ?? '', /On the road/, 'into the bog at Slow, two hours, not Fast\'s half hour')
  world.groups.refresh()
  const told = ofType(ada.inbox, 'travel').at(-1)?.travel
  assert.deepEqual([told?.pace, told?.moving, told?.forcedBy], ['fast', 'slow', 'the swamp allows no faster'], 'standing in the bog')
})

test('a journey\'s time is told to the game system for each who made it, those riding with the one leading too (5e\'s Extended Travel)', () => {
  const { join } = makeWorld(contentOf(MOOR))
  const party = { id: 'delvers', name: 'The Delvers' }
  const ada = join('ada', { party: { ...party, role: 'game_master' } })
  const bo = join('bo', { party: { ...party, role: 'player' } })
  ada.step(2, 1, EAST)
  const told = (inbox: typeof ada.inbox, id: string) =>
    ofType(inbox, 'log').filter(line => line.id === id && line.text.startsWith('travels')).map(line => line.text)
  assert.deepEqual([told(ada.inbox, ada.id), told(ada.inbox, bo.id)], [['travels 1 hours.'], ['travels 1 hours.']])
})

test('a mounted group may ride hard: as far again in the time, its mounts going with it, until they tire and need a rest', () => {
  const horse = { id: 'horse', name: 'Horse', kind: 'animal' as const, x: 1, y: 1, facing: EAST, speed: 60, statBlock: 'large', rideable: true, events: [] }
  const { join, world, wait, run } = makeWorld(contentOf({ ...MOOR, creatures: [horse] }))
  const ada = join('ada')
  const hard = () => ofType(ada.inbox, 'travel').at(-1)?.travel?.hard
  const paceLine = () => ofType(ada.inbox, 'pace').at(-1)?.lines.find(line => line.startsWith('A hex takes'))
  assert.deepEqual(hard(), { on: false, may: false, why: 'Every member must ride a mount.' })
  ada.say({ t: 'mount', id: 'test/moor/horse' })
  wait(HOUR_MS)
  assert.deepEqual(hard(), { on: false, may: true, why: null }, 'her group of one is mounted')
  const group = world.documents.all('test', 'actors').find(doc => doc.type === 'group')!
  const own = group.flags?.playtable as Record<string, unknown>
  world.documents.put('test', 'actors', { ...group, flags: { ...group.flags, playtable: { ...own, rideHard: true } } })
  world.actorsChanged()
  assert.equal(paceLine(), 'A hex takes 30 minutes at a Normal pace, ridden hard.')
  for (let x = 2; x <= 5; x++) {
    ada.step(x, 1, EAST)
    assert.deepEqual(world.creatureAt('test/moor/horse'), { x, y: 1, facing: EAST }, 'its mount goes with her')
    wait(HOUR_MS / 2)
  }
  assert.deepEqual(hard(), { on: false, may: false, why: 'The mounts need a rest before they ride hard again.' }, 'two hours ridden hard, it tires')
  assert.equal(paceLine(), 'A hex takes 60 minutes at a Normal pace.')
  run(3600)
  assert.deepEqual(hard(), { on: false, may: true, why: null }, 'an hour carrying her nowhere, it has rested')
})

test('riding its group\'s token, a mount goes inside it with its rider, listed on the group\'s sheet (owner, 2026-11-30)', () => {
  const horse = { id: 'horse', name: 'Horse', kind: 'animal' as const, x: 1, y: 1, facing: EAST, speed: 60, statBlock: 'large', rideable: true, events: [] }
  const { join, world, wait } = makeWorld(contentOf({ ...MOOR, creatures: [horse] }))
  const ada = join('ada', { party: { id: 'delvers', name: 'The Delvers', role: 'game_master' } })
  const group = world.groups.groupOf(world.seats.player(ada.id)!)!
  ada.say({ t: 'mount', id: 'test/moor/horse' })
  const shown = ofType(ada.inbox, 'actor.add').filter(each => each.actor.id === 'test/moor/horse').at(-1)
  assert.deepEqual(shown?.actor.group, { id: group._id, name: 'The Delvers' }, 'drawn inside the token, not beside it')
  assert.deepEqual(ofType(ada.inbox, 'travel').at(-1)?.travel?.mounts, ['Horse'])
  wait(HOUR_MS)
  ada.say({ t: 'dismount' })
  const after = ofType(ada.inbox, 'actor.add').filter(each => each.actor.id === 'test/moor/horse').at(-1)
  assert.equal(after?.actor.group, undefined, 'got down from, it stands on its own')
})
