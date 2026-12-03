/** Words as players read them. */

/** What is taken out of a thing said: control and formatting characters, which can hide or reorder text. */
const UNPRINTABLE = /[\p{Cc}\p{Cf}]/gu

/** Something said, with what could hide or reorder text taken out, its spaces closed up, and cut to `most` characters. */
export const cleanSaid = (said: string, most: number): string => said.replace(UNPRINTABLE, ' ').replace(/\s+/g, ' ').trim().slice(0, most)

/** What is typed in chat, its lines kept as Foundry's chat keeps them, each cleaned as words said are and joined by a line break. */
export const cleanChat = (said: string, most: number): string =>
  said.slice(0, most).split('\n').map(line => cleanSaid(line, most)).filter(Boolean).join('<br>')

/** Words joined as a list is said: "Ada, Bo and Cy", or with another last word, "W, A, S or D". */
export const listed = (words: readonly string[], last = 'and'): string =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} ${last} ${words.at(-1)}`

/** "a Player", "an Assistant GM". */
export const article = (label: string): string => `${/^[AEIOU]/.test(label) ? 'an' : 'a'} ${label}`

const ESCAPES: Readonly<Record<string, string>> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }

/** Words as HTML that shows them as they are: every character HTML reads as markup written as itself. */
// scan-ok html-regex: escapes each character, and takes no HTML apart
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, char => ESCAPES[char]!)
