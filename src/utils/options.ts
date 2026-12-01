/**
 * Options set on a form a game system describes as fields (@crit-fumble/core-engine/models/system), such as the
 * character creation options of a Starting Scene. The engine checks and words them by the fields
 * alone, so it knows no system's options.
 */
import type { OptionField, Options } from '../models/system.ts'

/** Every field at its default. */
export const defaultOptions = (fields: readonly OptionField[]): Options =>
  Object.fromEntries(fields.map(field => [field.id, field.kind === 'one' ? field.default : [...field.default]]))

/**
 * Options as given, checked against the fields: each field one of its choices, or for a field of
 * several at least its fewest and none twice, in the order of its choices. A field left out takes
 * its default. Returns the options, or why not in words.
 */
export function checkOptions(fields: readonly OptionField[], given: unknown): Options | string {
  if (given === null || typeof given !== 'object' || Array.isArray(given)) return 'The options are not a set of fields.'
  const values = given as Record<string, unknown>
  const known = new Set(fields.map(field => field.id))
  const stray = Object.keys(values).find(id => !known.has(id))
  if (stray !== undefined) return `There is no option called "${stray}".`
  const options: Options = {}
  for (const field of fields) {
    const value = values[field.id]
    const ids = field.choices.map(choice => choice.id)
    if (field.kind === 'one') {
      if (value === undefined) options[field.id] = field.default
      else if (typeof value === 'string' && ids.includes(value)) options[field.id] = value
      else return `${field.label} must be one of: ${field.choices.map(choice => choice.label).join(', ')}.`
      continue
    }
    if (value === undefined) {
      options[field.id] = [...field.default]
      continue
    }
    if (!Array.isArray(value) || !value.every(each => typeof each === 'string' && ids.includes(each)) || new Set(value).size !== value.length) {
      return `${field.label} must be some of: ${field.choices.map(choice => choice.label).join(', ')}.`
    }
    if (value.length < field.min) return `${field.label} needs at least ${field.min}.`
    options[field.id] = ids.filter(id => value.includes(id))
  }
  return options
}

/** What options allow, in words, a line to each field: its label and what it is set to. */
export function describeOptions(fields: readonly OptionField[], options: Options): string[] {
  return fields.map(field => {
    const value = options[field.id] ?? field.default
    const chosen = (Array.isArray(value) ? value : [value]).flatMap(id => field.choices.find(choice => choice.id === id)?.label ?? [])
    const all = field.kind === 'many' && field.choices.length > 2 && chosen.length === field.choices.length
    return `${field.label}: ${all ? 'any' : chosen.length > 1 ? `${chosen.slice(0, -1).join(', ')} or ${chosen.at(-1)}` : (chosen[0] ?? 'none')}.`
  })
}
