import { passes, type Condition } from './customFilters';
import { translate } from './i18n';

export interface Copy {
  instanceId: string;
  id: number;
  apiVersion: string;
  monitored: boolean;
  added: string;
  sizeOnDisk: number;
  fileCount: number;
  expectedCount: number;
  tagNames: string[];
  profile?: string;
}

export interface Title {
  key: string;
  type: 'series' | 'movie';
  title: string;
  sortTitle: string;
  year: number;
  overview: string;
  status: string;
  genres: string[];
  poster?: string;
  copies: Copy[];
}

export interface Library {
  titles: Title[];
  unavailable: { instanceId: string; error: string }[];
}

export function formatSize(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  const unit = Math.min(Math.floor(Math.log2(Math.max(bytes, 1)) / 10), units.length - 1);
  return `${(bytes / 1024 ** unit).toFixed(unit && 1)} ${units[unit]}`;
}

export const monitoring = (monitored: boolean) =>
  translate(monitored ? 'stateMonitored' : 'stateUnmonitored');

// A symbol and words: the state never relies on colour.
export function files(type: Title['type'], copy: Copy): string {
  if (type === 'series') {
    return translate('episodeCount', {
      count: String(copy.fileCount),
      total: String(copy.expectedCount),
    });
  }
  return translate(copy.fileCount > 0 ? 'stateComplete' : 'stateMissing');
}

export type Sort = 'title' | 'year' | 'added' | 'size';
export type State = 'all' | 'monitored' | 'unmonitored' | 'missing';

export interface Filters {
  search: string;
  type: 'all' | Title['type'];
  instance: string;
  state: State;
  sort: Sort;
  // The conditions of the saved filter in use.
  conditions?: Condition[];
}

const matches: Record<State, (copy: Copy) => boolean> = {
  all: () => true,
  monitored: (copy) => copy.monitored,
  unmonitored: (copy) => !copy.monitored,
  missing: (copy) => copy.fileCount < copy.expectedCount,
};

const size = (title: Title) => title.copies.reduce((total, copy) => total + copy.sizeOnDisk, 0);
const added = (title: Title) =>
  title.copies.reduce((latest, copy) => (copy.added > latest ? copy.added : latest), '');

// The server sorts by title, which the other orders keep for equal values.
const orders: Record<Sort, (a: Title, b: Title) => number> = {
  title: () => 0,
  year: (a, b) => b.year - a.year,
  added: (a, b) => added(b).localeCompare(added(a)),
  size: (a, b) => size(b) - size(a),
};

// The titles to show, each with only the copies that match.
export function filter(titles: Title[], filters: Filters): Title[] {
  const search = filters.search.trim().toLowerCase();
  return titles
    .filter((title) => filters.type === 'all' || title.type === filters.type)
    .filter((title) => title.title.toLowerCase().includes(search))
    .map((title) => ({
      ...title,
      copies: title.copies.filter(
        (copy) =>
          (filters.instance === 'all' || copy.instanceId === filters.instance) &&
          matches[filters.state](copy) &&
          passes(title, copy, filters.conditions ?? []),
      ),
    }))
    .filter((title) => title.copies.length > 0)
    .sort(orders[filters.sort]);
}

export function letter(title: Title): string {
  const first = title.sortTitle.charAt(0).toUpperCase();
  return first >= 'A' && first <= 'Z' ? first : '#';
}
