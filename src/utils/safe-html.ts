/**
 * HTML from outside the game, such as a Foundry journal page, an item's description, or what a player
 * says in the chat, as a tree of the few elements a view may draw. The server reads the same tree for
 * a message's plain text (`textOf`), so what a view shows and what the server judges agree. Chat is
 * read `inline`: only the elements that sit in a line of text are kept there, and the rest are text.
 *
 * Only allowlisted elements and attributes are kept: any other element's text stays as plain text,
 * and an element whose content is never text (a script, a style, a frame, a form control, SVG) is
 * dropped with its content. A link keeps only an http, https or mailto address. A picture is never
 * loaded, since that would tell its host who is reading; its alt text stands in its place. Foundry's
 * links and inline rolls (`@UUID[…]{Label}`, `[[/r 1d20]]`) read as their labels and formulas; read
 * with `rolls`, as a journal page is, an inline roll is a roll its reader may make (owner, 2026-11-26),
 * the chat command it stands for, `/r 1d20`, and its label.
 *
 * Nothing here builds HTML. The views draw the tree as their own elements, so text is always text. A
 * scanner, not a pattern, finds the tags, so a broken or nested tag can only become text. These are
 * plain functions of their input, with no state.
 *
 * Foundry's secret blocks (`section.secret`, shown to others once `revealed`) are cut out by the server
 * before a document goes to one who does not own it (`withoutSecrets`), by the same scanner, so what is
 * cut is what a view would have drawn.
 */

/** The elements a tree may hold, each drawn as itself. */
type SafeTag =
  | 'p' | 'br' | 'hr' | 'h3' | 'h4' | 'h5' | 'h6' | 'strong' | 'em' | 'u' | 's' | 'sub' | 'sup' | 'blockquote' | 'pre' | 'code'
  | 'ul' | 'ol' | 'li' | 'dl' | 'dt' | 'dd' | 'table' | 'thead' | 'tbody' | 'tfoot' | 'tr' | 'th' | 'td' | 'caption' | 'a' | 'span' | 'div'

export type SafeNode =
  | { kind: 'text'; text: string }
  | { kind: 'roll'; command: string; label: string }
  | { kind: 'element'; tag: SafeTag; href?: string; colSpan?: number; rowSpan?: number; children: SafeNode[] }

/** The most input read: a longer page is cut there. */
const MOST_HTML = 200_000

/**
 * Each element kept, by its name in the input, and what it is drawn as. A page's headings start
 * under the window's own title, so h1 is drawn as h3.
 */
const KEPT: Readonly<Record<string, SafeTag>> = {
  p: 'p', br: 'br', hr: 'hr', h1: 'h3', h2: 'h4', h3: 'h5', h4: 'h6', h5: 'h6', h6: 'h6',
  strong: 'strong', b: 'strong', em: 'em', i: 'em', u: 'u', s: 's', del: 's', strike: 's', ins: 'u', sub: 'sub', sup: 'sup',
  blockquote: 'blockquote', pre: 'pre', code: 'code', ul: 'ul', ol: 'ol', li: 'li', dl: 'dl', dt: 'dt', dd: 'dd',
  table: 'table', thead: 'thead', tbody: 'tbody', tfoot: 'tfoot', tr: 'tr', th: 'th', td: 'td', caption: 'caption',
  a: 'a', span: 'span', div: 'div', section: 'div', article: 'div', aside: 'div', header: 'div', footer: 'div', figure: 'div', figcaption: 'div',
}

/** The kept elements that sit in a line of text, which a chat message keeps. */
const INLINE: ReadonlySet<SafeTag> = new Set<SafeTag>(['br', 'strong', 'em', 'u', 's', 'sub', 'sup', 'code', 'a', 'span'])

/** Elements dropped with everything in them. */
const DROPPED: ReadonlySet<string> = new Set([
  'script', 'style', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'template', 'noscript', 'svg', 'math', 'textarea', 'select',
  'button', 'head', 'title', 'canvas', 'audio', 'video', 'picture', 'source', 'track', 'map', 'xmp', 'plaintext', 'noembed', 'noframes',
])

const VOID: ReadonlySet<string> = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'base', 'col', 'area', 'wbr', 'param', 'source', 'track', 'embed'])

