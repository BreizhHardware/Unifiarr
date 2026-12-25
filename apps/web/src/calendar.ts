import { translate, type TranslationKey } from './i18n';

export type View = 'agenda' | 'day' | 'week' | 'month' | 'forecast';

export interface Holder {
  instanceId: string;
  titleId: number;
  // The episode or the movie.
  id: number;
  hasFile: boolean;
  monitored: boolean;
}

export interface Entry {
  key: string;
  type: 'series' | 'movie';
  date: string;
  title: string;
  release: 'air' | 'cinema' | 'digital' | 'physical';
  seasonNumber: number;
  episodeNumber: number;
  episodeTitle?: string;
  holders: Holder[];
}

export const releases: Record<Entry['release'], TranslationKey> = {
  air: 'releaseAir',
  cinema: 'releaseCinema',
  digital: 'releaseDigital',
  physical: 'releasePhysical',
};

export const addDays = (day: Date, count: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate() + count);

const pad = (value: number) => String(value).padStart(2, '0');

export const dayKey = (day: Date) =>
  `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;

// An episode airs at an instant, shown in local time. A release is a day,
// which must not move with the time zone.
export const entryDay = (entry: Entry) =>
  entry.type === 'movie' ? entry.date.slice(0, 10) : dayKey(new Date(entry.date));

// Weeks start on Monday.
const monday = (day: Date) => addDays(day, -((day.getDay() + 6) % 7));

// The days a view shows around a date.
export function days(view: View, anchor: Date): Date[] {
  let first = anchor;
  let count = 1;
  if (view === 'week') [first, count] = [monday(anchor), 7];
  if (view === 'month') {
    [first, count] = [monday(new Date(anchor.getFullYear(), anchor.getMonth(), 1)), 42];
  }
  if (view === 'agenda') count = 30;
  if (view === 'forecast') [first, count] = [addDays(anchor, -1), 7];
  return Array.from({ length: count }, (_, index) => addDays(first, index));
}

// The date a step before or after, according to what the view covers.
export function move(view: View, anchor: Date, step: 1 | -1): Date {
  if (view === 'month') return new Date(anchor.getFullYear(), anchor.getMonth() + step, 1);
  return addDays(anchor, step * { day: 1, week: 7, agenda: 30, forecast: 7 }[view]);
}

export function state(entry: Entry, hasFile: boolean): string {
  if (hasFile) return translate('stateComplete');
  return translate(Date.parse(entry.date) <= Date.now() ? 'stateEpisodeMissing' : 'stateNotAired');
}
