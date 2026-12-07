/** The values `@path` reads: numbers, formulas as text, and objects of more. */
export type RollData = { readonly [key: string]: number | string | RollData | undefined }
