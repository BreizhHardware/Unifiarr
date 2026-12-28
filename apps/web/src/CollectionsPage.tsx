import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import { availability, options, type Named } from './AddOptions';
import { request } from './api';

import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { monitoring } from './library';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Collection {
  id: number;
  title: string;
  monitored: boolean;
  overview?: string;
  qualityProfileId?: number;
  rootFolderPath?: string;
  minimumAvailability?: string;
  searchOnAdd?: boolean;
  movies: { tmdbId: number; title: string; year: number; isExisting: boolean }[];
}

// Changes the chosen collections at once; what is left unset keeps its value.
function BulkEdit({
  base,
  ids,
  onSaved,
}: {
  base: string;
  ids: number[];
  onSaved: () => Promise<void>;
}) {
  const profiles = useApi<Named[]>(`${base}/qualityprofile`);
  const folders = useApi<{ id: number; path: string }[]>(`${base}/rootfolder`);
  const { run, message } = useActions();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const value = (name: string) => (form.get(name) as string) || undefined;
    const flag = (name: string) => value(name) && value(name) === 'yes';
    void run(async () => {
      await request(
        `${base}/collection`,
        {
          collectionIds: ids,
          monitored: flag('monitored'),
          monitorMovies: flag('monitorMovies'),
          searchOnAdd: flag('searchOnAdd'),
          qualityProfileId: value('profile') && Number(value('profile')),
          rootFolderPath: value('rootFolder'),
          minimumAvailability: value('availability'),
        },
        'PUT',
      );
      await onSaved();
    });
  }
  const unchanged = <option value="">{translate('noChange')}</option>;
  const yesNo = (name: string, label: TranslationKey) => (
    <label>
      {translate(label)}
      <select name={name}>
        {unchanged}
        <option value="yes">{translate('yes')}</option>
        <option value="no">{translate('no')}</option>
      </select>
    </label>
  );

  return (
    <form className={styles.actions} aria-label={translate('editSelected')} onSubmit={save}>
      {yesNo('monitored', 'monitorCollection')}
      {yesNo('monitorMovies', 'monitorCollectionMovies')}
      {yesNo('searchOnAdd', 'searchOnAdd')}
      <label>
        {translate('qualityProfile')}
        <select name="profile">
          {unchanged}
          {profiles.data?.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {translate('rootFolder')}
        <select name="rootFolder">
          {unchanged}
          {folders.data?.map((folder) => (
            <option key={folder.id} value={folder.path}>
              {folder.path}
            </option>
          ))}
        </select>
      </label>
      <label>
        {translate('minimumAvailability')}
        <select name="availability">
          {unchanged}
          {options(availability)}
        </select>
      </label>
      <button type="submit" disabled={ids.length === 0}>
        {translate('editSelected')} ({ids.length})
      </button>
      {message}
    </form>
  );
}

const missing = (collection: Collection) =>
  collection.movies.filter((movie) => !movie.isExisting).length;

const filters = {
  all: () => true,
  monitored: (collection: Collection) => collection.monitored,
  unmonitored: (collection: Collection) => !collection.monitored,
  missing: (collection: Collection) => missing(collection) > 0,
};

const orders = {
  title: (a: Collection, b: Collection) => a.title.localeCompare(b.title),
  missing: (a: Collection, b: Collection) =>
    missing(b) - missing(a) || a.title.localeCompare(b.title),
};

// The collections of one Radarr, each opening on its movies.
function Collections({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/v3`;
  const { data, failed, reload } = useApi<Collection[]>(`${base}/collection`, [
    'collection',
    'movie',
  ]);
  const [selected, setSelected] = useState<number[]>([]);
  const { run, message } = useActions();
  const [order, setOrder] = useState<keyof typeof orders>('title');
  const [kept, setKept] = useState<keyof typeof filters>('all');
  const [overview, setOverview] = useState(true);

  return (
    <section aria-label={instance.name}>
      <h2>{instance.name}</h2>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data?.length === 0 && <p>{translate('noCollection')}</p>}
      {!!data?.length && (
        <>
          <button type="button" onClick={() => void run(() => command(base, 'RefreshCollections'))}>
            {translate('refreshCollections')}
          </button>
          {message}
          <div className={styles.actions}>
            <label>
              {translate('sortBy')}{' '}
              <select
                value={order}
                onChange={(event) => setOrder(event.target.value as keyof typeof orders)}
              >
                <option value="title">{translate('sortTitle')}</option>
                <option value="missing">{translate('stateMissing')}</option>
              </select>
            </label>
            <label>
              {translate('filterState')}{' '}
              <select
                value={kept}
                onChange={(event) => setKept(event.target.value as keyof typeof filters)}
              >
                <option value="all">{translate('filterAll')}</option>
                <option value="monitored">{translate('stateMonitored')}</option>
                <option value="unmonitored">{translate('stateUnmonitored')}</option>
                <option value="missing">{translate('stateMissing')}</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={overview}
                onChange={(event) => setOverview(event.target.checked)}
              />{' '}
              {translate('showOverview')}
            </label>
          </div>
          <BulkEdit base={base} ids={selected} onSaved={reload} />
        </>
      )}
      {data
        ?.filter(filters[kept])
        .toSorted(orders[order])
        .map((collection) => (
          <details key={collection.id} className={styles.section}>
            <summary>
              {[
                collection.title,
                translate('collectionCount', {
                  count: String(collection.movies.filter((movie) => movie.isExisting).length),
                  total: String(collection.movies.length),
                }),
                monitoring(collection.monitored),
              ].join(' · ')}
            </summary>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(collection.id)}
                onChange={(event) =>
                  setSelected(
                    event.target.checked
                      ? [...selected, collection.id]
                      : selected.filter((id) => id !== collection.id),
                  )
                }
              />
              {translate('select', { name: collection.title })}
            </label>
            {overview && <p>{collection.overview}</p>}
            <ul>
              {collection.movies
                .toSorted((a, b) => a.year - b.year)
                .map((movie) => (
                  <li key={movie.tmdbId}>
                    {movie.title} ({movie.year}) ·{' '}
                    {translate(movie.isExisting ? 'inLibrary' : 'notInLibrary')}
                    {!movie.isExisting && (
                      <>
                        {' · '}
                        <Link
                          to={`/add?term=tmdb%3A${movie.tmdbId}`}
                          aria-label={translate('addMovie', { title: movie.title })}
                        >
                          {translate('navAdd')}
                        </Link>
                      </>
                    )}
                  </li>
                ))}
            </ul>
          </details>
        ))}
    </section>
  );
}

export function CollectionsPage({ instances }: { instances: Health[] | undefined }) {
  const movies = instances?.filter((instance) => instance.type === 'radarr');
  return (
    <PageContent title={translate('navCollections')}>
      {!movies && <p>{translate('loading')}</p>}
      {movies?.length === 0 && <p>{translate('noInstance')}</p>}
      {movies?.map((instance) => (
        <Collections key={instance.id} instance={instance} />
      ))}
    </PageContent>
  );
}
