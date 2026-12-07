/**
 * `T` when it lists every member of `U`, and `never` when it leaves one out. A list in config/ is typed by the union it
 * lists, written out in types/, so a list that leaves a member out or misspells one does not compile.
 */
export type EveryOf<U, T extends readonly U[]> = [Exclude<U, T[number]>] extends [never] ? T : never
