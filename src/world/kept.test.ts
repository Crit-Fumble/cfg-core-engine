import assert from 'node:assert/strict'
import { test } from 'node:test'
import { History } from './kept.ts'
import { KEPT_LINES } from '../config/kept.ts'

test('the history holds the newest lines only, of chat and game log alone', () => {
  const history = new History([], () => 'Someone')
  const where = { world: 'test', id: 'room', level: 0 }
  history.remember(where, { t: 'notice', text: 'not kept' })
  for (let line = 0; line < KEPT_LINES + 5; line++) history.remember(where, { t: 'log', id: 'x', text: `line ${line}` })
  const lines = history.lines()
  assert.equal(lines.length, KEPT_LINES)
  assert.deepEqual(lines[0]?.message, { t: 'log', id: 'x', name: 'Someone', text: 'line 5' })
})
