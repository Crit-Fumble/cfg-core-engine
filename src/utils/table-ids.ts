/**
 * Tables' ids (owner, 2026-11-27 and 2026-11-29): a party's table for each world it plays, a world's solo table for those who
 * play with no party, a world's build table where those who build it build, apart from play, and the shared play every
 * table comes into, as it is kept.
 */

/** What the shared play is kept as, beside the build tables. */
export const SHARED_PLAY = 'shared'

/** What a table's id looks like: a party's id, or `solo` or `build`, then `~` and the world's id. */
export const TABLE_ID_SHAPE = /^[a-z0-9-]{1,64}~[a-z0-9][a-z0-9-]{0,63}$/

/** A world's solo table, where those its grants reach play with no party, by the world's id. */
export const soloTable = (world: string): string => `solo~${world}`

/** A world's build table, by the world's id, and whether a table is one. */
export const buildTable = (world: string): string => `build~${world}`
export const isBuildTable = (table: string): boolean => table.startsWith('build~')

/** A party's table for one of the worlds it plays. */
export const partyTable = (party: string, world: string): string => `${party}~${world}`

/** The party a table is for, by the table's id; none for a solo or a build table. */
export const partyOfTable = (table: string): string | null => {
  const party = table.slice(0, table.indexOf('~'))
  return party === 'solo' || party === 'build' ? null : party
}

/** The world a table runs, by the table's id. */
export const worldOfTable = (table: string): string => table.slice(table.indexOf('~') + 1)
