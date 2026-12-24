import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';

import { AddForm, type Found } from './AddForm';
import styles from './AddPage.module.css';
import { translate } from './i18n';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Answer {
  results: Found[];
  unavailable: { instanceId: string }[];
}

function Result({ found, instances }: { found: Found; instances: Health[] }) {
  const [chosen, setChosen] = useState<string>();
  const type = found.type === 'series' ? 'sonarr' : 'radarr';
  const holders = instances.filter((instance) => instance.type === type);

  return (
    <li className={styles.result} aria-label={found.title}>
      {found.poster && <img src={found.poster} alt="" loading="lazy" />}
      <div>
        <h2>
          {found.title} {found.year > 0 && `(${found.year})`}
        </h2>
        <p>{translate(found.type === 'series' ? 'typeSeries' : 'typeMovie')}</p>
        <p className={styles.overview}>{found.overview}</p>
        <p className={styles.instances}>
          {holders.map((instance) => {
            const copy = found.copies.find((held) => held.instanceId === instance.id);
            return copy ? (
              <Link key={instance.id} to={`/${found.type}/${instance.id}/${copy.id}`}>
                ✓ {translate('alreadyIn', { name: instance.name })}
              </Link>
            ) : (
              <button
                key={instance.id}
                type="button"
                aria-expanded={chosen === instance.id}
                onClick={() => setChosen(chosen === instance.id ? undefined : instance.id)}
              >
                + {instance.name}
              </button>
            );
          })}
        </p>
        {holders.map(
          (instance) =>
            chosen === instance.id && (
              <AddForm key={instance.id} found={found} instance={instance} />
            ),
        )}
      </div>
    </li>
  );
}

function Results({ term, instances }: { term: string; instances: Health[] }) {
  const { data, failed } = useApi<Answer>(`unified/search?term=${encodeURIComponent(term)}`);
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const missing = instances.filter((instance) =>
    data.unavailable.some((entry) => entry.instanceId === instance.id),
  );
  return (
    <>
      {missing.length > 0 && (
        <p role="alert">
          {translate('unreachableBanner', {
            names: missing.map((instance) => instance.name).join(', '),
          })}
        </p>
      )}
      {data.results.length === 0 && <p>{translate('noResult')}</p>}
      <ul className={styles.results}>
        {data.results.map((found) => (
          <Result key={found.key} found={found} instances={instances} />
        ))}
      </ul>
    </>
  );
}

// One search for series and movies; the instance is chosen on the result.
export function AddPage({ instances }: { instances: Health[] }) {
  const [parameters, setParameters] = useSearchParams();
  const term = parameters.get('term') ?? '';

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = (new FormData(event.currentTarget).get('term') as string).trim();
    setParameters(value ? { term: value } : {});
  }

  return (
    <PageContent title={translate('navAdd')}>
      <form role="search" className={styles.instances} onSubmit={search}>
        <input
          type="search"
          name="term"
          aria-label={translate('searchTitle')}
          placeholder={translate('searchTitle')}
          defaultValue={term}
          key={term}
        />
        <button type="submit">{translate('search')}</button>
      </form>
      {term && <Results key={term} term={term} instances={instances} />}
    </PageContent>
  );
}
