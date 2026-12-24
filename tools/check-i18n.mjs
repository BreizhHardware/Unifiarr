// Fails on unknown keys or mismatched placeholders in translations.
// Missing keys are only reported: English is the fallback.
import { readdirSync, readFileSync } from 'node:fs';

const directory = 'apps/web/src/i18n';
const load = (file) => JSON.parse(readFileSync(`${directory}/${file}`, 'utf8'));
const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();

const source = load('en.json');
let errors = 0;
for (const file of readdirSync(directory).filter((f) => f.endsWith('.json') && f !== 'en.json')) {
  const translation = load(file);
  for (const [key, value] of Object.entries(translation)) {
    if (!(key in source)) {
      console.error(`✗ ${file}: unknown key "${key}"`);
      errors++;
    } else if (placeholders(value) !== placeholders(source[key])) {
      console.error(`✗ ${file}: placeholders differ for "${key}"`);
      errors++;
    }
  }
  const missing = Object.keys(source).filter((key) => !(key in translation));
  if (missing.length > 0) console.warn(`! ${file}: missing ${missing.join(', ')}`);
}
process.exit(errors > 0 ? 1 : 0);
