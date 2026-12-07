import assert from 'node:assert/strict'
import { test } from 'node:test'
import { partyTable, soloTable, TABLE_ID_SHAPE, worldOfTable } from './table-ids.ts'

test('a table\'s id is a party\'s or the open one, then its world\'s', () => {
  assert.equal(soloTable('nexus'), 'solo~nexus')
  assert.equal(partyTable('delvers', 'nexus'), 'delvers~nexus')
  assert.equal(worldOfTable('delvers~nexus'), 'nexus')
  assert.ok(TABLE_ID_SHAPE.test('delvers~nexus'))
  for (const not of ['nexus', '~nexus', 'solo~', 'solo~../x', 'solo~nexus/x', 'a~b~c']) assert.equal(TABLE_ID_SHAPE.test(not), false, not)
})
