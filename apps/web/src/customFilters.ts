// Saved filters of the library. The operators are those of the filter builder of
// Sonarr and Radarr (frontend/src/Utilities/Filter, Copyright (C) their
// contributors, GPL-3.0), applied to what the unified library holds.
import type { TranslationKey } from './i18n';
import type { Copy, Title } from './library';

export type Operator =
  | 'equal'
  | 'notEqual'
  | 'contains'
  | 'notContains'
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'inLast'
  | 'notInLast';

export interface Condition {
  field: Field;
  operator: Operator;
  value: string;
}

export interface SavedFilter {
  id: number;
  label: string;
  conditions: Condition[];
}

type Value = string | number | string[];
type Kind = 'text' | 'number' | 'date' | 'choice' | 'flag';

const numbers: Operator[] = [
  'equal',
  'notEqual',
  'greaterThan',
  'greaterThanOrEqual',
  'lessThan',
  'lessThanOrEqual',
];

export const operators: Record<Kind, Operator[]> = {
  text: ['contains', 'notContains', 'equal', 'notEqual'],
  number: numbers,
  date: ['inLast', 'notInLast'],
  choice: ['equal', 'notEqual'],
  flag: ['equal'],
};

interface Definition {
  label: TranslationKey;
  kind: Kind;
  value: (title: Title, copy: Copy) => Value;
}

const gibibyte = 1024 ** 3;

export const fields = {
  title: { label: 'columnTitle', kind: 'text', value: (title) => title.title },
  year: { label: 'sortYear', kind: 'number', value: (title) => title.year },
  status: { label: 'columnStatus', kind: 'choice', value: (title) => title.status },
  genre: { label: 'filterGenre', kind: 'choice', value: (title) => title.genres },
  tag: { label: 'filterTag', kind: 'choice', value: (_, copy) => copy.tagNames },
  profile: { label: 'filterProfile', kind: 'choice', value: (_, copy) => copy.profile ?? '' },
  monitored: { label: 'stateMonitored', kind: 'flag', value: (_, copy) => String(copy.monitored) },
  missing: {
    label: 'stateMissing',
    kind: 'flag',
    value: (_, copy) => String(copy.fileCount < copy.expectedCount),
  },
  size: {
    label: 'filterSize',
    kind: 'number',
    value: (_, copy) => copy.sizeOnDisk / gibibyte,
  },
  added: { label: 'sortAdded', kind: 'date', value: (_, copy) => copy.added },
} satisfies Record<string, Definition>;

export type Field = keyof typeof fields;

const lower = (value: Value) =>
  (Array.isArray(value) ? value : [String(value)]).map((item) => item.toLowerCase());

function holds(found: Value, { field, operator, value }: Condition, now: number): boolean {
  const { kind } = fields[field];
  const wanted = value.trim().toLowerCase();
  if (operator === 'contains') return lower(found)[0]!.includes(wanted);
  if (operator === 'notContains') return !lower(found)[0]!.includes(wanted);
  if (operator === 'inLast' || operator === 'notInLast') {
    const recent = now - Date.parse(String(found)) <= Number(value) * 86_400_000;
    return recent === (operator === 'inLast');
  }
  if (kind === 'number') {
    const [a, b] = [Number(found), Number(value)];
    if (operator === 'greaterThan') return a > b;
    if (operator === 'greaterThanOrEqual') return a >= b;
    if (operator === 'lessThan') return a < b;
    if (operator === 'lessThanOrEqual') return a <= b;
    return (a === b) === (operator === 'equal');
  }
  return lower(found).includes(wanted) === (operator === 'equal');
}

// Every condition holds, as in Sonarr and Radarr.
export const passes = (
  title: Title,
  copy: Copy,
  conditions: Condition[],
  now = Date.now(),
): boolean =>
  conditions.every((condition) =>
    holds(fields[condition.field].value(title, copy), condition, now),
  );

// The values the library has for a choice, to pick from.
export function choices(titles: Title[], field: Field): string[] {
  const found = titles.flatMap((title) =>
    title.copies.flatMap((copy) => fields[field].value(title, copy)),
  );
  return [...new Set(found.map(String).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}
