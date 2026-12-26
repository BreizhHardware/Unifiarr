// The files an application can import, and what it needs to know about them.
import { translate, type TranslationKey } from './i18n';

export interface Named {
  id: number;
  name: string;
}

export interface Episode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title?: string;
}

export interface Owner {
  id: number;
  title: string;
  year?: number;
  seasons?: { seasonNumber: number }[];
}

export interface Candidate {
  id: number;
  path: string;
  relativePath?: string;
  folderName?: string;
  name?: string;
  size: number;
  series?: Owner;
  seasonNumber?: number;
  episodes?: Episode[];
  episodeFileId?: number;
  movie?: Owner;
  movieFileId?: number;
  releaseGroup?: string;
  quality?: { quality: Named; revision?: object };
  languages?: Named[];
  indexerFlags?: number;
  releaseType?: string;
  downloadId?: string;
  // Sonarr v5 adds a message to the reason.
  rejections?: { reason: string; message?: string }[];
}

export type ImportMode = 'move' | 'copy' | 'auto';

export const releaseTypes: Record<string, TranslationKey> = {
  unknown: 'releaseTypeUnknown',
  singleEpisode: 'releaseTypeSingle',
  multiEpisode: 'releaseTypeMulti',
  seasonPack: 'releaseTypeSeason',
};

export const fileName = (file: Candidate) => file.relativePath || file.path;

export function episodeNumbers(episodes: Episode[] = []): string {
  return episodes
    .map((episode) => `${episode.seasonNumber}x${String(episode.episodeNumber).padStart(2, '0')}`)
    .join(', ');
}

// What the applications require before importing, or nothing when all is known.
export function problem(files: Candidate[], series: boolean): string | undefined {
  const seen = new Set<number>();
  for (const file of files) {
    const missing = (key: TranslationKey) => translate(key, { name: fileName(file) });
    if (!(series ? file.series : file.movie)) return missing(series ? 'noSeries' : 'noMovie');
    if (series && file.seasonNumber === undefined) return missing('noSeason');
    if (series && !file.episodes?.length) return missing('noEpisode');
    if (!file.quality) return missing('noQuality');
    if (!file.languages?.length) return missing('noLanguage');
    for (const episode of file.episodes ?? []) {
      if (seen.has(episode.id)) return translate('duplicateEpisodes');
      seen.add(episode.id);
    }
  }
}

// Whether a file already in the library still belongs to the same episodes or movie.
function unmoved(file: Candidate, original: Candidate): boolean {
  const ids = (value: Candidate) =>
    [value.series?.id, value.movie?.id, ...(value.episodes ?? []).map((e) => e.id)].join();
  return ids(file) === ids(original);
}

// Splits the chosen files between those to import and those only to correct.
export function split(files: Candidate[], originals: Candidate[], series: boolean) {
  const imports: object[] = [];
  const changes: object[] = [];
  for (const file of files) {
    const fileId = series ? file.episodeFileId : file.movieFileId;
    const known = {
      quality: file.quality,
      languages: file.languages,
      releaseGroup: file.releaseGroup,
      indexerFlags: file.indexerFlags,
      ...(series && { releaseType: file.releaseType }),
    };
    const original = originals.find((other) => other.id === file.id)!;
    if (fileId && unmoved(file, original)) {
      changes.push({ id: fileId, ...known });
      continue;
    }
    imports.push({
      path: file.path,
      folderName: file.folderName,
      downloadId: file.downloadId,
      ...known,
      ...(series
        ? {
            seriesId: file.series!.id,
            episodeIds: file.episodes!.map((episode) => episode.id),
            episodeFileId: file.episodeFileId,
          }
        : { movieId: file.movie!.id, movieFileId: file.movieFileId }),
    });
  }
  return { imports, changes };
}

// Asks the application to look at a file again with what the user chose.
export function reprocessing(file: Candidate, series: boolean) {
  return {
    id: file.id,
    path: file.path,
    quality: file.quality,
    languages: file.languages ?? [],
    releaseGroup: file.releaseGroup,
    downloadId: file.downloadId,
    indexerFlags: file.indexerFlags ?? 0,
    ...(series
      ? {
          relativePath: file.relativePath,
          seriesId: file.series?.id,
          seasonNumber: file.seasonNumber,
          episodeIds: file.episodes?.map((episode) => episode.id),
          releaseType: file.releaseType,
        }
      : { movieId: file.movie?.id }),
  };
}
