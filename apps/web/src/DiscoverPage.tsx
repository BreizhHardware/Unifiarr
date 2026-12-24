// What Radarr suggests: recommendations, trending, popular and list movies.
import { useState, type FormEvent } from 'react';

import { command, useActions } from './actions';
import { AddOptions, newTitle, type Lookup } from './AddOptions';
import styles from './AddPage.module.css';
import { request } from './api';
import forms from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { PageContent } from './PageContent';
import type { RootFolder } from './RootFoldersPage';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const pageSize = 30;

interface Suggestion extends Lookup {
  tmdbId: number;
  overview?: string;
  remotePoster?: string;
  isExisting: boolean;
  isExcluded: boolean;
  isRecommendation: boolean;
  isTrending: boolean;
  isPopular: boolean;
  lists?: number[];
}

const sources: [string, TranslationKey, (movie: Suggestion) => boolean][] = [
  ['all', 'all', () => true],
  ['recommendation', 'sourceRecommendation', (movie) => movie.isRecommendation],
  ['trending', 'sourceTrending', (movie) => movie.isTrending],
  ['popular', 'sourcePopular', (movie) => movie.isPopular],
  ['list', 'sourceList', (movie) => !!movie.lists?.length],
];

function Suggestions({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const { data, failed, reload } = useApi<Suggestion[]>(
    `${base}/importlist/movie?includeRecommendations=true&includeTrending=true&includePopular=true`,
  );
  const folders = useApi<RootFolder[]>(`${base}/rootfolder`);
  const [source, setSource] = useState('all');
  const [excluded, setExcluded] = useState(false);
  const [shown, setShown] = useState(pageSize);
  const [selected, setSelected] = useState<number[]>([]);
  const { run, message } = useActions();

  const matches = sources.find(([value]) => value === source)![2];
  const listed = (data ?? []).filter(
    (movie) => !movie.isExisting && (excluded || !movie.isExcluded) && matches(movie),
  );
  const chosen = listed.filter((movie) => selected.includes(movie.tmdbId));
  const done = async () => {
    setSelected([]);
    await reload();
  };

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (chosen.length === 0) return;
    void run(async () => {
      await request(
        `${base}/importlist/movie`,
        chosen.map((movie) => ({
          ...newTitle(movie, form, false, form.has('search'), instance),
          rootFolderPath: form.get('folder') as string,
        })),
      );
      await done();
    });
  }
  function exclude() {
    if (chosen.length === 0) return;
    if (!window.confirm(translate('confirmExclude', { count: String(chosen.length) }))) return;
    void run(async () => {
      await request(
        `${base}/exclusions/bulk`,
        chosen.map((movie) => ({
          tmdbId: movie.tmdbId,
          movieTitle: movie.title,
          movieYear: movie.year,
        })),
      );
      await done();
    });
  }

  return (
    <>
      <div className={forms.actions}>
        <label>
          {translate('source')}
          <select value={source} onChange={(event) => setSource(event.target.value)}>
            {sources.map(([value, label]) => (
              <option key={value} value={value}>
                {translate(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={excluded}
            onChange={(event) => setExcluded(event.target.checked)}
          />
          {translate('showExcluded')}
        </label>
        <button type="button" onClick={() => void run(() => command(base, 'ImportListSync'))}>
          {translate('refreshLists')}
        </button>
      </div>
      <form className={forms.actions} onSubmit={add}>
        <AddOptions base={base} series={false} />
        <label>
          {translate('rootFolder')}
          <select name="folder" required>
            {folders.data?.map((folder) => (
              <option key={folder.id} value={folder.path}>
                {folder.path}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" name="search" />
          {translate('searchOnAdd')}
        </label>
        <button type="submit">{translate('addSelected', { count: String(chosen.length) })}</button>
        <button type="button" onClick={exclude}>
          {translate('excludeSelected')}
        </button>
      </form>
      {message}
      {(failed || folders.failed) && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && listed.length === 0 && <p>{translate('noResult')}</p>}
      <ul className={styles.results}>
        {listed.slice(0, shown).map((movie) => (
          <li key={movie.tmdbId} className={styles.result} aria-label={movie.title}>
            {movie.remotePoster && (
              <img src={movie.remotePoster.replace('/original/', '/w185/')} alt="" loading="lazy" />
            )}
            <div>
              <h2>
                <label className={styles.instances}>
                  <input
                    type="checkbox"
                    checked={selected.includes(movie.tmdbId)}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? [...selected, movie.tmdbId]
                          : selected.filter((id) => id !== movie.tmdbId),
                      )
                    }
                  />
                  {movie.title} ({movie.year})
                </label>
              </h2>
              {movie.isExcluded && <p>✗ {translate('excluded')}</p>}
              <p className={styles.overview}>{movie.overview}</p>
            </div>
          </li>
        ))}
      </ul>
      {listed.length > shown && (
        <button type="button" onClick={() => setShown(shown + pageSize)}>
          {translate('showMore')}
        </button>
      )}
    </>
  );
}

export function DiscoverPage({ instances }: { instances: Health[] | undefined }) {
  const movies = instances?.filter((instance) => instance.type === 'radarr') ?? [];
  const [chosen, setChosen] = useState<string>();
  const instance = movies.find((candidate) => candidate.id === chosen) ?? movies[0];
  return (
    <PageContent title={translate('navDiscover')}>
      {!instances && <p>{translate('loading')}</p>}
      {instances && !instance && <p>{translate('noInstance')}</p>}
      {movies.length > 1 && (
        <label>
          {translate('filterInstance')}{' '}
          <select value={instance!.id} onChange={(event) => setChosen(event.target.value)}>
            {movies.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {instance && <Suggestions key={instance.id} instance={instance} />}
    </PageContent>
  );
}
