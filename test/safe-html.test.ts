import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decodeEntities, parseSafeHtml, plainEnrichers, safeHref, textOf, withoutSecrets, type SafeNode } from '../src/utils/safe-html.ts'

/** The tree as compact markup, to compare against: kept elements as tags, text as text. */
const shown = (nodes: readonly SafeNode[]): string => nodes.map(node => {
  if (node.kind === 'text') return node.text
  if (node.kind === 'roll') return `<roll ${node.command}>${node.label}</roll>`
  const attrs = `${node.href ? ` href=${node.href}` : ''}${node.colSpan ? ` colspan=${node.colSpan}` : ''}`
  return `<${node.tag}${attrs}>${shown(node.children)}</${node.tag}>`
}).join('')
const parsed = (html: string): string => shown(parseSafeHtml(html))

test('kept elements are kept, headings start under the window\'s title, and b and i are strong and em', () => {
  assert.equal(parsed('<h1>Title</h1><p>A <b>bold</b> and <i>quiet</i> word.</p>'), '<h3>Title</h3><p>A <strong>bold</strong> and <em>quiet</em> word.</p>')
  assert.equal(parsed('<ul><li>One<li>Two</ul>'), '<ul><li>One</li><li>Two</li></ul>', 'a new item closes the one before')
  assert.equal(parsed('<table><tr><td colspan="2">Wide<td>Next</table>'), '<table><tr><td colspan=2>Wide</td><td>Next</td></tr></table>')
  assert.equal(parsed('<p>One<p>Two'), '<p>One</p><p>Two</p>', 'a new paragraph closes the one before')
})

test('scripts, styles, frames and their content are dropped; handlers and styles never survive', () => {
  assert.equal(parsed('<p>Safe</p><script>alert("x")</script><style>p{}</style><iframe src="https://x"></iframe>'), '<p>Safe</p>')
  assert.equal(parsed('<SCRIPT>alert(1)</SCRIPT>after'), 'after')
  assert.equal(parsed('<svg><script>alert(1)</script></svg>after'), 'after')
  assert.equal(parsed('<p onclick="alert(1)" style="color:red" class="x">Text</p>'), '<p>Text</p>')
  const hidden = parseSafeHtml('<scr<script>ipt>alert(1)</script>')
  assert.deepEqual(hidden, [{ kind: 'text', text: 'ipt>alert(1)' }], 'a tag hidden in a tag is never rebuilt: what is left is text')
})

test('an element not kept keeps its text as plain text, and a broken tag is text', () => {
  assert.equal(parsed('<custom-thing>inside</custom-thing>'), 'inside')
  assert.equal(parsed('<font color="red">old</font>'), 'old')
  assert.equal(parsed('5 < 6 and <3'), '5 < 6 and <3')
  assert.equal(parsed('<p>unclosed'), '<p>unclosed</p>')
  assert.equal(parsed('<!-- hidden --><!DOCTYPE html>shown'), 'shown')
})

test('a link keeps only an http, https or mailto address; a picture is its alt text and is never loaded', () => {
  assert.equal(parsed('<a href="https://example.com/x">map</a>'), '<a href=https://example.com/x>map</a>')
  for (const href of ['javascript:alert(1)', ' JaVaScRiPt:alert(1)', 'data:text/html,<script>', 'vbscript:x', 'worlds/x/map.webp', '//evil.example']) {
    assert.equal(safeHref(href), undefined, href)
  }
  assert.equal(parsed('<a href="javascript:alert(1)">x</a>'), '<span>x</span>', 'a link it may not keep is plain text')
  assert.equal(parsed('<img src="https://tracker.example/p.gif" alt="A lift" onerror="alert(1)">'), ' [A lift] ')
  assert.equal(parsed('<img src="x">'), '')
})

test('character references read as their characters, and an unknown one as written', () => {
  assert.equal(decodeEntities('&lt;b&gt; &amp; &#39;s &#x2014; &nbsp;&unknown; &#0; &#xD800;'), '<b> & \'s —  &unknown; &#0; &#xD800;')
  assert.equal(parsed('&lt;script&gt;alert(1)&lt;/script&gt;'), '<script>alert(1)</script>', 'escaped markup is text, never a tag')
})

