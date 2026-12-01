import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MODEL_MOST_BYTES, MODEL_MOST_TRIANGLES } from '../src/constants/files.ts'
import { isModelSource, modelRefusal, tileSourceName } from '../src/utils/models.ts'

/** A glTF 2 binary holding `json` as its JSON chunk, padded to four bytes as the format has it, and `extra` bytes after. */
function glb(json: object, extra = 0): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const length = Math.ceil(text.byteLength / 4) * 4
  const bytes = new Uint8Array(20 + length + extra)
  const view = new DataView(bytes.buffer)
  view.setUint32(0, 0x46546c67, true)
  view.setUint32(4, 2, true)
  view.setUint32(8, bytes.byteLength, true)
  view.setUint32(12, length, true)
  view.setUint32(16, 0x4e4f534a, true)
  bytes.fill(0x20, 20, 20 + length)
  bytes.set(text, 20)
  return bytes
}

/** A model of one mesh of `count` indices drawn as triangles, by as many nodes as `nodes`. */
const mesh = (count: number, nodes = 1, more: object = {}) => ({
  asset: { version: '2.0' }, accessors: [{ count: 3 }, { count }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
  nodes: Array.from({ length: nodes }, () => ({ mesh: 0 })), ...more,
})

test('a member\'s model is drawn when it holds all it needs within the caps', () => {
  assert.equal(modelRefusal(glb(mesh(3 * 1000))), null)
  assert.equal(modelRefusal(glb(mesh(3, 1, { buffers: [{ byteLength: 4 }], images: [{ bufferView: 0 }] }))), null, 'its buffer and pictures inside it')
  assert.equal(modelRefusal(glb(mesh(3, 1, { images: [{ uri: 'data:image/png;base64,AAAA' }] }))), null, 'or written into it')
})

test('a member\'s model is refused for what it points to outside itself, its size and its triangles', () => {
  assert.match(modelRefusal(glb(mesh(3, 1, { buffers: [{ uri: 'model.bin', byteLength: 4 }] })))!, /outside itself/)
  assert.match(modelRefusal(glb(mesh(3, 1, { images: [{ uri: 'https://elsewhere.example/a.png' }] })))!, /outside itself/)
  assert.match(modelRefusal(glb(mesh(3, 1, { images: [{ uri: 42 }] })))!, /outside itself/)
  assert.match(modelRefusal(glb(mesh(3 * (MODEL_MOST_TRIANGLES + 1))))!, /more than 200,000 triangles/)
  assert.match(modelRefusal(glb(mesh(3 * (MODEL_MOST_TRIANGLES / 2 + 1), 2)))!, /triangles/, 'a mesh counts once for each node that draws it')
  assert.equal(modelRefusal(glb({ ...mesh(0), meshes: [{ primitives: [{ attributes: { POSITION: 1 }, mode: 1 }] }], accessors: [{}, { count: 1e9 }] })), null,
    'lines draw no triangles')
  assert.match(modelRefusal(new Uint8Array(MODEL_MOST_BYTES + 1))!, /larger than 20 MB/)
})

test('what is no glTF 2 binary is refused as one', () => {
  const notGlb = /not a glTF 2 binary/
  assert.match(modelRefusal(new TextEncoder().encode('{"asset":{"version":"2.0"}}'))!, notGlb, 'a .gltf of text')
  const old = glb(mesh(3))
  new DataView(old.buffer).setUint32(4, 1, true)
  assert.match(modelRefusal(old)!, notGlb, 'a glTF 1 binary')
  const cut = glb(mesh(3))
  assert.match(modelRefusal(cut.subarray(0, cut.byteLength - 8))!, notGlb, 'a file cut short')
  const garbled = glb(mesh(3))
  garbled[20] = 0x7b + 1
  assert.match(modelRefusal(garbled)!, notGlb, 'one whose JSON does not read')
})

test('a Tile\'s source is a model of the catalog or of a member\'s files, named by its file', () => {
  const statue = `files/gm/Big%20statue.glb?s=${'b'.repeat(64)}`
  assert.deepEqual(['kenney/mini-dungeon/models/chest.glb', statue, `files/gm/rug.png?s=${'a'.repeat(64)}`, 'kenney/x/models/../y.glb'].map(isModelSource),
    [true, true, false, false])
  assert.deepEqual([tileSourceName('kenney/mini-dungeon/models/chest.glb'), tileSourceName(statue)], ['chest', 'Big statue.glb'])
})
