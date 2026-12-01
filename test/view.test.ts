import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  FARTHEST, FIRST_PERSON_WITHIN, GAZE_LIMIT, SHALLOWEST, START, STEEPEST, facing, isFirstPerson, pan, pose, recenter, turn, zoom,
} from '../src/utils/view.ts'
import { type Frame, type View } from '../src/models/view.ts'

const QUARTER_TURN = Math.PI / 2
const MORE_THAN_ENOUGH_STEPS = 200
const frame: Frame = { anchor: { x: 10, z: 10 }, eyeHeight: 1, viewable: { minX: 0, minZ: 0, maxX: 20, maxZ: 20 } }
const near = (actual: number, expected: number, what: string): void =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${what}: ${actual} is not ${expected}`)

const allTheWayIn = (view: View): View => zoom(view, -MORE_THAN_ENOUGH_STEPS)

test('zooming all the way in is first person: at the character\'s eyes, level, facing the same way, the pan dropped', () => {
  const panned = pan(turn(START, QUARTER_TURN, 0), 3, 2, frame)
  assert.equal(isFirstPerson(panned), false, 'the control: the view starts in third person')
  assert.notDeepEqual(panned.pan, { x: 0, z: 0 }, 'the control: the view starts panned')

  const eyes = allTheWayIn(panned)
  assert.equal(isFirstPerson(eyes), true)
  assert.deepEqual(eyes.pan, { x: 0, z: 0 })
  assert.equal(facing(eyes), 'east')
  const { position, target, fieldOfView } = pose(eyes, frame)
  assert.deepEqual(position, { x: 10, y: 1, z: 10 })
  near(target.x - position.x, 1, 'looking one cell east')
  near(target.y - position.y, 0, 'looking level')
  assert.ok(fieldOfView > pose(panned, frame).fieldOfView, 'first person sees wider than third person')
})

test('each step in from the start is still third person until the camera would be inside the character', () => {
  let view = START
  let steps = 0
  while (!isFirstPerson(view) && steps < MORE_THAN_ENOUGH_STEPS) {
    assert.ok(view.distance >= FIRST_PERSON_WITHIN, `third person at ${view.distance} cells`)
    view = zoom(view, -1)
    steps += 1
  }
  assert.equal(isFirstPerson(view), true)
  assert.ok(steps > 3, 'it takes several steps, not one jump')
  assert.equal(zoom(view, -1), view, 'zooming in further changes nothing')
})

test('zooming out of first person is third person again, close behind the character at the tilt it had', () => {
  const steep = turn(START, 0, -0.3)
  const eyes = turn(allTheWayIn(steep), 0, 0.4)
  near(eyes.gaze, 0.4, 'the control: first person looked up')

  const behind = zoom(eyes, 1)
  assert.equal(behind.distance, FIRST_PERSON_WITHIN)
  assert.equal(behind.tilt, steep.tilt)
  const { position, target } = pose(behind, frame)
  assert.ok(position.z > target.z, 'facing north, the camera stands south of the character')
  assert.ok(position.y > target.y, 'and above its eyes')
})

test('zooming out stops at the farthest distance', () => {
  assert.equal(zoom(START, MORE_THAN_ENOUGH_STEPS).distance, FARTHEST)
})

test('panning moves the looked-at point as the camera faces, and stops at the edge of the viewable area', () => {
  const north = pan(START, 2, 3, frame)
  assert.deepEqual(north.pan, { x: 2, z: -3 }, 'facing north, right is east and forward is north')

  const east = pan(turn(START, QUARTER_TURN, 0), 2, 3, frame)
  near(east.pan.x, 3, 'facing east, forward is east')
  near(east.pan.z, 2, 'facing east, right is south')

  const edge = pan(START, 500, 500, frame)
  assert.deepEqual(pose(edge, frame).target, { x: 20, y: 1, z: 0 }, 'the north-east corner of the viewable area')
  assert.deepEqual(recenter(edge).pan, { x: 0, z: 0 })
})

test('first person does not pan', () => {
  const eyes = allTheWayIn(START)
  assert.equal(pan(eyes, 4, 4, frame), eyes)
})

test('turning wraps around the compass', () => {
  assert.equal(facing(START), 'north')
  assert.equal(facing(turn(START, QUARTER_TURN / 2, 0)), 'north-east')
  assert.equal(facing(turn(START, -QUARTER_TURN, 0)), 'west')
  near(turn(START, 9 * QUARTER_TURN, 0).heading, QUARTER_TURN, 'two and a quarter turns')
})

test('third person tilts between shallow and steep; first person looks up and down from level', () => {
  assert.equal(turn(START, 0, 10).tilt, SHALLOWEST, 'looking up as far as it goes')
  assert.equal(turn(START, 0, -10).tilt, STEEPEST, 'looking down as far as it goes')
  assert.equal(turn(START, 0, 10).gaze, START.gaze, 'third person leaves the first-person gaze alone')

  const eyes = allTheWayIn(START)
  assert.equal(turn(eyes, 0, 10).gaze, GAZE_LIMIT)
  assert.equal(turn(eyes, 0, -10).gaze, -GAZE_LIMIT)
  assert.equal(turn(eyes, 0, 10).tilt, START.tilt, 'first person leaves the third-person tilt alone')
  assert.ok(pose(turn(eyes, 0, 0.5), frame).target.y > frame.eyeHeight, 'looking up raises the point looked at')
})

test('a third-person camera sits its distance from the character\'s eyes, back along the way it faces and up by its tilt', () => {
  const { position, target } = pose(START, frame)
  assert.deepEqual(target, { x: 10, y: 1, z: 10 })
  near(Math.hypot(position.x - target.x, position.y - target.y, position.z - target.z), START.distance, 'the distance')
  near(position.x, 10, 'facing north, the camera is due south')
  near(position.y - target.y, START.distance * Math.sin(START.tilt), 'its height above the eyes')
  near(position.z - target.z, START.distance * Math.cos(START.tilt), 'how far south it stands')
})
