// What happened to releases and files, as a table.
import { Link } from 'react-router';

import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { name } from './queue';

export interface HistoryRecord {
  id: number;
  eventType: string;
  sourceTitle: string;
  date: string;
  quality?: { quality?: { name: string } };
  data?: Record<string, string | null>;
  seriesId?: number;
  series?: { title: string };
  episode?: { seasonNumber: number; episodeNumber: number };
  movieId?: number;
  movie?: { title: string; year: number };
}

// The symbol and the words of each event: it never relies on colour.
export const events: Record<string, { symbol: string; label: TranslationKey }> = {
  grabbed: { symbol: '↓', label: 'eventGrabbed' },
  downloadFolderImported: { symbol: '✓', label: 'eventImported' },
  seriesFolderImported: { symbol: '✓', label: 'eventFolderImported' },
  downloadFailed: { symbol: '✗', label: 'eventFailed' },
  downloadIgnored: { symbol: '⚠', label: 'eventIgnored' },
  episodeFileDeleted: { symbol: '−', label: 'eventDeleted' },
  movieFileDeleted: { symbol: '−', label: 'eventDeleted' },
  episodeFileRenamed: { symbol: '↻', label: 'eventRenamed' },
  movieFileRenamed: { symbol: '↻', label: 'eventRenamed' },
};

interface Props {
  records: HistoryRecord[];
  onFailed: (record: HistoryRecord) => void;
  // Set to name and link the title of each record.
  instanceId?: string;
}

export function HistoryList({ records, onFailed, instanceId }: Props) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th>{translate('columnEvent')}</th>
            {instanceId && <th>{translate('columnTitle')}</th>}
            <th>{translate('columnRelease')}</th>
            <th>{translate('columnQuality')}</th>
            <th>{translate('columnDate')}</th>
            <th>{translate('columnActions')}</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => {
            const event = events[record.eventType];
            const title = name({ ...record, title: record.sourceTitle });
            const details = Object.entries(record.data ?? {}).filter(([, value]) => value);
            return (
              <tr key={record.id}>
                <td>{event ? `${event.symbol} ${translate(event.label)}` : record.eventType}</td>
                {instanceId && (
                  <td>
                    <Link
                      to={`/${record.seriesId ? 'series' : 'movie'}/${instanceId}/${record.seriesId ?? record.movieId}`}
                    >
                      {title}
                    </Link>
                  </td>
                )}
                <td>
                  <div className={styles.path}>{record.sourceTitle}</div>
                  {details.length > 0 && (
                    <details>
                      <summary>{translate('details')}</summary>
                      <dl className={styles.path}>
                        {details.map(([key, value]) => (
                          <div key={key}>
                            <dt>{key}</dt>
                            <dd>{value}</dd>
                          </div>
                        ))}
                      </dl>
                    </details>
                  )}
                </td>
                <td>{record.quality?.quality?.name}</td>
                <td>{new Date(record.date).toLocaleString()}</td>
                <td>
                  {record.eventType === 'grabbed' && (
                    <button
                      type="button"
                      aria-label={translate('markFailedRelease', { title: record.sourceTitle })}
                      onClick={() => onFailed(record)}
                    >
                      {translate('markFailed')}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// Asks before an application blocklists a release and searches for another.
export function confirmFailed(record: HistoryRecord): boolean {
  return window.confirm(translate('confirmMarkFailed', { title: record.sourceTitle }));
}

export const markFailed = (base: string, record: HistoryRecord) =>
  request(`${base}/history/failed/${record.id}`, undefined, 'POST');
