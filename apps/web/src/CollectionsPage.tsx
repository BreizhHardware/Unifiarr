import { Link } from 'react-router';

import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { monitoring } from './library';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Collection {
  id: number;
  title: string;
  monitored: boolean;
  overview?: string;
  movies: { tmdbId: number; title: string; year: number; isExisting: boolean }[];
}

// The collections of one Radarr, each opening on its movies.
function Collections({ instance }: { instance: Health }) {
  const { data, failed } = useApi<Collection[]>(`instances/${instance.id}/api/v3/collection`, [
    'collection',
    'movie',
  ]);

  return (
    <section aria-label={instance.name}>
      <h2>{instance.name}</h2>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data?.length === 0 && <p>{translate('noCollection')}</p>}
      {data
        ?.toSorted((a, b) => a.title.localeCompare(b.title))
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
            <p>{collection.overview}</p>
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
