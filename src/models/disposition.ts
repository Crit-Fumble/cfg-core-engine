/**
 * A token's disposition, as Foundry's (`TokenDocument.disposition`, `CONST.TOKEN_DISPOSITIONS`,
 * stored there as a number: secret -2, hostile -1, neutral 0, friendly 1): how it stands toward the
 * players' characters, which colors its ring when it is selected or targeted. A player's character
 * is friendly; a creature is what its Game Master set, or its kind's (constants/creatures.ts).
 */
export const DISPOSITIONS = ['friendly', 'neutral', 'hostile', 'secret'] as const
export type Disposition = (typeof DISPOSITIONS)[number]

export const DISPOSITION_LABEL: Readonly<Record<Disposition, string>> = { friendly: 'Friendly', neutral: 'Neutral', hostile: 'Hostile', secret: 'Secret' }
