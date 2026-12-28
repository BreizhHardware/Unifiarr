// What Prowlarr asked its indexers, and what came of it.
import { useState } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { HistoryEntry, Indexer } from './indexers';
import { Pager } from './Pager';
import { eventName, prowlarrEvents } from './prowlarrEvents';
import { useApi } from './useApi';

const pageSize = 20;

interface Filters {
  eventType: string;
  successful: string;
  indexerIds: string;
}

const searchTypes = ['search', 'tvsearch', 'movie', 'music', 'book'];

function Entries({ base, filters }: { base: string; filters: Filters }) {
  const [page, setPage] = useState(1);
  const parameters = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortKey: 'date',
    sortDirection: 'descending',
  });
  for (const [name, value] of Object.entries(filters)) {
    if (value) parameters.set(name, value as string);
  }
  const { data, failed, reload } = useApi<{ totalRecords: number; records: HistoryEntry[] }>(
    `${base}/history?${parameters}`,
    ['history', 'command'],
  );
  const indexers = useApi<Indexer[]>(`${base}/indexer`);
  const { run, message } = useActions();
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={data.totalRecords === 0}
          onClick={() => {
            if (!window.confirm(translate('confirmClearHistory'))) return;
            void run(async () => {
              await command(base, 'ClearHistory');
              await reload();
            });
          }}
        >
          {translate('clearHistory')}
        </button>
      </div>
      {message}
      {data.records.length === 0 && <p>{translate('noData')}</p>}
      <ul className={styles.history}>
        {data.records.map((entry) => {
          const query = entry.data.query;
          const type = searchTypes.includes(entry.data.queryType!)
            ? entry.data.queryType!
            : 'search';
          return (
            <li key={entry.id}>
              <span>
                {entry.successful ? '✓' : '✗'}{' '}
                {translate(entry.successful ? 'successful' : 'unsuccessful')} ·{' '}
                {eventName(entry.eventType)} ·{' '}
                {indexers.data?.find((indexer) => indexer.id === entry.indexerId)?.name} ·{' '}
                {new Date(entry.date).toLocaleString()} · {entry.data.source}
              </span>
              <details>
                <summary>{query || entry.data.grabTitle || translate('details')}</summary>
                <dl>
                  {Object.entries(entry.data).map(([name, value]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd className={styles.path}>{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
              {query && (
                <Link
                  aria-label={translate('searchAgainFor', { query })}
                  to={`/indexers/search?${new URLSearchParams({ query, type })}`}
                >
                  {translate('searchAgain')}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <Pager page={page} total={data.totalRecords} pageSize={pageSize} onChange={setPage} />
    </>
  );
}

export function ProwlarrHistory({ base }: { base: string }) {
  const indexers = useApi<Indexer[]>(`${base}/indexer`);
  const [filters, setFilters] = useState<Filters>({
    eventType: '',
    successful: '',
    indexerIds: '',
  });
  const filter = (
    name: keyof Filters,
    label: 'columnEvent' | 'outcome' | 'filterIndexer',
    choices: [string, string][],
  ) => (
    <label>
      {translate(label)}
      <select
        value={filters[name]}
        onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
      >
        <option value="">{translate('filterAll')}</option>
        {choices.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className={styles.actions}>
        {filter(
          'eventType',
          'columnEvent',
          prowlarrEvents.map(([, label], index) => [String(index + 1), translate(label)]),
        )}
        {filter('successful', 'outcome', [
          ['true', translate('successful')],
          ['false', translate('unsuccessful')],
        ])}
        {filter(
          'indexerIds',
          'filterIndexer',
          (indexers.data ?? []).map((indexer) => [String(indexer.id), indexer.name]),
        )}
      </div>
      <Entries key={Object.values(filters).join()} base={base} filters={filters} />
    </>
  );
}
