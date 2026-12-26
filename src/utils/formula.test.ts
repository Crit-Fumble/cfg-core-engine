import assert from 'node:assert/strict'
import { test } from 'node:test'
import { FORMULA_LIMITS, formulaError, rollFormula, type Rolled } from './formula.ts'
import { scriptedRng } from './dice.ts'
import type { RollData } from '../types/formula.ts'

const roll = (text: string, faces: number[], options = {}): Rolled => {
  const rng = scriptedRng(faces)
  const rolled = rollFormula(text, rng, options)
  if ('error' in rolled) assert.fail(`${text}: ${rolled.error}`)
  assert.equal(rng.remaining(), 0, `${text} rolls every face scripted`)
  return rolled
}
const total = (text: string, faces: number[], options = {}): number => roll(text, faces, options).total

test('dice, numbers and arithmetic, * and / before + and -, with parentheses, labels and spaces as Foundry reads them', () => {
  assert.deepEqual(roll('1d20 + 5', [12]), { total: 17, faces: [12], formula: '1d20 + 5' })
  assert.equal(total('d20', [7]), 7)
  assert.equal(total('2d6+3', [4, 5]), 12)
  assert.equal(total('d%', [42]), 42)
  assert.equal(total('2 + 3 * 4', []), 14)
  assert.equal(total('(2 + 3) * 4', []), 20)
  assert.equal(total('10 / 4', []), 2.5)
  assert.equal(total('-1d4 + 10', [3]), 7)
  assert.equal(total('(1+1)d(2*3)', [6, 1]), 7, 'a count and faces in parentheses')
  assert.equal(total('1d8[slashing] + 2[strength]', [5]), 7, 'labels are read past')
  assert.equal(total('floor(7 / 2) + ceil(1.2) + round(2.5) + abs(-3) + min(4, 9) + max(1d4, 2)', [1]), 3 + 2 + 3 + 3 + 4 + 2)
})

test('keep and drop, highest and lowest, as Foundry\'s modifiers', () => {
  assert.equal(total('2d20kh', [3, 17]), 17)
  assert.equal(total('2d20kl', [3, 17]), 3)
  assert.equal(total('2d20k', [3, 17]), 17, 'k keeps the highest')
  assert.equal(total('4d6kh3', [1, 4, 6, 3]), 13)
  assert.equal(total('4d6dl', [1, 4, 6, 3]), 13, 'dl drops the lowest one')
  assert.equal(total('4d6d1', [1, 4, 6, 3]), 13, 'd drops the lowest')
  assert.equal(total('4d6dh2', [1, 4, 6, 3]), 4)
  assert.deepEqual(roll('2d20kh+3', [3, 17]).faces, [3, 17], 'every face rolled is told')
})

test('rerolls, explosions, least and most faces, and counting successes and failures', () => {
  assert.equal(total('1d6r1', [1, 1]), 1, 'r rerolls once')
  assert.equal(total('1d6rr1', [1, 1, 4]), 4, 'rr rerolls until it does not match')
  assert.equal(total('2d10r<3', [2, 9, 5]), 14)
  assert.equal(total('3d10r1<3', [2, 1, 9, 5]), 1 + 9 + 5, 'a count before the comparison: one reroll, of the first that matches')
  assert.equal(total('1d6x', [6, 6, 2]), 14, 'x explodes on the highest face, and again')
  assert.equal(total('1d6xo', [6, 6]), 12, 'xo explodes once')
  assert.equal(total('2d6x>=5', [5, 1, 3]), 9)
  assert.equal(total('4d6min3', [1, 2, 5, 6]), 3 + 3 + 5 + 6)
  assert.equal(total('3d6max4', [1, 5, 6]), 1 + 4 + 4)
  assert.equal(total('5d10cs>=7', [7, 3, 10, 6, 8]), 3)
  assert.equal(total('3d6cf<3', [1, 2, 6]), 2)
})

