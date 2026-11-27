import { useSettings } from '@/stores/settings'
import { en, type Dictionary, type TranslationKey } from './en'

/** Registered languages. Add new dictionaries here (see en.ts). */
export const LANGUAGES: { code: 'en'; label: string; dictionary: Dictionary }[] = [
  { code: 'en', label: 'English', dictionary: en }
]

export function translate(language: string, key: TranslationKey): string {
  const dictionary = LANGUAGES.find((l) => l.code === language)?.dictionary
  return dictionary?.[key] ?? en[key]
}

/** Hook returning a translator bound to the current language setting. */
export function useT(): (key: TranslationKey) => string {
  const language = useSettings((s) => s.settings?.language ?? 'en')
  return (key) => translate(language, key)
}

export type { TranslationKey }
