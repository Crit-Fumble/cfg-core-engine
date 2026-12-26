/**
 * Dice formulas, as Foundry's Roll reads them (its client/dice/grammar.pegjs and terms/die.mjs), the
 * part a tabletop game needs: dice (`4d6`, `d20`, `d%`, a count or faces in parentheses), whole and
 * decimal numbers, `+ - * / %` with * / % before + -, parentheses, the functions floor, ceil, round,
 * abs, min and max, a `[flavor]` label after any term, and `@path` for a number (or a formula) from
 * the roll data a game system gives (`@abilities.str.mod`).
 *
 * A die's modifiers follow it, as Foundry's: `kh`/`k` and `kl` keep the highest or lowest N (1 if
 * none given), `dh` and `dl`/`d` drop them; `r` rerolls once those that match and `rr` until none do
 * (`r1`, `r<3`, a count before the comparison limits how many: `r2<3`); `x` explodes those that match
 * (the highest face if none given) and `xo` once; `min` and `max` raise or lower each face to a
 * number; `cs` and `cf` count the faces that match as 1 each, the rest as 0 (Foundry's success and
 * failure counts). A comparison is `=`, `<`, `<=`, `>` or `>=`.
 *
 * A formula is refused, never rolled in part, past its limits: so long a text (before and after its
 * data is put in), so many dice in a term or rolled in all (rerolls and explosions counted), so many
 * faces, so many terms, so deep.
 */
import type { RollData } from '../types/formula.ts'
import type { Rng } from '../types/dice.ts'

export const FORMULA_LIMITS = { length: 200, diceInTerm: 100, diceRolled: 300, faces: 1000, terms: 50, depth: 8 } as const

/** A die rolled: its face, and whether it counts (not dropped or rerolled away). */
type DieResult = { result: number; active: boolean }

/** A formula rolled: its total, every face rolled in order (for the game log), and the formula as it was read. */
export type Rolled = { total: number; faces: number[]; formula: string }

type Node =
  | { kind: 'number'; value: number }
  | { kind: 'dice'; count: Node; faces: Node; modifiers: string[] }
  | { kind: 'op'; op: string; left: Node; right: Node }
  | { kind: 'negate'; of: Node }
  | { kind: 'call'; name: string; args: Node[] }

const FUNCTIONS: Readonly<Record<string, (...values: number[]) => number>> = {
  floor: Math.floor, ceil: Math.ceil, round: Math.round, abs: Math.abs, min: Math.min, max: Math.max,
}
/** Each modifier's name, the longer first where one starts another. */
const MODIFIER = /^(kh|kl|k|dh|dl|d|rr|r|xo|x|min|max|cs|cf)(\d+)?([<>=]+)?(\d+)?$/i
const COMPARISONS: ReadonlySet<string> = new Set(['=', '<', '<=', '>', '>='])

class FormulaError extends Error {}

function refuseTooLong(text: string): void {
  if (text.length > FORMULA_LIMITS.length) throw new FormulaError(`A formula is at most ${FORMULA_LIMITS.length} characters.`)
}

/**
 * Replaces each `@path` with its value from the roll data: a number, or a formula in parentheses. Each formula put in is held to
 * the length of a whole one, before and after its own are, so formulas that name each other cannot multiply past it.
 */
function withData(text: string, data: RollData, depth = 0): string {
  refuseTooLong(text)
  const filled = text.replace(/@([a-z_][\w.]*)/gi, (_whole, path: string) => {
    let value: RollData[string] = data
    for (const key of path.split('.')) value = typeof value === 'object' && value !== null ? value[key] : undefined
    if (typeof value === 'number') return String(value)
    if (typeof value === 'string' && depth < FORMULA_LIMITS.depth) return `(${withData(value, data, depth + 1)})`
    throw new FormulaError(`There is nothing for @${path}.`)
  })
  refuseTooLong(filled)
  return filled
}

