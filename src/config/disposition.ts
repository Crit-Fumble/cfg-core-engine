import type { Disposition } from '../types/disposition.ts'
import type { EveryOf } from '../types/lists.ts'

const dispositions = ['friendly', 'neutral', 'hostile', 'secret'] as const
export const DISPOSITIONS: EveryOf<Disposition, typeof dispositions> = dispositions

export const DISPOSITION_LABEL: Readonly<Record<Disposition, string>> = { friendly: 'Friendly', neutral: 'Neutral', hostile: 'Hostile', secret: 'Secret' }
