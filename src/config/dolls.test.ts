import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dollAnswer, dollOf } from './dolls.ts'

test('a doll is kept as its answer and read back; anything else is no doll', () => {
  const doll = { base: 'elf_f', body: 'robe_blue', hand1: 'staff_mage' }
  assert.deepEqual(dollOf(dollAnswer(doll)), doll)
  assert.equal(dollOf(['body/robe_blue']), null, 'a doll has a body')
  assert.deepEqual(dollOf(['base/elf_f', 'wings/../../x', 'hand1/Staff Mage', 7]), { base: 'elf_f' }, 'what is not a tile of a slot is left out')
})
