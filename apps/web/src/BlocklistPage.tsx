// The releases one instance refuses to download again.
import { useState } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { Pager } from './Pager';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const pageSize = 20;

interface Blocked {
  id: number;
  sourceTitle: string;
  date: string;
  protocol: string;
  indexer?: string;
  message?: string;
  quality?: { quality?: { name: string } };
  seriesId?: number;
  series?: { title: string };
  movieId?: number;
  movie?: { title: string };
}

interface Options {
  sort: string;
  protocol: string;
}

function Releases({ instance, options }: { instance: Health; options: Options }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);
  const { run, message } = useActions();
  const parameters = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortKey: options.sort,
    sortDirection: options.sort === 'date' ? 'descending' : 'ascending',
  });
  if (options.protocol) parameters.set('protocols', options.protocol);
  const { data, failed, reload } = useApi<{ totalRecords: number; records: Blocked[] }>(
    `${base}/blocklist?${parameters}`,
    ['blocklist', 'queue', 'command'],
  );
  const records = data?.records ?? [];
  const chosen = records.filter((entry) => selected.includes(entry.id)).map((entry) => entry.id);

  const remove = (question: string, action: () => Promise<unknown>) => {
    if (!window.confirm(question)) return;
    void run(async () => {
      await action();
      setSelected([]);
      await reload();
    });
  };

  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() =>
            remove(translate('confirmUnblockSelected', { count: String(chosen.length) }), () =>
              request(`${base}/blocklist/bulk`, { ids: chosen }, 'DELETE'),
            )
          }
        >
          {translate('removeSelected', { count: String(chosen.length) })}
        </button>
        <button
          type="button"
          disabled={records.length === 0}
          onClick={() =>
            remove(translate('confirmClearBlocklist'), () => command(base, 'ClearBlocklist'))
          }
        >
          {translate('clearBlocklist')}
        </button>
      </div>
      {message}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && records.length === 0 && <p>{translate('blocklistEmpty')}</p>}
      {records.length > 0 && (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th />
                <th>{translate('columnTitle')}</th>
                <th>{translate('columnRelease')}</th>
                <th>{translate('columnQuality')}</th>
                <th>{translate('columnProtocol')}</th>
                <th>{translate('columnIndexer')}</th>
                <th>{translate('columnDate')}</th>
                <th>{translate('columnActions')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={translate('select', { name: entry.sourceTitle })}
                      checked={selected.includes(entry.id)}
                      onChange={(event) =>
                        setSelected(
                          event.target.checked
                            ? [...selected, entry.id]
                            : selected.filter((id) => id !== entry.id),
                        )
                      }
                    />
                  </td>
                  <td>
                    <Link
                      to={`/${entry.seriesId ? 'series' : 'movie'}/${instance.id}/${entry.seriesId ?? entry.movieId}`}
                    >
                      {entry.series?.title ?? entry.movie?.title}
                    </Link>
                  </td>
                  <td>
                    <div className={styles.path}>{entry.sourceTitle}</div>
                    {entry.message}
                  </td>
                  <td>{entry.quality?.quality?.name}</td>
                  <td>{entry.protocol}</td>
                  <td>{entry.indexer}</td>
                  <td>{new Date(entry.date).toLocaleString()}</td>
                  <td>
                    <button
                      type="button"
                      aria-label={translate('unblockRelease', { title: entry.sourceTitle })}
                      onClick={() =>
                        remove(translate('confirmUnblock', { title: entry.sourceTitle }), () =>
                          request(`${base}/blocklist/${entry.id}`, undefined, 'DELETE'),
                        )
                      }
                    >
                      {translate('remove')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pager
        page={page}
        total={data?.totalRecords ?? 0}
        pageSize={pageSize}
        onChange={(next) => {
          setSelected([]);
          setPage(next);
        }}
      />
    </>
  );
}

export function BlocklistPage({ instance }: { instance: Health }) {
  const [options, setOptions] = useState<Options>({ sort: 'date', protocol: '' });
  const sorts: [string, TranslationKey][] = [
    ['date', 'columnDate'],
    [instance.type === 'sonarr' ? 'series.sortTitle' : 'movieMetadata.sortTitle', 'columnTitle'],
    ['sourceTitle', 'columnRelease'],
    ['indexer', 'columnIndexer'],
  ];
  return (
    <>
      <div className={styles.actions}>
        <label>
          {translate('sortBy')}
          <select
            value={options.sort}
            onChange={(event) => setOptions({ ...options, sort: event.target.value })}
          >
            {sorts.map(([key, label]) => (
              <option key={key} value={key}>
                {translate(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('columnProtocol')}
          <select
            value={options.protocol}
            onChange={(event) => setOptions({ ...options, protocol: event.target.value })}
          >
            <option value="">{translate('filterAll')}</option>
            <option value="torrent">torrent</option>
            <option value="usenet">usenet</option>
          </select>
        </label>
      </div>
      <Releases key={Object.values(options).join()} instance={instance} options={options} />
    </>
  );
}