test('Foundry\'s links and inline rolls read as their labels and formulas', () => {
  assert.equal(plainEnrichers('See @UUID[Actor.abc]{the keeper}, and @Check[dex].'), 'See the keeper, and dex.')
  assert.equal(
    plainEnrichers('Lore @UUID[Compendium.pack.Item.abcdefghijklmnop] here@Embed[Compendium.x.JournalEntry.y caption=false].'), 'Lore  here.',
    'an id with no name, and an embed, read as nothing',
  )
  assert.equal(plainEnrichers('Roll [[/r 1d20 + 2]] or [[/roll 2d6]]{damage} or [[1d4]].'), 'Roll 1d20 + 2 or damage or 1d4.')
})

test('whitespace runs collapse outside pre, and a page\'s text reads as one line', () => {
  assert.equal(parsed('<p>a\n\n   b</p><pre>x\n  y</pre>'), '<p>a b</p><pre>x\n  y</pre>')
  assert.equal(textOf(parseSafeHtml('<h1>Title</h1><p>Body <em>text</em>.</p>')), 'Title Body text .')
})

test('a page longer than the most read is cut, and nothing in it takes long to read', () => {
  const started = Date.now()
  parseSafeHtml(`${'<p a="'.repeat(20_000)}${'<'.repeat(100_000)}`)
  parseSafeHtml('@UUID['.repeat(50_000))
  assert.ok(Date.now() - started < 2000, 'no input makes the parser slow')
})

test('a chat message keeps only what sits in a line of text; its blocks and lists are text', () => {
  const inline = (html: string): string => shown(parseSafeHtml(html, { inline: true }))
  const chat = '<strong>Hail</strong>, <em>friends</em> <a href="https://example.com">here</a>'
  assert.equal(inline(chat), '<strong>Hail</strong>, <em>friends</em> <a href=https://example.com/>here</a>')
  assert.equal(inline('<h1>Big</h1><ul><li>one</li></ul><p>two</p>'), ' Big one two ', 'a block\'s edge is a space between words')
  assert.equal(inline('<script>alert(1)</script>ok'), 'ok')
  assert.equal(textOf(parseSafeHtml('<b></b><i> </i>', { inline: true })), '', 'tags with nothing in them say nothing')
})

test('read with rolls, as a journal page is, an inline roll is a roll to make: its chat command and its label', () => {
  const rolled = (html: string): string => shown(parseSafeHtml(html, { rolls: true }))
  assert.equal(rolled('<p>Roll [[/r 1d20 + 2]] to climb.</p>'), '<p>Roll <roll /r 1d20 + 2>1d20 + 2</roll> to climb.</p>')
  assert.equal(rolled('[[/gmr 1d6]]{Wandering monster} and [[2d4]]'), '<roll /gmr 1d6>Wandering monster</roll> and <roll /r 2d4>2d4</roll>')
  assert.equal(parsed('Roll [[/r 1d20]].'), 'Roll 1d20.', 'read without rolls, it is its formula')
  assert.equal(textOf(parseSafeHtml('[[/r 1d8]]{Damage}', { rolls: true })), 'Damage')
})

test('a secret block is cut out whole for one who does not own the text, as Foundry cuts it; a revealed one stays', () => {
  const page = '<p>Seen.</p><section class="secret" id="secret-1"><p>The butler did it.</p></section><p>After.</p>'
  assert.equal(withoutSecrets(page), '<p>Seen.</p><p>After.</p>')
  const revealed = '<section class="secret revealed"><p>Told.</p></section>'
  assert.equal(withoutSecrets(revealed), revealed)
  assert.equal(withoutSecrets('<section class="note"><p>Kept.</p></section>'), '<section class="note"><p>Kept.</p></section>', 'any other section stays')
  assert.equal(withoutSecrets('a<SECTION CLASS=\'big secret\'>b<section>c</section>d</SECTION>e'), 'ae', 'with the sections inside it, however it is written')
  assert.equal(withoutSecrets('a<section class=secret>b'), 'a', 'one never closed is cut to the end')
  assert.equal(withoutSecrets('No tags, and the word secret.'), 'No tags, and the word secret.')
})

test('what is cut is what would have been drawn: a comment or a dropped element inside a secret block does not end it early', () => {
  const sly = '<section class="secret">one<!-- </section> -->two<textarea></section></textarea>three</section>four'
  assert.equal(withoutSecrets(sly), 'four')
  assert.equal(parsed(withoutSecrets(sly)), 'four')
  const none = '<!-- <section class="secret"> -->kept<script><section class="secret"></script> too'
  assert.equal(withoutSecrets(none), none, 'what only looks like one, in a comment or a dropped element, opens nothing')
  const started = Date.now()
  withoutSecrets('<section class="secret">'.repeat(20_000) + '<script>'.repeat(20_000))
  assert.ok(Date.now() - started < 2000, 'no input makes the cutting slow')
})
