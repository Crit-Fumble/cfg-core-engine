import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fileSegments, fileTypeOf, isFileLink, tidyFileName } from './files.ts'

test('a file\'s names, type and link are told by the platform\'s rules for a member\'s files', () => {
  assert.deepEqual(fileSegments('maps/Day (1).webp'), ['maps', 'Day (1).webp'])
  assert.deepEqual(fileSegments(''), [])
  for (const bad of ['../x.png', 'a/../b.png', '.hidden', 'a\\b.png', 'a/b/c/d/e/f/g/h/i.png', 'na:me.png']) assert.equal(fileSegments(bad), null, bad)
  const named = ['a.PNG', 'b.jpeg', 'c.glb', 'd.mp3', 'e.svg', 'f.html', 'g'].map(fileTypeOf)
  assert.deepEqual(named, ['image/png', 'image/jpeg', 'model/gltf-binary', 'audio/mpeg', null, null, null])
  assert.equal(tidyFileName('My map #2 [final].PNG'), 'My map -2 -final-.png')
  assert.equal(tidyFileName('…/../etc/passwd'), 'etc-passwd')
  assert.equal(tidyFileName(`${'a'.repeat(200)}.webp`).length, 100)
  assert.ok(fileSegments(tidyFileName('  ~weird~ name.glb')))
  const link = `files/YWRh/maps/Day%20(1).webp?s=${'0'.repeat(64)}`
  assert.deepEqual([isFileLink(link), isFileLink(link, 'image'), isFileLink(link, 'model')], [true, true, false])
  const signature = `?s=${'0'.repeat(64)}`
  const elsewheres = ['https://tracker.example/a.png', `files/YWRh/../x.png${signature}`, 'files/YWRh/a.png', `javascript:alert(1)//files/a/b.png${signature}`]
  for (const elsewhere of elsewheres) assert.equal(isFileLink(elsewhere), false, elsewhere)
})
