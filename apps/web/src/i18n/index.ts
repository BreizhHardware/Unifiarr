import en from './en.json';

export type TranslationKey = keyof typeof en;

// Replaces {name} placeholders with the given values.
export function translate(key: TranslationKey, values: Record<string, string> = {}): string {
  return en[key].replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
}
