import en from './en.json';

export type TranslationKey = keyof typeof en;

export function translate(key: TranslationKey): string {
  return en[key];
}
