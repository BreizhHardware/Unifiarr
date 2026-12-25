// What is missing, or below the wanted quality, per instance.
import { useState } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import { request } from './api';
import forms from './DetailsPage.module.css';
import { translate } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { monitoring } from './library';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const pageSize = 20;

type List = 'missing' | 'cutoff';

interface Wanted {
  id: number;
  title: string;
  monitored: boolean;
  year?: number;
  // Episodes only.
  seriesId?: number;
  seasonNumber?: number;
  episodeNumber?: number;
  airDateUtc?: string;
  series?: { title: string };
}

interface Page {
  totalRecords: number;
  records: Wanted[];
}

const searchAll = {
  sonarr: { missing: 'MissingEpisodeSearch', cutoff: 'CutoffUnmetEpisodeSearch' },
  radarr: { missing: 'MissingMoviesSearch', cutoff: 'CutoffUnmetMoviesSearch' },
};

function name(item: Wanted): string {
  if (item.seriesId === undefined) return `${item.title} (${item.year})`;
  const number = `${item.seasonNumber}x${String(item.episodeNumber).padStart(2, '0')}`;
  return `${item.series?.title} · ${number} · ${item.title}`;
}

interface Props {
  instance: Health;
  list: List;
  monitored: boolean;
}

function Items({ instance, list, monitored }: Props) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = instance.type === 'sonarr';
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<number[]>([]);
  const { run, message } = useActions();
  const parameters = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    monitored: String(monitored),
    sortKey: series ? 'episodes.airDateUtc' : 'movieMetadata.sortTitle',
    sortDirection: series ? 'descending' : 'ascending',
    ...(series &&
      (instance.apiVersion === 'v5'
        ? { includeSubresources: 'series' }
        : { includeSeries: 'true' })),
  });
  const { data, failed, reload } = useApi<Page>(`${base}/wanted/${list}?${parameters}`, [
    'wanted/missing',
    'wanted/cutoff',
    'episode',
    'movie',
  ]);
  const records = data?.records ?? [];
  const chosen = records.filter((item) => selected.includes(item.id)).map((item) => item.id);
  const pages = Math.max(1, Math.ceil((data?.totalRecords ?? 0) / pageSize));

  const search = () =>
    run(() =>
      series
        ? command(base, 'EpisodeSearch', { episodeIds: chosen })
        : command(base, 'MoviesSearch', { movieIds: chosen }),
    );
  const toggle = (item: Wanted) =>
    run(async () => {
      const value = { monitored: !item.monitored };
      await (series
        ? request(`${base}/episode/monitor`, { episodeIds: [item.id], ...value }, 'PUT')
        : request(`${base}/movie/editor`, { movieIds: [item.id], ...value }, 'PUT'));
      await reload();
    });
  const go = (next: number) => {
    setSelected([]);
    setPage(next);
  };

  return (
    <>
      <div className={forms.actions}>
        <button type="button" disabled={chosen.length === 0} onClick={() => void search()}>
          {translate('searchSelected', { count: String(chosen.length) })}
        </button>
        <button
          type="button"
          onClick={() =>
            void run(() => command(base, searchAll[series ? 'sonarr' : 'radarr'][list]))
          }
        >
          {translate('searchAll')}
        </button>
      </div>
      {message}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && records.length === 0 && <p>{translate('noResult')}</p>}
      <ul className={forms.list}>
        {records.map((item) => (
          <li key={item.id} className={forms.actions}>
            <input
              type="checkbox"
              aria-label={translate('select', { name: name(item) })}
              checked={selected.includes(item.id)}
              onChange={(event) =>
                setSelected(
                  event.target.checked
                    ? [...selected, item.id]
                    : selected.filter((id) => id !== item.id),
                )
              }
            />
            <Link to={`/${series ? 'series' : 'movie'}/${instance.id}/${item.seriesId ?? item.id}`}>
              {name(item)}
            </Link>
            <span>{item.airDateUtc && new Date(item.airDateUtc).toLocaleDateString()}</span>
            <span>{monitoring(item.monitored)}</span>
            <button
              type="button"
              aria-label={translate(item.monitored ? 'unmonitorItem' : 'monitorItem', {
                name: name(item),
              })}
              onClick={() => void toggle(item)}
            >
              {translate(item.monitored ? 'unmonitor' : 'monitor')}
            </button>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <div className={forms.actions}>
          <button type="button" disabled={page === 1} onClick={() => go(page - 1)}>
            ‹ {translate('previous')}
          </button>
          <span>{translate('pageOf', { page: String(page), pages: String(pages) })}</span>
          <button type="button" disabled={page >= pages} onClick={() => go(page + 1)}>
            {translate('next')} ›
          </button>
        </div>
      )}
    </>
  );
}

export function WantedPage({ instances }: { instances: Health[] | undefined }) {
  const holders = instances?.filter((instance) => instance.type !== 'prowlarr') ?? [];
  const [chosen, setChosen] = useState<string>();
  const [list, setList] = useState<List>('missing');
  const [monitored, setMonitored] = useState(true);
  const instance = holders.find((candidate) => candidate.id === chosen) ?? holders[0];
  return (
    <PageContent title={translate('navWanted')}>
      {!instances && <p>{translate('loading')}</p>}
      {instances && !instance && <p>{translate('noInstance')}</p>}
      {instance && (
        <>
          <div className={forms.actions}>
            <InstanceSelect instances={holders} value={instance.id} onChange={setChosen} />
            <label>
              {translate('wantedList')}
              <select value={list} onChange={(event) => setList(event.target.value as List)}>
                <option value="missing">{translate('listMissing')}</option>
                <option value="cutoff">{translate('listCutoff')}</option>
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                checked={monitored}
                onChange={(event) => setMonitored(event.target.checked)}
              />
              {translate('monitoredOnly')}
            </label>
          </div>
          <Items
            key={`${instance.id} ${list} ${monitored}`}
            instance={instance}
            list={list}
            monitored={monitored}
          />
        </>
      )}
    </PageContent>
  );
}
