import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { GameMap } from '../src/models/map.ts'
import {
  ceilingOf, climbableAt, floorAt, heightStep, holds, isOpenAir, liquidDepth, paidWay, reach, soilDepth, wayInto, waysFrom,
} from '../src/utils/height.ts'
import { floorOf } from '../src/utils/map.ts'
import { testMap } from '../src/testing/maps.ts'

/** A room with a wall down its middle, a pool, shallows, sand, a ladder in the open, and a level above open over its east side. */
const ROOM = testMap({
  id: 'room', legend: { '.': 'floor', '#': 'wall', '~': 'water', ',': 'shallows', 's': 'sand', 'H': 'ladder' },
  rows: ['#########', '#..#....#', '#~~,....#', '#ss...H.#', '#########'],
  levels: [{ level: 1, rows: ['#########', '#...    #', '#...    #', '#...    #', '#########'] }],
})
const ABOVE = floorOf(ROOM, 1)!
const at = (x: number, y: number) => ({ x, y })
/** Walking a square a second, climbing and swimming two, flying half of one. */
const WALKER = { walk: 1, climb: 2, swim: 2 }
const FLYER = { ...WALKER, fly: 0.5 }

/** The room with one placed tile set apart from its kind: the wall at 3, 1 that may not be climbed, and the pool's west cell 3 feet deep. */
function configured(): GameMap {
  const legend = { ...ROOM.legend, 'x': [{ tile: 'wall', climbable: false }], 'p': [{ tile: 'water', liquid: 3 }] }
  const rows = ['#########', '#..x....#', '#p~,....#', '#ss...H.#', '#########']
  return { ...ROOM, legend, rows, levels: ROOM.levels.map(level => (level.level === 0 ? { ...level, rows } : level)) }
}

test('a height is in steps of a square, up to a step below the level above', () => {
  assert.equal(heightStep(ROOM), 5)
  assert.equal(ceilingOf(ROOM), 5, 'a 10 ft level')
})

test('a cell\'s liquid and soil, what there is to climb, and open air', () => {
  assert.deepEqual([liquidDepth(ROOM, at(1, 2)), liquidDepth(ROOM, at(3, 2)), liquidDepth(ROOM, at(4, 2))], [10, 2, 0])
  assert.deepEqual([soilDepth(ROOM, at(1, 3)), soilDepth(ROOM, at(4, 3))], [10, 0])
  assert.ok(climbableAt(ROOM, at(2, 1)), 'beside the wall')
  assert.ok(climbableAt(ROOM, at(6, 3)), 'on the ladder')
  assert.ok(!climbableAt(ROOM, at(4, 2)), 'nothing beside it')
  assert.ok(isOpenAir(ABOVE, at(5, 1)) && !isOpenAir(ABOVE, at(2, 1)))
  assert.ok(!isOpenAir(ABOVE, at(12, 1)), 'off the level is not air')
})

test('a Game Master sets one placed tile apart from its kind: a wall that may not be climbed, a pool shallower than the rest', () => {
  const room = configured()
  assert.ok(climbableAt(ROOM, at(3, 2)) && !climbableAt(room, at(3, 2)), 'the wall at 3, 1 may not be climbed from beside it')
  assert.ok(climbableAt(room, at(4, 1)), 'the outer wall north of 4, 1 still may be')
  assert.deepEqual([liquidDepth(room, at(1, 2)), liquidDepth(room, at(2, 2))], [3, 10])
})

test('where each way holds a creature: walking the floor, swimming deep liquid, climbing beside a wall, flying, burrowing in soil', () => {
  assert.ok(holds(ROOM, at(4, 2), 0, 'walk') && !holds(ROOM, at(4, 2), 5, 'walk'))
  assert.ok(holds(ROOM, at(3, 2), 0, 'walk') && !holds(ROOM, at(3, 2), 0, 'swim'), 'shallows are waded')
  assert.ok(holds(ROOM, at(1, 2), 0, 'swim') && !holds(ROOM, at(1, 2), 0, 'walk'), 'deep water is swum, even at its surface')
  assert.ok(holds(ROOM, at(1, 2), -10, 'swim') && !holds(ROOM, at(1, 2), -15, 'swim'))
  assert.ok(holds(ROOM, at(2, 1), 5, 'climb') && !holds(ROOM, at(4, 2), 5, 'climb') && !holds(ROOM, at(2, 1), 0, 'climb'))
  assert.ok(!holds(ROOM, at(2, 1), 10, 'climb'), 'no higher than the ceiling')
  assert.ok(holds(ROOM, at(4, 2), 0, 'fly') && holds(ROOM, at(4, 2), 5, 'fly') && !holds(ROOM, at(4, 2), 10, 'fly'))
  assert.ok(holds(ROOM, at(1, 3), -10, 'burrow') && !holds(ROOM, at(4, 3), -5, 'burrow') && !holds(ROOM, at(1, 3), 0, 'burrow'))
  assert.ok(holds(ABOVE, at(5, 1), 0, 'fly') && !holds(ABOVE, at(5, 1), 0, 'walk'), 'only a flyer holds open air')
})

