/**
 * A measured template, as Foundry's MeasuredTemplate document, placed with Measurement Controls: its
 * shape (`t`), the point it starts from in squares (the corner or the middle of one), how long it
 * reaches in feet, and the way it points in degrees, east 0 and turning clockwise as Foundry's does;
 * and the member who placed it. A cone opens 53.13 degrees, as wide at its end as it is long, as
 * Foundry's 5e defaults are, and a ray is 5 feet wide.
 */
export const TEMPLATE_KINDS = ['circle', 'cone', 'rect', 'ray'] as const
export type TemplateKind = (typeof TEMPLATE_KINDS)[number]

export type MeasuredTemplate = { id: string; t: TemplateKind; x: number; y: number; distance: number; direction: number; author: string }

/** A template as a member places it: the server gives it its id and author. */
export type TemplatePlaced = Omit<MeasuredTemplate, 'id' | 'author'>
