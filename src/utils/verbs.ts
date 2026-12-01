/**
 * Verbs with options (models/actions.ts): a verb the one taking it chooses something for as it takes
 * it, as 5e's Influence asks which skill. Each choice is a verb of its own to everyone who takes,
 * selects or names it, its id the verb's and the option's joined: "influence/persuasion", read as
 * "Influence: Persuasion".
 */
import type { Verb } from '../models/actions.ts'

/** The id a verb is taken by with one of its options. */
const optionId = (verb: string, option: string): string => `${verb}/${option}`

/** A verb as what may be taken: itself, or one verb for each of its options. */
export function optionVerbs(verb: Verb): Verb[] {
  if (!verb.options?.length) return [verb]
  return verb.options.map(option => {
    const { options: _options, ...rest } = verb
    return { ...rest, id: optionId(verb.id, option.id), label: `${verb.label}: ${option.label}` }
  })
}

/** The verb among those offered that an id chosen for a cost takes, an option of one as a verb of its own; undefined for none. */
export function chosenVerb(offered: readonly Verb[], id: string, cost: string): Verb | undefined {
  for (const verb of offered) {
    if (verb.cost !== cost) continue
    const found = optionVerbs(verb).find(each => each.id === id)
    if (found) return found
  }
  return undefined
}
