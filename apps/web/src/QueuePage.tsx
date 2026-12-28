// The downloads of one instance.
import { useState } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { ImportCandidates } from './ImportCandidates';
import { formatSize } from './library';
import { Modal } from './Modal';
import { Pager } from './Pager';
import { isPending, name, progress, status, statuses, type QueueItem } from './queue';
import { RemoveQueueItems } from './RemoveQueueItems';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const pageSize = 20;
const storageKey = 'unifiarr.queueColumns';

const columns = {
  quality: {
    label: 'columnQuality',
    cell: (item: QueueItem) => item.quality?.quality?.name,
  },
  size: { label: 'columnSize', cell: (item: QueueItem) => formatSize(item.size) },
  progress: { label: 'columnProgress', cell: (item: QueueItem) => `${progress(item)}%` },
  timeLeft: {
    label: 'columnTimeLeft',
    cell: (item: QueueItem) => item.timeLeft ?? item.timeleft,
  },
  protocol: { label: 'columnProtocol', cell: (item: QueueItem) => item.protocol },
  client: { label: 'columnDownloadClient', cell: (item: QueueItem) => item.downloadClient },
  indexer: { label: 'columnIndexer', cell: (item: QueueItem) => item.indexer },
} satisfies Record<
  string,
  { label: TranslationKey; cell: (item: QueueItem) => string | undefined }
>;

type Column = keyof typeof columns;

const shownByDefault: Column[] = ['quality', 'progress', 'timeLeft'];

function savedColumns(): Column[] {
  const saved = window.localStorage.getItem(storageKey);
  return saved === null ? shownByDefault : (saved.split(',') as Column[]);
}

interface Options {
  sort: string;
  direction: string;
  status: string;
  protocol: string;
  unknown: boolean;
}

function address(instance: Health, page: number, options: Options): string {
  const series = instance.type === 'sonarr';
  const parameters = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortKey: options.sort,
    sortDirection: options.direction,
    [series ? 'includeUnknownSeriesItems' : 'includeUnknownMovieItems']: String(options.unknown),
  });
  if (instance.apiVersion === 'v5') {
    parameters.append('includeSubresources', 'series');
    parameters.append('includeSubresources', 'episodes');
  } else if (series) {
    parameters.set('includeSeries', 'true');
    parameters.set('includeEpisode', 'true');
  } else {
    parameters.set('includeMovie', 'true');
  }
  if (options.status) parameters.set('status', options.status);
  if (options.protocol) parameters.set('protocol', options.protocol);
  return `instances/${instance.id}/api/${instance.apiVersion}/queue?${parameters}`;
}

interface ItemsProps {
  instance: Health;
  options: Options;
  shown: Column[];
}

