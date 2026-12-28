// The history of one instance.
import { useState } from 'react';

import { useActions } from './actions';
import styles from './DetailsPage.module.css';
import { confirmFailed, events, HistoryList, markFailed, type HistoryRecord } from './HistoryList';
import { translate } from './i18n';
import { Pager } from './Pager';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const pageSize = 20;

// The numbers the applications give to the events they can filter.
const filters = {
  sonarr: {
    grabbed: 1,
    downloadFolderImported: 3,
    downloadFailed: 4,
    episodeFileDeleted: 5,
    episodeFileRenamed: 6,
    downloadIgnored: 7,
  },
  radarr: {
    grabbed: 1,
    downloadFolderImported: 3,
    downloadFailed: 4,
    movieFileDeleted: 6,
    movieFileRenamed: 8,
    downloadIgnored: 9,
  },
};

function address(instance: Health, page: number, eventType: string): string {
  const series = instance.type === 'sonarr';
  const parameters = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortKey: 'date',
    sortDirection: 'descending',
  });
  if (instance.apiVersion === 'v5') {
    parameters.append('includeSubresources', 'series');
    parameters.append('includeSubresources', 'episode');
  } else if (series) {
    parameters.set('includeSeries', 'true');
    parameters.set('includeEpisode', 'true');
  } else {
    parameters.set('includeMovie', 'true');
  }
  if (eventType) parameters.set('eventType', eventType);
  return `instances/${instance.id}/api/${instance.apiVersion}/history?${parameters}`;
}

function Records({ instance, eventType }: { instance: Health; eventType: string }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const [page, setPage] = useState(1);
  const { run, message } = useActions();
  const { data, failed, reload } = useApi<{ totalRecords: number; records: HistoryRecord[] }>(
    address(instance, page, eventType),
    ['history', 'queue'],
  );

  const fail = (record: HistoryRecord) => {
    if (!confirmFailed(record)) return;
    void run(async () => {
      await markFailed(base, record);
      await reload();
    });
  };

  return (
    <>
      {message}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && data.records.length === 0 && <p>{translate('noHistory')}</p>}
      {data && data.records.length > 0 && (
        <HistoryList records={data.records} instanceId={instance.id} onFailed={fail} />
      )}
      <Pager page={page} total={data?.totalRecords ?? 0} pageSize={pageSize} onChange={setPage} />
    </>
  );
}

export function HistoryPage({ instance }: { instance: Health }) {
  const [eventType, setEventType] = useState('');
  return (
    <>
      <div className={styles.actions}>
        <label>
          {translate('columnEvent')}
          <select value={eventType} onChange={(event) => setEventType(event.target.value)}>
            <option value="">{translate('filterAll')}</option>
            {Object.entries(filters[instance.type as keyof typeof filters]).map(([key, value]) => (
              <option key={key} value={value}>
                {translate(events[key]!.label)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <Records key={eventType} instance={instance} eventType={eventType} />
    </>
  );
}
