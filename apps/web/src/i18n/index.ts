import en from './en.json';

export type TranslationKey = keyof typeof en;

// Translations come from Crowdin, one file per language.
const files = import.meta.glob<Partial<typeof en>>('./*.json', { eager: true, import: 'default' });

let messages: Partial<typeof en> = en;

// Uses the first preferred language that has a file. English fills the gaps.
export function setLanguage(preferred: readonly string[]) {
  const language =
    preferred.map((tag) => tag.split('-')[0]!).find((tag) => `./${tag}.json` in files) ?? 'en';
  messages = files[`./${language}.json`]!;
  document.documentElement.lang = language;
}

// Replaces {name} placeholders with the given values.
// Tells whether a name built at run time has a string.
export const isKey = (name: string): name is TranslationKey => name in en;

export function translate(key: TranslationKey, values: Record<string, string> = {}): string {
  const text = messages[key] ?? en[key];
  return text.replace(/\{(\w+)\}/g, (placeholder, name) => values[name] ?? placeholder);
}
