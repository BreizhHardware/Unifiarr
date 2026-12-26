// The history of a series, a season, an episode or a movie.
import { useState } from 'react';

import { useActions } from './actions';
import { confirmFailed, HistoryList, markFailed, type HistoryRecord } from './HistoryList';
import { translate } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';

type Target =
  | { movieId: number }
  | { seriesId: number; seasonNumber?: number }
  | { episodeId: number };

interface Props {
  base: string;
  version: string;
  target: Target;
  label: string;
}

// Sonarr v4 has no route of its own for an episode, nor v5 one for a season of a series.
function address(version: string, target: Target): string {
  if ('movieId' in target) return `history/movie?movieId=${target.movieId}`;
  if ('episodeId' in target) {
    return version === 'v5'
      ? `history/episode?episodeId=${target.episodeId}`
      : `history?episodeId=${target.episodeId}&page=1&pageSize=100&sortKey=date&sortDirection=descending`;
  }
  const { seriesId, seasonNumber } = target;
  if (seasonNumber === undefined) return `history/series?seriesId=${seriesId}`;
  const route = version === 'v5' ? 'season' : 'series';
  return `history/${route}?seriesId=${seriesId}&seasonNumber=${seasonNumber}`;
}

function Records({ base, version, target }: Omit<Props, 'label'>) {
  const { run, message } = useActions();
  const { data, failed, reload } = useApi<HistoryRecord[] | { records: HistoryRecord[] }>(
    `${base}/${address(version, target)}`,
    ['history', 'queue'],
  );
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const records = Array.isArray(data) ? data : data.records;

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
      {records.length === 0 ? (
        <p>{translate('noHistory')}</p>
      ) : (
        <HistoryList records={records} onFailed={fail} />
      )}
    </>
  );
}

export function TitleHistory({ label, ...props }: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={label} onClick={() => setOpen(true)}>
        {translate('history')}
      </button>
      {open && (
        <Modal wide title={label} onClose={() => setOpen(false)}>
          <Records {...props} />
        </Modal>
      )}
    </>
  );
}