/** Reads a formula into terms, or throws a FormulaError saying why not. */
function parse(text: string): Node {
  let at = 0
  let terms = 0
  const space = (): void => {
    while (text[at] === ' ') at++
  }
  const peek = (): string => (space(), text[at] ?? '')
  const flavor = (): void => {
    if (peek() !== '[') return
    const end = text.indexOf(']', at)
    if (end < 0) throw new FormulaError('A [label] is not closed.')
    at = end + 1
  }
  const counted = (node: Node): Node => {
    if (++terms > FORMULA_LIMITS.terms) throw new FormulaError(`A formula has at most ${FORMULA_LIMITS.terms} terms.`)
    return node
  }
  const number = (): Node | null => {
    const found = /^\d+(\.\d+)?/.exec(text.slice(at))
    if (!found) return null
    at += found[0].length
    return { kind: 'number', value: Number(found[0]) }
  }
  const group = (depth: number): Node | null => {
    if (peek() !== '(') return null
    at++
    const inner = sum(depth + 1)
    if (peek() !== ')') throw new FormulaError('A parenthesis is not closed.')
    at++
    return inner
  }
  const dice = (count: Node, depth: number): Node => {
    at++
    let faces: Node | null
    if (text[at] === '%') {
      at++
      faces = { kind: 'number', value: 100 }
    } else faces = group(depth) ?? number()
    if (!faces) throw new FormulaError('A die wants its number of faces: d6, d20, d%.')
    const found = /^[a-z][^ ()[\]+\-*/%,]*/i.exec(text.slice(at))
    at += found?.[0].length ?? 0
    const modifiers = found ? [...found[0].matchAll(/[a-z]+[^a-z]*/gi)].map(each => each[0]) : []
    for (const modifier of modifiers) {
      const parts = MODIFIER.exec(modifier)
      if (!parts || (parts[3] && !COMPARISONS.has(parts[3]))) throw new FormulaError(`${modifier} is not a modifier of dice.`)
    }
    flavor()
    return counted({ kind: 'dice', count, faces, modifiers })
  }
  const primary = (depth: number): Node => {
    if (depth > FORMULA_LIMITS.depth) throw new FormulaError('A formula is nested too deep.')
    space()
    const name = /^([a-z]+)\(/i.exec(text.slice(at))
    if (name && FUNCTIONS[name[1]!.toLowerCase()]) {
      at += name[0].length
      const args = [sum(depth + 1)]
      while (peek() === ',') {
        at++
        args.push(sum(depth + 1))
      }
      if (peek() !== ')') throw new FormulaError('A function\'s parenthesis is not closed.')
      at++
      flavor()
      return counted({ kind: 'call', name: name[1]!.toLowerCase(), args })
    }
    const lead = group(depth) ?? number()
    if (/^[dD]/.test(text[at] ?? '')) return dice(lead ?? { kind: 'number', value: 1 }, depth)
    if (!lead) throw new FormulaError(text[at] ? `"${text.slice(at, at + 10)}" is not part of a formula.` : 'The formula ends too soon.')
    flavor()
    return lead.kind === 'number' ? counted(lead) : lead
  }
  const unary = (depth: number): Node => {
    const sign = peek()
    if (sign === '-' || sign === '+') {
      at++
      const of = unary(depth)
      return sign === '-' ? { kind: 'negate', of } : of
    }
    return primary(depth)
  }
  const product = (depth: number): Node => {
    let left = unary(depth)
    while ('*/%'.includes(peek()) && peek()) {
      const op = text[at++]!
      left = { kind: 'op', op, left, right: unary(depth) }
    }
    return left
  }
  const sum = (depth: number): Node => {
    let left = product(depth)
    while ('+-'.includes(peek()) && peek()) {
      const op = text[at++]!
      left = { kind: 'op', op, left, right: product(depth) }
    }
    return left
  }
  const tree = sum(0)
  if (peek()) throw new FormulaError(`"${text.slice(at, at + 10)}" is not part of a formula.`)
  return tree
}

const compare = (value: number, comparison: string, target: number): boolean =>
  comparison === '<' ? value < target
    : comparison === '<=' ? value <= target
    : comparison === '>' ? value > target
    : comparison === '>=' ? value >= target
    : value === target

/** Keeps or drops the highest or lowest `number` of the dice still counting, as Foundry's _keepOrDrop. */
function keepOrDrop(results: DieResult[], number: number, keep: boolean, highest: boolean): void {
  const active = results.filter(each => each.active).sort((a, b) => (highest ? b.result - a.result : a.result - b.result))
  const kept = new Set(keep ? active.slice(0, number) : active.slice(number))
  for (const each of active) each.active = kept.has(each)
}

type Rolling = { rng: Rng; faces: number[]; rolled: number; critical: boolean }

function rollDie(rolling: Rolling, faces: number): DieResult {
  if (++rolling.rolled > FORMULA_LIMITS.diceRolled) throw new FormulaError(`A formula rolls at most ${FORMULA_LIMITS.diceRolled} dice.`)
  const result = rolling.rng(faces)
  rolling.faces.push(result)
  return { result, active: true }
}

/** Rolls a term of dice with its modifiers: what it adds up to. */
function rollDice(node: Extract<Node, { kind: 'dice' }>, rolling: Rolling): number {
  const count = evaluate(node.count, rolling) * (rolling.critical ? 2 : 1)
  const faces = evaluate(node.faces, rolling)
  if (!Number.isInteger(count) || count < 0 || count > FORMULA_LIMITS.diceInTerm) {
    throw new FormulaError(`A term rolls from 0 to ${FORMULA_LIMITS.diceInTerm} dice.`)
  }
  if (!Number.isInteger(faces) || faces < 1 || faces > FORMULA_LIMITS.faces) throw new FormulaError(`A die has from 1 to ${FORMULA_LIMITS.faces} faces.`)
  if (faces === 1 && node.modifiers.some(modifier => /^x/i.test(modifier))) throw new FormulaError('A one-faced die cannot explode.')
  const results = Array.from({ length: count }, () => rollDie(rolling, faces))
  let counts: number[] | null = null
  for (const modifier of node.modifiers) {
    const [, name, first, comparison, second] = MODIFIER.exec(modifier)!.map(part => part?.toLowerCase())
    // As Foundry's: a number alone is the target; one before a comparison limits how many times.
    const target = second !== undefined ? Number(second) : !comparison && first !== undefined ? Number(first) : null
    let times = comparison || second !== undefined ? (first !== undefined ? Number(first) : Infinity) : Infinity
    const how = comparison ?? '='
    if (name === 'r' || name === 'rr' || name === 'x' || name === 'xo') {
      const exploding = name.startsWith('x')
      const aim = target ?? (exploding ? faces : 1)
      const initial = results.length
      for (let index = 0; index < results.length && times > 0; index++) {
        const each = results[index]!
        if ((name === 'r' || name === 'xo') && index >= initial) break
        if (!each.active || !compare(each.result, how, aim)) continue
        if (!exploding) each.active = false
        results.push(rollDie(rolling, faces))
        times--
      }
    } else if (name === 'k' || name === 'kh' || name === 'kl') keepOrDrop(results, Number(first ?? 1), true, name !== 'kl')
    else if (name === 'd' || name === 'dl' || name === 'dh') keepOrDrop(results, Number(first ?? 1), false, name === 'dh')
    else if (name === 'min' || name === 'max') {
      const bound = Number(first ?? 0)
      counts = results.map((each, index) => {
        const value = counts?.[index] ?? each.result
        return name === 'min' ? Math.max(value, bound) : Math.min(value, bound)
      })
    } else counts = results.map(each => (compare(each.result, how, target ?? (name === 'cs' ? faces : 1)) ? 1 : 0))
  }
  return results.reduce((total, each, index) => total + (each.active ? (counts?.[index] ?? each.result) : 0), 0)
}

function evaluate(node: Node, rolling: Rolling): number {
  if (node.kind === 'number') return node.value
  if (node.kind === 'negate') return -evaluate(node.of, rolling)
  if (node.kind === 'dice') return rollDice(node, rolling)
  if (node.kind === 'call') return FUNCTIONS[node.name]!(...node.args.map(arg => evaluate(arg, rolling)))
  const left = evaluate(node.left, rolling)
  const right = evaluate(node.right, rolling)
  if ((node.op === '/' || node.op === '%') && right === 0) throw new FormulaError('A formula cannot divide by zero.')
  return node.op === '+' ? left + right : node.op === '-' ? left - right : node.op === '*' ? left * right : node.op === '/' ? left / right : left % right
}

/**
 * Rolls a formula with the roll data given: its total, every face, and the formula with the data put in; or why it
 * cannot be rolled. A Critical Hit's damage doubles every term's dice, as dnd5e's does.
 */
export function rollFormula(text: string, rng: Rng, options: { data?: RollData; critical?: boolean } = {}): Rolled | { error: string } {
  try {
    const formula = withData(text, options.data ?? {}).trim()
    const rolling: Rolling = { rng, faces: [], rolled: 0, critical: options.critical ?? false }
    const total = evaluate(parse(formula), rolling)
    if (!Number.isFinite(total)) throw new FormulaError('A formula comes to no number.')
    return { total, faces: rolling.faces, formula: options.critical ? doubled(formula) : formula }
  } catch (error) {
    if (error instanceof FormulaError) return { error: error.message }
    throw error
  }
}

/** Rolls a formula the game itself wrote, which must read: one that does not is a fault in the game, not in play. */
export function rollKnown(text: string, rng: Rng, options: { data?: RollData; critical?: boolean } = {}): Rolled {
  const rolled = rollFormula(text, rng, options)
  if ('error' in rolled) throw new Error(`${text}: ${rolled.error}`)
  return rolled
}

/**
 * Why a formula kept to be rolled later would not roll, or null: it must read, and roll with every die at its lowest and at its
 * highest, so one past the limits on dice, or dividing by zero, is refused when it is kept, not when it is rolled.
 */
export function formulaError(text: string, data: RollData = {}): string | null {
  for (const rng of [() => 1, (sides: number) => sides] as const) {
    const rolled = rollFormula(text, rng, { data })
    if ('error' in rolled) return rolled.error
  }
  return null
}

/** The formula as a Critical Hit rolls it, every plain count of dice doubled, for the game log ("2d6+3" for "1d6+3"). */
const doubled = (formula: string): string => formula.replace(/(^|[^\w)])(\d*)d(\d|%|\()/gi, (_whole, before: string, count: string, after: string) =>
  `${before}${Number(count || 1) * 2}d${after}`)
