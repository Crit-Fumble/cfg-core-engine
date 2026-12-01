/** Reading a world's settings (models/settings.ts): what each is set to, or its own default. */
import type { SettingField } from '../models/settings.ts'

/** What a setting is set to among `values`, or its default; the empty string for a key no field has. */
export function settingOf(fields: readonly SettingField[], values: Readonly<Record<string, string>>, key: string): string {
  const field = fields.find(each => each.key === key)
  if (!field) return ''
  const value = values[key]
  return value !== undefined && field.choices.some(choice => choice.value === value) ? value : field.default
}

/** Every setting's value, its own where kept and among its choices, else its default. */
export const settingsOf = (fields: readonly SettingField[], values: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(fields.map(field => [field.key, settingOf(fields, values, field.key)]))
