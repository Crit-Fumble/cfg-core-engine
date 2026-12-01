import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { OptionField } from '../src/models/system.ts'
import { checkOptions, defaultOptions, describeOptions } from '../src/utils/options.ts'

const FIELDS: OptionField[] = [
  { id: 'scores', label: 'Ability scores', kind: 'many', min: 1, default: ['a', 'b'], choices: [{ id: 'a', label: 'Array' }, { id: 'b', label: 'Points' }] },
  { id: 'level', label: 'Starting level', kind: 'one', default: '1', choices: [{ id: '1', label: 'Level 1' }] },
]

test('options are checked by their fields alone: each one of its choices, several at least their fewest, a missing one its default', () => {
  assert.deepEqual(checkOptions(FIELDS, {}), defaultOptions(FIELDS))
  assert.deepEqual(checkOptions(FIELDS, { scores: ['b', 'a'] }), { scores: ['a', 'b'], level: '1' }, 'in the order of the choices')
  assert.match(String(checkOptions(FIELDS, { scores: [] })), /needs at least 1/)
  assert.match(String(checkOptions(FIELDS, { scores: ['a', 'a'] })), /must be some of/)
  assert.match(String(checkOptions(FIELDS, { level: '20' })), /must be one of: Level 1/)
  assert.match(String(checkOptions(FIELDS, { speed: 'fast' })), /no option called "speed"/)
  assert.match(String(checkOptions(FIELDS, [])), /not a set of fields/)
})

test('options read in words, a line to each field', () => {
  assert.deepEqual(describeOptions(FIELDS, { scores: ['a', 'b'], level: '1' }), ['Ability scores: Array or Points.', 'Starting level: Level 1.'])
  assert.deepEqual(describeOptions(FIELDS, { scores: ['b'], level: '1' }), ['Ability scores: Points.', 'Starting level: Level 1.'])
})