test('@ reads numbers and formulas from the roll data, and a Critical Hit doubles the dice', () => {
  const data = { abilities: { str: { mod: 3 } }, prof: 2, bonus: '1d4' }
  assert.equal(total('1d20 + @abilities.str.mod + @prof', [10], { data }), 15)
  assert.deepEqual(roll('1d6 + @bonus', [2, 3], { data }), { total: 5, faces: [2, 3], formula: '1d6 + (1d4)' })
  assert.deepEqual(roll('1d6+3', [2, 5], { critical: true }), { total: 10, faces: [2, 5], formula: '2d6+3' })
  assert.deepEqual(roll('d8 + 2d6', [1, 2, 3, 4, 5, 6], { critical: true }).formula, '2d8 + 4d6')
})

test('a formula too long once its @ values are put in is refused, however they grow', () => {
  const long = '1'.repeat(FORMULA_LIMITS.length)
  const error = (text: string, data: RollData): string | undefined => {
    const rolled = rollFormula(text, scriptedRng([]), { data })
    return 'error' in rolled ? rolled.error : undefined
  }
  assert.equal(error('@bonus', { bonus: long.slice(2) }), undefined, 'as long as a formula may be, its parentheses counted')
  assert.match(error('@bonus', { bonus: long.slice(1) }) ?? '', /at most 200 characters/)
  assert.match(error('@bonus + @bonus', { bonus: long.slice(100) }) ?? '', /at most 200 characters/)
  const twenty = (path: string): string => Array.from({ length: 20 }, () => path).join('+')
  const growing = { a: twenty('@b'), b: twenty('@c'), c: twenty('@d'), d: 1 }
  assert.match(error('@a', growing) ?? '', /at most 200 characters/, 'formulas that name each other are refused before they multiply')
})

test('a formula that does not read, or passes its limits, is refused whole and rolls nothing', () => {
  const refused = (text: string, data = {}): string => {
    const rng = scriptedRng([])
    const rolled = rollFormula(text, rng, { data })
    assert.ok('error' in rolled, `${text} is refused`)
    return rolled.error
  }
  assert.match(refused('1d6 +'), /ends too soon/)
  assert.match(refused('2d'), /number of faces/)
  assert.match(refused('1d6q'), /q is not a modifier/)
  assert.match(refused('(1d6'), /not closed/)
  assert.match(refused('1d6 + @missing'), /nothing for @missing/)
  assert.match(refused('hello'), /not part of a formula/)
  assert.match(refused('1 / 0'), /divide by zero/)
  assert.match(refused(`${FORMULA_LIMITS.diceInTerm + 1}d6`), /0 to 100 dice/)
  assert.match(refused(`1d${FORMULA_LIMITS.faces + 1}`), /1 to 1000 faces/)
  assert.match(refused('1'.padEnd(FORMULA_LIMITS.length + 1, '1')), /at most 200 characters/)
  assert.match(refused(Array.from({ length: FORMULA_LIMITS.terms + 1 }, () => '1').join('+')), /at most 50 terms/)
  assert.match(refused('('.repeat(12) + '1' + ')'.repeat(12)), /nested too deep/)
  assert.match(refused('1d1x'), /cannot explode/)
  assert.match(refused('@a', { a: '@a' }), /nothing for @a/, 'data that names itself ends')
  const endless = rollFormula('1d2rr<3', () => 1)
  assert.ok('error' in endless && /at most 300 dice/.test(endless.error), 'a reroll that never ends stops at the limit')
  assert.equal(formulaError('4d6kh3 + @prof', { prof: 2 }), null)
  assert.match(formulaError('4d6kh3 +') ?? '', /ends too soon/)
  // A formula kept to roll later must roll, at its dice's lowest and highest: one that reads but would not roll is refused now.
  assert.match(formulaError('101d6') ?? '', /0 to 100 dice/)
  assert.match(formulaError('1d6/0') ?? '', /divide by zero/)
  assert.match(formulaError('1d6/(1d2-1)') ?? '', /divide by zero/, 'nor one that divides by zero on its lowest roll')
})
