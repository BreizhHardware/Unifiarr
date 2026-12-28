// What the download queue of Sonarr and Radarr holds, whatever the API version.
import type { TranslationKey } from './i18n';

export interface QueueItem {
  id: number;
  title: string;
  status: string;
  trackedDownloadStatus?: string;
  trackedDownloadState?: string;
  statusMessages?: { title: string; messages: string[] }[];
  errorMessage?: string;
  protocol: string;
  downloadId?: string;
  downloadClient?: string;
  downloadClientHasPostImportCategory?: boolean;
  indexer?: string;
  quality?: { quality?: { name: string } };
  size: number;
  // Named in lower case by the v3 APIs.
  sizeleft?: number;
  sizeLeft?: number;
  timeleft?: string;
  timeLeft?: string;
  seriesId?: number;
  series?: { title: string };
  // One episode in v3, several in v5.
  episode?: Episode;
  episodes?: Episode[];
  movieId?: number;
  movie?: { title: string; year: number };
}

interface Episode {
  seasonNumber: number;
  episodeNumber: number;
}

export const statuses: Record<string, TranslationKey> = {
  queued: 'queueQueued',
  paused: 'queuePaused',
  downloading: 'queueDownloading',
  completed: 'queueCompleted',
  delay: 'queueDelay',
  downloadClientUnavailable: 'queueClientUnavailable',
  warning: 'queueWarning',
  failed: 'queueFailed',
  fallback: 'queueFallback',
};

const states: Record<string, TranslationKey> = {
  importPending: 'queueImportPending',
  importBlocked: 'queueImportBlocked',
  importing: 'queueImporting',
  failedPending: 'queueFailedPending',
};

// The symbol and the words of a status: it never relies on colour.
export function status(item: QueueItem): { symbol: string; label: TranslationKey } {
  const label =
    states[item.trackedDownloadState ?? ''] ?? statuses[item.status] ?? 'queueUnknownStatus';
  if (item.status === 'failed' || item.trackedDownloadStatus === 'error') {
    return { symbol: '✗', label };
  }
  if (item.status === 'warning' || item.trackedDownloadStatus === 'warning') {
    return { symbol: '⚠', label };
  }
  return { symbol: item.status === 'completed' ? '✓' : '●', label };
}

// A release the application holds back before handing it to the download client.
export const isPending = (item: QueueItem) =>
  item.status === 'delay' || item.status === 'downloadClientUnavailable';

type Named = Pick<QueueItem, 'title' | 'movie' | 'series' | 'episode' | 'episodes'>;

export function name(item: Named): string {
  if (item.movie) return `${item.movie.title} (${item.movie.year})`;
  if (!item.series) return item.title;
  const episodes = item.episodes ?? (item.episode ? [item.episode] : []);
  const numbers = episodes.map(
    (episode) => `${episode.seasonNumber}x${String(episode.episodeNumber).padStart(2, '0')}`,
  );
  return [item.series.title, numbers.join(', ')].filter(Boolean).join(' · ');
}

export function progress(item: QueueItem): number {
  const left = item.sizeLeft ?? item.sizeleft ?? 0;
  return item.size > 0 ? Math.round((100 * (item.size - left)) / item.size) : 0;
}

export type RemovalMethod = 'removeFromClient' | 'changeCategory' | 'ignore';
export type BlocklistMethod = 'doNotBlocklist' | 'blocklistAndSearch' | 'blocklistOnly';

// Sonarr v5 takes the two choices as they are, the v3 APIs as four flags.
export function removalQuery(
  apiVersion: string,
  removal: RemovalMethod,
  blocklist: BlocklistMethod,
): string {
  const values: Record<string, string> =
    apiVersion === 'v5'
      ? { removalMethod: removal, blocklistMethod: blocklist }
      : {
          removeFromClient: String(removal === 'removeFromClient'),
          changeCategory: String(removal === 'changeCategory'),
          blocklist: String(blocklist !== 'doNotBlocklist'),
          skipRedownload: String(blocklist === 'blocklistOnly'),
        };
  return new URLSearchParams(values).toString();
}