test('a step goes the way preferred where it works, else the quickest that does, and is paid at the slower of the ways it leaves and arrives by', () => {
  assert.equal(wayInto(ROOM, at(4, 2), 0, WALKER), 'walk')
  assert.equal(wayInto(ROOM, at(2, 1), 5, WALKER), 'climb')
  assert.equal(wayInto(ROOM, at(4, 2), 5, WALKER), null, 'nothing holds a walker up in the open')
  assert.equal(wayInto(ROOM, at(2, 1), 5, FLYER), 'fly', 'flying is quicker than climbing')
  assert.equal(wayInto(ROOM, at(2, 1), 5, FLYER, 'climb'), 'climb', 'unless the flyer prefers to climb')
  assert.equal(wayInto(ROOM, at(4, 2), 0, FLYER), 'fly')
  assert.equal(wayInto(ROOM, at(4, 2), 0, FLYER, 'walk'), 'walk')
  assert.equal(wayInto(ROOM, at(1, 2), 0, WALKER), 'swim')
  assert.equal(paidWay(ROOM, at(2, 1), 5, 'climb', 'walk', WALKER), 'climb', 'climbing down a wall is still a climb')
  assert.equal(paidWay(ROOM, at(4, 2), 0, 'walk', 'swim', WALKER), 'swim', 'into deep water is a swim')
  assert.equal(paidWay(ROOM, at(4, 2), 0, 'walk', 'fly', FLYER), 'fly', 'a flyer takes off as quickly as it flies')
})

test('the ways a creature can use from where it stands: at its height, or a step up or down', () => {
  const all = ['walk', 'climb', 'swim', 'fly', 'burrow'] as const
  assert.deepEqual(waysFrom(ROOM, at(4, 2), 0, all), ['walk', 'fly'], 'in the open')
  assert.deepEqual(waysFrom(ROOM, at(2, 1), 0, all), ['walk', 'climb', 'fly'], 'beside the wall')
  assert.deepEqual(waysFrom(ROOM, at(2, 2), 0, all), ['swim', 'fly'], 'in the pool')
  assert.deepEqual(waysFrom(ROOM, at(1, 3), 0, all), ['walk', 'climb', 'fly', 'burrow'], 'on sand beside the wall')
  assert.deepEqual(waysFrom(ROOM, at(6, 3), 0, ['walk', 'climb', 'swim']), ['walk', 'climb'], 'on the ladder, for one who cannot fly')
})

test('a flyer goes straight up through open air into the level above and down again; nobody else does', () => {
  const levels = { 0: { map: ROOM }, 1: { map: ABOVE } } as const
  const beside = (from: 0 | 1) => (by: 1 | -1) => levels[(from + by) as 0 | 1]
  assert.deepEqual(reach(levels[0], at(5, 2), at(5, 2), 10, FLYER, null, beside(0)), { level: levels[1], elevation: 0, way: 'fly' })
  assert.deepEqual(reach(levels[1], at(5, 2), at(5, 2), -5, FLYER, null, beside(1)), { level: levels[0], elevation: 5, way: 'fly' })
  assert.equal(reach(levels[0], at(2, 1), at(2, 1), 10, FLYER, null, beside(0)), null, 'not through the floor above')
  assert.equal(reach(levels[0], at(5, 2), at(5, 2), 10, WALKER, null, beside(0)), null)
})

/** A pit 10 feet deep two squares wide across a room with no level below, its north side's square made unclimbable. */
const PIT = testMap({
  id: 'pit', legend: { '.': 'floor', '#': 'wall', 'v': 'chasm', 'x': 'floor' },
  rows: ['#######', '#..x..#', '#.vv..#', '#.....#', '#######'],
})
PIT.legend['x'] = [{ tile: 'floor', climbable: false }]

test('a chasm with no level below: its floor its depth down, walked on there; climbed by its sides above that; nobody walks into it', () => {
  assert.equal(floorAt(PIT, at(2, 2)), -10)
  assert.equal(floorAt(PIT, at(1, 2)), 0)
  assert.equal(isOpenAir(PIT, at(2, 2)), false, 'over no level below it has a floor')
  assert.deepEqual(['walk', 'fly', 'climb'].map(way => holds(PIT, at(2, 2), -10, way as 'walk')), [true, true, false], 'on its floor')
  assert.deepEqual(['walk', 'fly', 'climb'].map(way => holds(PIT, at(2, 2), -5, way as 'walk')), [false, true, true], 'up its sides')
  assert.deepEqual(['walk', 'fly', 'climb'].map(way => holds(PIT, at(2, 2), 0, way as 'walk')), [false, true, false], 'only a flyer at the floor\'s height')
  assert.equal(holds(PIT, at(3, 2), -5, 'climb'), true, 'beside the ground to the east')
  const noSides = { ...PIT, rows: ['#######', '#..x..#', '#.vvv.#', '#.....#', '#######'] }
  assert.equal(climbableAt(noSides, at(3, 2), true), true, 'the ground south of it')
  assert.equal(reach({ map: PIT }, at(1, 2), at(2, 2), 0, WALKER, null, () => undefined), null, 'nobody walks into it')
  const down = reach({ map: PIT }, at(1, 2), at(2, 2), 0, WALKER, 'climb', () => undefined)
  assert.deepEqual([down?.elevation, down?.way], [-5, 'climb'], 'one who chooses to climbs a step down into it')
  const out = reach({ map: PIT }, at(2, 2), at(1, 2), -5, WALKER, null, () => undefined)
  assert.deepEqual([out?.elevation, out?.way], [0, 'walk'], 'and from there climbs out onto the ground')
  assert.deepEqual(reach({ map: PIT }, at(1, 2), at(2, 2), 0, FLYER, null, () => undefined)?.way, 'fly', 'a flyer goes over it')
})

test('a chasm over a level below opens onto it: open air down to that level', () => {
  const over = testMap({
    id: 'over', legend: { '.': 'floor', '#': 'wall', 'v': 'chasm' },
    rows: ['#####', '#.v.#', '#####'], levels: [{ level: -1, rows: ['#####', '#...#', '#####'] }],
  })
  assert.equal(isOpenAir(over, at(2, 1)), true)
  assert.equal(floorAt(over, at(2, 1)), 0)
  assert.equal(holds(over, at(2, 1), 0, 'walk'), false)
})
