import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { TableStore, TableStoreError } from './table-store.ts'
import { NOTHING_KEPT } from '../config/kept.ts'
import type { TableKept } from '../types/kept.ts'

const ADA = 'ada-character'

test('a play store with no data folder holds the shared play and each build table\'s until the server stops, as JSON would', () => {
  const store = new TableStore(null)
  assert.deepEqual(store.read('shared'), NOTHING_KEPT)
  const kept: TableKept = {
    ...NOTHING_KEPT, characters: { [ADA]: { state: { hp: 5, gone: undefined }, where: null } },
    explored: { [ADA]: { 'w/s/0': 'f0' } }, exposed: { [ADA]: { 'region:w/s/ice': 12 } }, times: { nexus: 3600 },
  }
  store.write('shared', kept)
  const back = store.read('shared')
  assert.deepEqual(back.characters[ADA], { state: { hp: 5 }, where: null })
  assert.deepEqual([back.explored, back.exposed, back.times], [kept.explored, kept.exposed, { nexus: 3600 }],
    'what was explored, hazards\' clocks and the game time')
  assert.throws(() => store.read('../../etc'), TableStoreError)
  assert.throws(() => store.read('delvers~nexus'), TableStoreError, 'a party\'s table comes into the shared play, and keeps nothing of its own')
  assert.throws(() => store.write('solo~nexus', kept), TableStoreError)
})

test('a play store keeps the shared play, and each build table\'s, in a file of its own, and never writes over one it cannot read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crpg-tables-'))
  try {
    const kept: TableKept = { ...NOTHING_KEPT, things: { 'test/room@0': { chest: null } } }
    new TableStore(dir).write('build~nexus', kept)
    assert.deepEqual(new TableStore(dir).read('build~nexus'), kept, 'read again after a restart')
    writeFileSync(join(dir, 'shared.json'), '{"characters": 3}')
    assert.throws(() => new TableStore(dir).read('shared'), TableStoreError)
    assert.equal(readFileSync(join(dir, 'shared.json'), 'utf8'), '{"characters": 3}')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
