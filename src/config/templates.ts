import type { TemplateKind } from '../types/templates.ts'
import type { EveryOf } from '../types/lists.ts'

const templateKinds = ['circle', 'cone', 'rect', 'ray'] as const
export const TEMPLATE_KINDS: EveryOf<TemplateKind, typeof templateKinds> = templateKinds
