// Subtitles of movies and episodes, which Bazarr handles.
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Language {
  name: string;
  code2: string;
  forced: boolean;
  hi: boolean;
  // Subtitles inside the video file have no path.
  path?: string | null;
}

interface Subtitled {
  title: string;
  subtitles: Language[];
  missing_subtitles: Language[];
}

interface Movie extends Subtitled {
  radarrId: number;
}

interface Episode extends Subtitled {
  sonarrEpisodeId: number;
  season: number;
  episode: number;
}

interface Found {
  provider: string;
  subtitle: string;
  language: string;
  score: number;
  release_info: string[];
  // "True" or "False".
  forced: string;
  hearing_impaired: string;
  original_format: string;
}

// What a subtitle request is about.
interface Target {
  kind: 'movies' | 'episodes';
  ids: Record<string, string>;
}

const base = (bazarr: string) => `instances/${bazarr}/api`;

const named = ({ name, forced, hi }: Language) =>
  [name, forced && translate('forced'), hi && translate('hearingImpaired')]
    .filter(Boolean)
    .join(' · ');

const wording = (value: boolean) => (value ? 'True' : 'False');

const query = (values: Record<string, string>) => new URLSearchParams(values).toString();

// The subtitles the providers offer, to pick one by hand.
function Providers({ bazarr, target }: { bazarr: string; target: Target }) {
  // Asked by the identifier of the video alone.
  const video = target.kind === 'movies' ? 'radarrid' : 'episodeid';
  const found = useApi<{ data: Found[] }>(
    `${base(bazarr)}/providers/${target.kind}?${video}=${target.ids[video]}`,
  );
  const { run, message } = useActions();
  return (
    <>
      {message}
      {/* Bazarr answers an error when it has no provider to ask. */}
      {found.failed && <p role="alert">✗ {translate('providersFailed')}</p>}
      {!found.data && !found.failed && <p>{translate('searchingProviders')}</p>}
      {found.data?.data.length === 0 && <p>{translate('noResult')}</p>}
      <ul className={styles.list}>
        {found.data?.data.map((entry) => (
          <li key={entry.provider + entry.subtitle}>
            <strong>{entry.language}</strong> · {entry.provider} · {entry.score} ·{' '}
            {entry.release_info.join(', ')}{' '}
            <button
              type="button"
              aria-label={translate('downloadName', {
                name: `${entry.language} ${entry.provider}`,
              })}
              onClick={() => {
                const chosen = {
                  ...target.ids,
                  hi: entry.hearing_impaired,
                  forced: entry.forced,
                  original_format: entry.original_format,
                  provider: entry.provider,
                  subtitle: entry.subtitle,
                };
                const url = `${base(bazarr)}/providers/${target.kind}?${query(chosen)}`;
                void run(() => request(url, undefined, 'POST'));
              }}
            >
              {translate('download')}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

// The subtitles of one video: those there, those missing.
function Video(props: {
  bazarr: string;
  target: Target;
  video: Subtitled;
  label: string;
  onChanged: () => Promise<void>;
}) {
  const { bazarr, target, video, label } = props;
  const { run, message } = useActions();
  const [manual, setManual] = useState(false);

  const act = (method: string, language: Language, extra: Record<string, string>) =>
    void run(async () => {
      const values = {
        ...target.ids,
        language: language.code2,
        forced: wording(language.forced),
        hi: wording(language.hi),
        ...extra,
      };
      await request(`${base(bazarr)}/${target.kind}/subtitles?${query(values)}`, undefined, method);
      await props.onChanged();
    });

  return (
    <li className={styles.subtitled}>
      <strong>{label}</strong>
      {video.subtitles.map((language) => (
        <span key={`${named(language)} ${language.path ?? ''}`} className={styles.language}>
          ✓ {named(language)}
          {language.path && (
            <button
              type="button"
              aria-label={translate('deleteName', { name: `${label} ${named(language)}` })}
              onClick={() => {
                const name = `${label} · ${named(language)}`;
                if (!window.confirm(translate('confirmDeleteNamed', { name }))) return;
                act('DELETE', language, { path: language.path! });
              }}
            >
              {translate('delete')}
            </button>
          )}
        </span>
      ))}
      {video.missing_subtitles.map((language) => (
        <span key={named(language)} className={styles.language}>
          ✗ {translate('missingName', { name: named(language) })}
          <button
            type="button"
            aria-label={translate('searchName', { name: `${label} ${named(language)}` })}
            onClick={() => act('PATCH', language, {})}
          >
            {translate('search')}
          </button>
        </span>
      ))}
      <button
        type="button"
        aria-label={translate('manualSearchName', { name: label })}
        onClick={() => setManual(true)}
      >
        {translate('interactiveSearch')}
      </button>
      {message}
      {manual && (
        <Modal
          wide
          title={label}
          onClose={() => {
            setManual(false);
            void props.onChanged();
          }}
        >
          <Providers bazarr={bazarr} target={target} />
        </Modal>
      )}
    </li>
  );
}

function Section(props: {
  failed: boolean;
  loaded: boolean;
  empty?: boolean;
  onSearchAll?: () => Promise<unknown>;
  children: ReactNode;
}) {
  const { run, message } = useActions();
  return (
    <section className={styles.section} aria-label={translate('subtitles')}>
      <h2>{translate('subtitles')}</h2>
      {props.onSearchAll && (
        <button type="button" onClick={() => void run(props.onSearchAll!)}>
          {translate('searchMissingSubtitles')}
        </button>
      )}
      {message}
      {props.failed && <p role="alert">✗ {translate('subtitlesUnavailable')}</p>}
      {!props.loaded && !props.failed && <p>{translate('loading')}</p>}
      {props.empty && <p>{translate('noResult')}</p>}
      <ul className={styles.list}>{props.children}</ul>
    </section>
  );
}

export function MovieSubtitles({ bazarr, id }: { bazarr: string; id: string }) {
  const movies = useApi<{ data: Movie[] }>(`${base(bazarr)}/movies?radarrid%5B%5D=${id}`);
  return (
    <Section failed={movies.failed} loaded={!!movies.data}>
      {movies.data?.data.map((movie) => (
        <Video
          key={movie.radarrId}
          bazarr={bazarr}
          target={{ kind: 'movies', ids: { radarrid: id } }}
          video={movie}
          label={movie.title}
          onChanged={movies.reload}
        />
      ))}
    </Section>
  );
}

export function SeriesSubtitles({ bazarr, id }: { bazarr: string; id: string }) {
  const episodes = useApi<{ data: Episode[] }>(`${base(bazarr)}/episodes?seriesid%5B%5D=${id}`);
  // Episodes without a file have no subtitle to talk about.
  const shown = episodes.data?.data
    .filter((episode) => episode.subtitles.length + episode.missing_subtitles.length > 0)
    .toSorted((a, b) => b.season - a.season || b.episode - a.episode);
  return (
    <Section
      failed={episodes.failed}
      loaded={!!shown}
      empty={shown?.length === 0}
      onSearchAll={() =>
        request(`${base(bazarr)}/series?seriesid=${id}&action=search-missing`, undefined, 'PATCH')
      }
    >
      {shown?.map((episode) => (
        <Video
          key={episode.sonarrEpisodeId}
          bazarr={bazarr}
          target={{
            kind: 'episodes',
            ids: { seriesid: id, episodeid: String(episode.sonarrEpisodeId) },
          }}
          video={episode}
          label={`${episode.season}x${String(episode.episode).padStart(2, '0')} ${episode.title}`}
          onChanged={episodes.reload}
        />
      ))}
    </Section>
  );
}

interface Wanted {
  title?: string;
  seriesTitle?: string;
  episode_number?: string;
  episodeTitle?: string;
  radarrId?: number;
  sonarrSeriesId?: number;
  missing_subtitles: Language[];
}

function WantedList({ bazarr, kind }: { bazarr: Health; kind: Target['kind'] }) {
  const wanted = useApi<{ data: Wanted[]; total: number }>(
    `${base(bazarr.id)}/${kind}/wanted?start=0&length=100`,
  );
  const instance = kind === 'movies' ? bazarr.radarr : bazarr.sonarr;
  return (
    <>
      {wanted.failed && <p role="alert">✗ {translate('subtitlesUnavailable')}</p>}
      <ul className={styles.list}>
        {wanted.data?.data.map((item, index) => {
          const id = item.radarrId ?? item.sonarrSeriesId;
          const name = item.title ?? `${item.seriesTitle} ${item.episode_number}`;
          return (
            <li key={index}>
              <Link to={`/${kind === 'movies' ? 'movie' : 'series'}/${instance}/${id}`}>
                {name}
              </Link>{' '}
              {item.episodeTitle} ✗ {item.missing_subtitles.map(named).join(', ')}
            </li>
          );
        })}
      </ul>
      {wanted.data && wanted.data.total > wanted.data.data.length && (
        <p>
          {translate('andMore', { count: String(wanted.data.total - wanted.data.data.length) })}
        </p>
      )}
    </>
  );
}

// What Bazarr still looks for.
export function WantedSubtitles({ instances }: { instances: Health[] }) {
  return instances
    .filter((instance) => instance.type === 'bazarr')
    .map((bazarr) => (
      <section key={bazarr.id} className={styles.section} aria-label={bazarr.name}>
        <h2>
          {translate('missingSubtitles')} · {bazarr.name}
        </h2>
        {bazarr.radarr && <WantedList bazarr={bazarr} kind="movies" />}
        {bazarr.sonarr && <WantedList bazarr={bazarr} kind="episodes" />}
      </section>
    ));
}
