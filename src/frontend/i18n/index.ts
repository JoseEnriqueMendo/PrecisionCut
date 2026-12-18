import { useCallback } from 'react'
import en from './en.json'
import es from './es.json'
import { useSettingsStore } from '../stores/settingsStore'

export type Lang = 'en' | 'es'
export type TKey = keyof typeof en
type Vars = Record<string, string | number>

// Compile error if es.json is missing a key that en.json has.
const dicts: Record<Lang, Record<TKey, string>> = { en, es }

/** "Hello {name}" + { name: 'Ana' } → "Hello Ana". Falls back to English, then to the key itself. */
export function translate(lang: Lang, key: TKey, vars?: Vars): string {
  const text = dicts[lang]?.[key] ?? dicts.en[key] ?? key
  return vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : text
}

/** For non-React code (toasts from helpers, stores). */
export function t(key: TKey, vars?: Vars): string {
  return translate(useSettingsStore.getState().language, key, vars)
}

/** Re-renders the component when the language changes. */
export function useT() {
  const lang = useSettingsStore((s) => s.language)
  return useCallback((key: TKey, vars?: Vars) => translate(lang, key, vars), [lang])
}
