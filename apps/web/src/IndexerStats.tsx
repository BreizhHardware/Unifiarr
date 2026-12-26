// How the indexers have been used.
import { useState } from 'react';

import styles from './DetailsPage.module.css';
import { IndexerCharts } from './IndexerCharts';
import { translate, type TranslationKey } from './i18n';
import type { Indexer, Named } from './indexers';
import { useApi } from './useApi';

type Row = Record<string, string | number>;

const indexerColumns: [string, TranslationKey][] = [
  ['indexerName', 'columnIndexer'],
  ['numberOfQueries', 'statQueries'],
  ['numberOfGrabs', 'statGrabs'],
  ['numberOfRssQueries', 'statRss'],
  ['numberOfAuthQueries', 'statAuth'],
  ['numberOfFailedQueries', 'statFailedQueries'],
  ['numberOfFailedGrabs', 'statFailedGrabs'],
  ['numberOfFailedRssQueries', 'statFailedRss'],
  ['numberOfFailedAuthQueries', 'statFailedAuth'],
  ['averageResponseTime', 'statResponse'],
  ['averageGrabResponseTime', 'statGrabResponse'],
];

function Table(props: { title: TranslationKey; columns: [string, TranslationKey][]; rows: Row[] }) {
  return (
    <>
      <h2>{translate(props.title)}</h2>
      {props.rows.length === 0 ? (
        <p>{translate('noData')}</p>
      ) : (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                {props.columns.map(([key, label]) => (
                  <th key={key}>{translate(label)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {props.rows.map((row) => (
                <tr key={String(row[props.columns[0]![0]])}>
                  {props.columns.map(([key]) => (
                    <td key={key}>{row[key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Counts({ path }: { path: string }) {
  const { data, failed } = useApi<{ indexers: Row[]; userAgents: Row[]; hosts: Row[] }>(path);
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const usage: [string, TranslationKey][] = [
    ['numberOfQueries', 'statQueries'],
    ['numberOfGrabs', 'statGrabs'],
  ];
  return (
    <>
      <IndexerCharts {...data} />
      <Table title="tabIndexers" columns={indexerColumns} rows={data.indexers} />
      <Table
        title="userAgents"
        columns={[['userAgent', 'columnUserAgent'], ...usage]}
        rows={data.userAgents}
      />
      <Table title="hosts" columns={[['host', 'columnHost'], ...usage]} rows={data.hosts} />
    </>
  );
}

export function IndexerStats({ base }: { base: string }) {
  const indexers = useApi<Indexer[]>(`${base}/indexer`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const [filters, setFilters] = useState({ days: '', protocols: '', indexers: '', tags: '' });
  const parameters = new URLSearchParams();
  if (filters.days) {
    const start = new Date();
    start.setDate(start.getDate() - Number(filters.days));
    // Whole days keep the address stable between renders.
    parameters.set('startDate', start.toISOString().slice(0, 10));
  }
  for (const name of ['protocols', 'indexers', 'tags'] as const) {
    if (filters[name]) parameters.set(name, filters[name]);
  }
  const filter = (
    name: keyof typeof filters,
    label: TranslationKey,
    choices: [string, string][],
  ) => (
    <label>
      {translate(label)}
      <select
        value={filters[name]}
        onChange={(event) => setFilters({ ...filters, [name]: event.target.value })}
      >
        <option value="">{translate(name === 'days' ? 'periodAll' : 'filterAll')}</option>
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
          'days',
          'period',
          ['7', '30', '90'].map((days) => [days, translate('periodDays', { count: days })]),
        )}
        {filter('protocols', 'columnProtocol', [
          ['torrent', 'torrent'],
          ['usenet', 'usenet'],
        ])}
        {filter(
          'indexers',
          'filterIndexer',
          (indexers.data ?? []).map((indexer) => [String(indexer.id), indexer.name]),
        )}
        {filter(
          'tags',
          'filterTag',
          (tags.data ?? []).map((tag) => [tag.label!, tag.label!]),
        )}
      </div>
      <Counts key={parameters.toString()} path={`${base}/indexerstats?${parameters}`} />
    </>
  );
}