/** Opening one of these closes an open paragraph, as HTML does. */
const CLOSES_P: ReadonlySet<string> = new Set(['p', 'div', 'ul', 'ol', 'dl', 'table', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'pre', 'hr'])

const SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:', 'mailto:'])
const MOST_SPAN = 50

const ENTITIES: Readonly<Record<string, string>> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'', nbsp: ' ', ndash: '–', mdash: '—', hellip: '…', lsquo: '‘', rsquo: '’',
  ldquo: '“', rdquo: '”', times: '×', minus: '−', deg: '°', frac12: '½', frac14: '¼', frac34: '¾', middot: '·', bull: '•', copy: '©',
}

type Tag = { name: string; closing: boolean; attrs: Record<string, string> }

/** Turns character references into the characters they stand for; one it does not know stays as written. */
export function decodeEntities(text: string): string {
  let out = ''
  let at = 0
  while (at < text.length) {
    const amp = text.indexOf('&', at)
    if (amp < 0) break
    const semi = text.indexOf(';', amp)
    out += text.slice(at, amp)
    const name = semi > amp && semi - amp <= 10 ? text.slice(amp + 1, semi) : ''
    const code = name.startsWith('#x') || name.startsWith('#X') ? parseInt(name.slice(2), 16) : name.startsWith('#') ? parseInt(name.slice(1), 10) : NaN
    const valid = code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)
    const char = Number.isNaN(code) ? ENTITIES[name] : valid ? String.fromCodePoint(code) : undefined
    if (char === undefined) {
      out += '&'
      at = amp + 1
    } else {
      out += char
      at = semi + 1
    }
  }
  return out + text.slice(at)
}

/**
 * An inline roll, `[[/r 1d20]]` or `[[1d4]]{Label}`, and a link, `@UUID[Actor.id]{Label}` or `@Embed[…]`;
 * every part bounded, so no input makes them slow.
 */
const INLINE_ROLL = /\[\[\/?(?:r|roll|gmr|br|sr|publicroll)?\s*([^\]]{0,200})\]\](?:\{([^}]{0,200})\})?/g
const LINK = /@([A-Za-z]{1,30})\[([^\]]{0,500})\](?:\{([^}]{0,500})\})?/g
/** An inline roll as a roll to make: the command, if it names one, the formula, and the label. */
const ROLL_TO_MAKE = /\[\[(\/(?:r|roll|gmr|gmroll|br|blindroll|sr|selfroll|pr|publicroll)\s+)?([^\]]{1,200})\]\](?:\{([^}]{1,200})\})?/g

/**
 * Foundry's inline rolls read as their labels or formulas. Its links read as their labels; one with no
 * label reads as what it names when that is words, as `@Check[dex]`, and as nothing when it names a
 * document by its id, which only Foundry could put a name to. An embed, which draws another document
 * in its place, reads as nothing.
 */
export function plainEnrichers(text: string): string {
  return text
    .replace(INLINE_ROLL, (_all, formula: string, label?: string) => label ?? formula.trim())
    .replace(LINK, (_all, kind: string, target: string, label?: string) => {
      if (kind === 'Embed') return ''
      if (label !== undefined) return label
      return /^(?:Compendium|Actor|Item|JournalEntry|Scene|RollTable|Macro|Cards|Playlist)\.|\.[A-Za-z0-9]{16}\b/.test(target) ? '' : target
    })
}

/** Reads one tag at `from`, which holds a `<`: the tag and where reading goes on, or null when what is there is no tag. */
function readTag(html: string, from: number): { tag: Tag; next: number } | null {
  let at = from + 1
  const closing = html[at] === '/'
  if (closing) at++
  const start = at
  while (at < html.length && /[A-Za-z0-9-]/.test(html[at]!)) at++
  if (at === start || !/[A-Za-z]/.test(html[start]!)) return null
  const name = html.slice(start, at).toLowerCase()
  const attrs: Record<string, string> = {}
  while (at < html.length && html[at] !== '>') {
    if (/[\s/]/.test(html[at]!)) {
      at++
      continue
    }
    const nameStart = at
    while (at < html.length && !/[\s=>/]/.test(html[at]!)) at++
    const attr = html.slice(nameStart, at).toLowerCase()
    while (at < html.length && /\s/.test(html[at]!)) at++
    let value = ''
    if (html[at] === '=') {
      at++
      while (at < html.length && /\s/.test(html[at]!)) at++
      const quote = html[at]
      if (quote === '"' || quote === '\'') {
        const end = html.indexOf(quote, at + 1)
        value = html.slice(at + 1, end < 0 ? html.length : end)
        at = end < 0 ? html.length : end + 1
      } else {
        const valueStart = at
        while (at < html.length && !/[\s>]/.test(html[at]!)) at++
        value = html.slice(valueStart, at)
      }
    }
    if (attr && !(attr in attrs)) attrs[attr] = decodeEntities(value)
  }
  return { tag: { name, closing, attrs }, next: Math.min(at + 1, html.length) }
}