function Items({ instance, options, shown }: ItemsProps) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);
  const [removing, setRemoving] = useState<QueueItem[]>();
  const [importing, setImporting] = useState<string>();
  const { run, message } = useActions();
  const { data, failed, reload } = useApi<{ totalRecords: number; records: QueueItem[] }>(
    address(instance, page, options),
    ['queue', 'queue/details', 'queue/status'],
  );
  const records = data?.records ?? [];
  const chosen = records.filter((item) => selected.includes(item.id));
  const grabbable = chosen.filter(isPending);

  const grab = (items: QueueItem[]) =>
    run(async () => {
      await (items.length === 1
        ? request(`${base}/queue/grab/${items[0]!.id}`, undefined, 'POST')
        : request(`${base}/queue/grab/bulk`, { ids: items.map((item) => item.id) }));
      await reload();
    });

  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={grabbable.length === 0}
          onClick={() => void grab(grabbable)}
        >
          {translate('grabSelected', { count: String(grabbable.length) })}
        </button>
        <button type="button" disabled={chosen.length === 0} onClick={() => setRemoving(chosen)}>
          {translate('removeSelected', { count: String(chosen.length) })}
        </button>
        <button
          type="button"
          onClick={() => void run(() => command(base, 'RefreshMonitoredDownloads'))}
        >
          {translate('refresh')}
        </button>
      </div>
      {message}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && records.length === 0 && <p>{translate('queueEmpty')}</p>}
      {records.length > 0 && (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th />
                <th>{translate('columnTitle')}</th>
                <th>{translate('columnStatus')}</th>
                {shown.map((column) => (
                  <th key={column}>{translate(columns[column].label)}</th>
                ))}
                <th>{translate('columnActions')}</th>
              </tr>
            </thead>
            <tbody>
              {records.map((item) => {
                const title = name(item);
                const state = status(item);
                const id = item.seriesId ?? item.movieId;
                return (
                  <tr key={item.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={translate('select', { name: title })}
                        checked={selected.includes(item.id)}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, item.id]
                              : selected.filter((other) => other !== item.id),
                          )
                        }
                      />
                    </td>
                    <td>
                      {id ? (
                        <Link to={`/${item.seriesId ? 'series' : 'movie'}/${instance.id}/${id}`}>
                          {title}
                        </Link>
                      ) : (
                        title
                      )}
                      <div className={styles.path}>{item.title}</div>
                    </td>
                    <td>
                      {state.symbol} {translate(state.label)}
                      {(item.errorMessage || item.statusMessages?.length) && (
                        <details>
                          <summary>{translate('details')}</summary>
                          {item.errorMessage && <p>{item.errorMessage}</p>}
                          {item.statusMessages?.map((entry) => (
                            <p key={entry.title}>{[entry.title, ...entry.messages].join(' · ')}</p>
                          ))}
                        </details>
                      )}
                    </td>
                    {shown.map((column) => (
                      <td key={column}>{columns[column].cell(item)}</td>
                    ))}
                    <td>
                      {/* A finished download the application could not import by itself. */}
                      {item.status === 'completed' &&
                        item.trackedDownloadStatus === 'warning' &&
                        item.downloadId && (
                          <button
                            type="button"
                            aria-label={translate('importDownload', { title })}
                            onClick={() => setImporting(item.downloadId)}
                          >
                            {translate('tabImport')}
                          </button>
                        )}
                      {isPending(item) && (
                        <button
                          type="button"
                          aria-label={translate('grabRelease', { title })}
                          onClick={() => void grab([item])}
                        >
                          {translate('grab')}
                        </button>
                      )}
                      <button
                        type="button"
                        aria-label={translate('removeDownload', { title })}
                        onClick={() => setRemoving([item])}
                      >
                        {translate('remove')}
                      </button>
                    </td>
                  </tr>
                );
              })}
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
      {importing && (
        <Modal wide title={translate('tabImport')} onClose={() => setImporting(undefined)}>
          <ImportCandidates
            base={base}
            version={instance.apiVersion!}
            series={instance.type === 'sonarr'}
            source={{ downloadId: importing }}
          />
        </Modal>
      )}
      {removing && (
        <RemoveQueueItems
          base={base}
          apiVersion={instance.apiVersion!}
          items={removing}
          onRemoved={async () => {
            setSelected([]);
            await reload();
          }}
          onClose={() => setRemoving(undefined)}
        />
      )}
    </>
  );
}

export function QueuePage({ instance }: { instance: Health }) {
  const [options, setOptions] = useState<Options>({
    sort: 'timeleft',
    direction: 'ascending',
    status: '',
    protocol: '',
    unknown: true,
  });
  const [shown, setShown] = useState(savedColumns);
  const set = (values: Partial<Options>) => setOptions({ ...options, ...values });
  const sorts: [string, TranslationKey][] = [
    ['timeleft', 'columnTimeLeft'],
    [instance.type === 'sonarr' ? 'series.sortTitle' : 'movies.sortTitle', 'columnTitle'],
    ['status', 'columnStatus'],
    ['progress', 'columnProgress'],
    ['quality', 'columnQuality'],
    ['size', 'columnSize'],
    ['added', 'sortAdded'],
  ];

  function showColumn(column: Column, checked: boolean) {
    // Kept in the order of the list.
    const next = (Object.keys(columns) as Column[]).filter((other) =>
      other === column ? checked : shown.includes(other),
    );
    window.localStorage.setItem(storageKey, next.join(','));
    setShown(next);
  }

  return (
    <>
      <div className={styles.actions}>
        <label>
          {translate('sortBy')}
          <select value={options.sort} onChange={(event) => set({ sort: event.target.value })}>
            {sorts.map(([key, label]) => (
              <option key={key} value={key}>
                {translate(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('sortDirection')}
          <select
            value={options.direction}
            onChange={(event) => set({ direction: event.target.value })}
          >
            <option value="ascending">{translate('ascending')}</option>
            <option value="descending">{translate('descending')}</option>
          </select>
        </label>
        <label>
          {translate('columnStatus')}
          <select value={options.status} onChange={(event) => set({ status: event.target.value })}>
            <option value="">{translate('filterAll')}</option>
            {Object.entries(statuses).map(([key, label]) => (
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
            onChange={(event) => set({ protocol: event.target.value })}
          >
            <option value="">{translate('filterAll')}</option>
            <option value="torrent">torrent</option>
            <option value="usenet">usenet</option>
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={options.unknown}
            onChange={(event) => set({ unknown: event.target.checked })}
          />
          {translate('showUnknownItems')}
        </label>
        <details>
          <summary>{translate('columns')}</summary>
          {(Object.keys(columns) as Column[]).map((column) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={shown.includes(column)}
                onChange={(event) => showColumn(column, event.target.checked)}
              />
              {translate(columns[column].label)}
            </label>
          ))}
        </details>
      </div>
      <Items
        key={Object.values(options).join()}
        instance={instance}
        options={options}
        shown={shown}
      />
    </>
  );
}