/** Where reading goes on past a comment or a declaration at a `<`; null when what is there is neither. */
function pastComment(html: string, lt: number): number | null {
  if (html.startsWith('<!--', lt)) {
    const end = html.indexOf('-->', lt + 4)
    return end < 0 ? html.length : end + 3
  }
  if (html[lt + 1] !== '!' && html[lt + 1] !== '?') return null
  const end = html.indexOf('>', lt)
  return end < 0 ? html.length : end + 1
}

/** Where reading goes on past a dropped element opened just before `at`: past its own end, everything in it read as nothing. */
function pastDropped(lower: string, name: string, at: number): number {
  const end = lower.indexOf(`</${name}`, at)
  const close = end < 0 ? -1 : lower.indexOf('>', end)
  return close < 0 ? lower.length : close + 1
}

/** Whether a tag opens a secret block not yet revealed, as Foundry's `section.secret:not(.revealed)`. */
function opensSecret(tag: Tag): boolean {
  const classes = (tag.attrs.class ?? '').split(/\s+/)
  return tag.name === 'section' && !tag.closing && classes.includes('secret') && !classes.includes('revealed')
}

/**
 * HTML without its secret blocks, as Foundry shows a text to one who does not own it: each cut out whole, with the
 * sections inside it; one never closed is cut to the end. Tags, comments and dropped elements are read as
 * `parseSafeHtml` reads them.
 */
export function withoutSecrets(html: string): string {
  const lower = html.toLowerCase()
  let out = ''
  // Where what is kept goes on from, where reading is, and how many sections are open inside a secret block, itself counted.
  let [kept, at, depth] = [0, 0, 0]
  while (at < html.length) {
    const lt = html.indexOf('<', at)
    if (lt < 0) break
    const past = pastComment(html, lt)
    const read = past === null ? readTag(html, lt) : null
    at = past ?? read?.next ?? lt + 1
    if (!read) continue
    const { tag } = read
    if (DROPPED.has(tag.name)) {
      if (!tag.closing && !VOID.has(tag.name)) at = pastDropped(lower, tag.name, at)
    } else if (depth === 0 && opensSecret(tag)) {
      out += html.slice(kept, lt)
      depth = 1
    } else if (depth > 0 && tag.name === 'section') {
      depth += tag.closing ? -1 : 1
      if (depth === 0) kept = at
    }
  }
  return depth > 0 ? out : out + html.slice(kept)
}

/** A link's address, kept only when it is an absolute http, https or mailto address. */
export function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined
  try {
    const url = new URL(href.trim())
    return SCHEMES.has(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}

const span = (value: string | undefined): number | undefined => {
  const n = Number(value)
  return Number.isInteger(n) && n > 1 && n <= MOST_SPAN ? n : undefined
}

/** The element a kept tag opens, with only the attributes its kind may keep. A link with no address it may keep is plain text. */
function elementOf(tag: Tag, drawn: SafeTag): Extract<SafeNode, { kind: 'element' }> {
  const href = drawn === 'a' ? safeHref(tag.attrs.href) : undefined
  const element: Extract<SafeNode, { kind: 'element' }> = { kind: 'element', tag: drawn === 'a' && !href ? 'span' : drawn, children: [] }
  if (href) element.href = href
  if (drawn === 'td' || drawn === 'th') {
    const colSpan = span(tag.attrs.colspan)
    const rowSpan = span(tag.attrs.rowspan)
    if (colSpan) element.colSpan = colSpan
    if (rowSpan) element.rowSpan = rowSpan
  }
  return element
}

/** Parses HTML into the tree of what may be drawn of it; `inline` keeps only the elements that sit in a line of text. */
export function parseSafeHtml(input: string, { inline = false, rolls = false }: { inline?: boolean; rolls?: boolean } = {}): SafeNode[] {
  const html = input.slice(0, MOST_HTML)
  const lower = html.toLowerCase()
  const root: SafeNode[] = []
  // The elements open now, innermost last, each with the name it was opened by.
  const open: { name: string; element: Extract<SafeNode, { kind: 'element' }> }[] = []
  const children = (): SafeNode[] => open.at(-1)?.element.children ?? root
  const inPre = (): boolean => open.some(each => each.element.tag === 'pre')
  /** Text, its inline rolls rolls to make when `rolls` asks for them, and read as their labels otherwise. */
  const addText = (raw: string): void => {
    const decoded = decodeEntities(raw)
    if (!rolls) return addPlain(plainEnrichers(decoded))
    let from = 0
    for (const match of decoded.matchAll(ROLL_TO_MAKE)) {
      addPlain(plainEnrichers(decoded.slice(from, match.index)))
      const formula = match[2]!.trim()
      children().push({ kind: 'roll', command: `${(match[1] ?? '/r ').trim()} ${formula}`, label: match[3] ?? formula })
      from = match.index + match[0].length
    }
    addPlain(plainEnrichers(decoded.slice(from)))
  }
  const addPlain = (text: string): void => {
    const shown = inPre() ? text : text.replace(/\s+/g, ' ')
    if (!shown) return
    const list = children()
    const last = list.at(-1)
    // Outside pre, a space running on from the text before is one space.
    if (last?.kind === 'text') last.text += !inPre() && /\s$/.test(last.text) ? shown.replace(/^\s+/, '') : shown
    else list.push({ kind: 'text', text: shown })
  }
  /** Closes the innermost open element when it is one of these, as opening another of its kind or a block does in HTML. */
  const closeOpen = (...tags: SafeTag[]): void => {
    const innermost = open.at(-1)?.element.tag
    if (innermost && tags.includes(innermost)) open.pop()
  }

  let at = 0
  while (at < html.length) {
    const lt = html.indexOf('<', at)
    if (lt < 0) {
      addText(html.slice(at))
      break
    }
    if (lt > at) addText(html.slice(at, lt))
    const past = pastComment(html, lt)
    if (past !== null) {
      at = past
      continue
    }
    const read = readTag(html, lt)
    if (!read) {
      addText('<')
      at = lt + 1
      continue
    }
    const { tag, next } = read
    at = next
    if (DROPPED.has(tag.name)) {
      if (!tag.closing && !VOID.has(tag.name)) at = pastDropped(lower, tag.name, at)
      continue
    }
    if (tag.name === 'img') {
      const alt = tag.attrs.alt?.trim()
      if (!tag.closing && alt) addText(` [${alt}] `)
      continue
    }
    const drawn = KEPT[tag.name]
    if (!drawn) continue
    if (inline && !INLINE.has(drawn)) {
      // In a line of text, a block's edge is a space between words.
      addText(' ')
      continue
    }
    if (tag.closing) {
      const index = open.findLastIndex(each => each.name === tag.name)
      if (index >= 0) open.length = index
      continue
    }
    if (CLOSES_P.has(drawn)) closeOpen('p')
    if (drawn === 'li') closeOpen('li')
    if (drawn === 'tr') closeOpen('td', 'th')
    if (drawn === 'tr') closeOpen('tr')
    if (drawn === 'td' || drawn === 'th') closeOpen('td', 'th')
    const element = elementOf(tag, drawn)
    children().push(element)
    if (!VOID.has(tag.name)) open.push({ name: tag.name, element })
  }
  return root
}

/** The text of a tree, as one line, for a short summary. */
export function textOf(nodes: readonly SafeNode[]): string {
  return nodes.map(node => (node.kind === 'text' ? node.text : node.kind === 'roll' ? node.label : ` ${textOf(node.children)} `))
    .join('').replace(/\s+/g, ' ').trim()
}
