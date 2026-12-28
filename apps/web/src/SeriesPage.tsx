import { command, update, useActions } from './actions';
import { request } from './api';
import { DeleteTitle } from './DeleteTitle';
import { DetailsPage } from './DetailsPage';
import styles from './DetailsPage.module.css';
import { EditForm, type Editable } from './EditForm';
import type { Image } from './details';
import { Modal } from './Modal';
import { useState } from 'react';
import { InteractiveSearch } from './InteractiveSearch';
import { ManageFiles } from './ManageFiles';
import { RenameFiles } from './RenameFiles';
import { TitleHistory } from './TitleHistory';
import { SeriesSubtitles } from './Subtitles';
import { Favourite } from './Favourite';
import { translate } from './i18n';
import { formatSize, monitoring } from './library';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Series extends Editable {
  tvdbId: number;
  title: string;
  year: number;
  overview?: string;
  network?: string;
  status: string;
  monitored: boolean;
  images?: Image[];
  seasons?: { seasonNumber: number; monitored: boolean }[];
}

interface Episode {
  id: number;
  seasonNumber: number;
  episodeNumber: number;
  title: string;
  overview?: string;
  airDateUtc?: string;
  monitored: boolean;
  hasFile: boolean;
  episodeFileId: number;
}

interface EpisodeFile {
  id: number;
  size: number;
  relativePath: string;
  quality?: { quality?: { name?: string } };
}

function state(episode: Episode, file: EpisodeFile | undefined): string {
  if (episode.hasFile) {
    const quality = file?.quality?.quality?.name;
    return [translate('stateComplete'), quality, file && formatSize(file.size)]
      .filter(Boolean)
      .join(' · ');
  }
  const aired = episode.airDateUtc !== undefined && Date.parse(episode.airDateUtc) <= Date.now();
  return translate(aired ? 'stateEpisodeMissing' : 'stateNotAired');
}

interface Props {
  base: string;
  instance: Health;
  id: string;
  // The Bazarr that handles the subtitles of the instance.
  bazarr?: string;
}

export function SeriesPage({ base, instance, id, bazarr }: Props) {
  const series = useApi<Series>(`${base}/series/${id}`, ['series']);
  const episodes = useApi<Episode[]>(`${base}/episode?seriesId=${id}`, ['episode', 'episodefile']);
  const files = useApi<EpisodeFile[]>(`${base}/episodefile?seriesId=${id}`, ['episodefile']);
  const byId = new Map(files.data?.map((file) => [file.id, file]));
  // The latest season first, as the applications show them.
  const seasons = [...new Set(episodes.data?.map((episode) => episode.seasonNumber))].sort(
    (a, b) => b - a,
  );
  const summary = series.data;
  const { run, message } = useActions();
  const seriesId = Number(id);
  const [opened, setOpened] = useState<Episode>();

  const monitorSeries = () =>
    run(async () => {
      await update<Series>(`${base}/series/${id}`, (current) => ({
        ...current,
        monitored: !current.monitored,
      }));
      await series.reload();
    });
  const monitorSeason = (number: number) =>
    run(async () => {
      await update<Series>(`${base}/series/${id}`, (current) => ({
        ...current,
        seasons: current.seasons?.map((season) =>
          season.seasonNumber === number ? { ...season, monitored: !season.monitored } : season,
        ),
      }));
      await series.reload();
    });
  const monitorEpisode = (episode: Episode) =>
    run(async () => {
      await request(
        `${base}/episode/monitor`,
        { episodeIds: [episode.id], monitored: !episode.monitored },
        'PUT',
      );
      await episodes.reload();
    });
  const deleteFile = (file: EpisodeFile) => {
    if (!window.confirm(translate('confirmDeleteFile', { path: file.relativePath }))) return;
    void run(async () => {
      await request(`${base}/episodefile/${file.id}`, undefined, 'DELETE');
      await Promise.all([episodes.reload(), files.reload()]);
    });
  };
  const toggle = (monitored: boolean) => translate(monitored ? 'unmonitor' : 'monitor');

  return (
    <DetailsPage
      instance={instance}
      summary={summary}
      failed={series.failed || episodes.failed || files.failed}
      facts={[summary?.network, summary && monitoring(summary.monitored)]}
      actions={
        <>
          {summary && <Favourite type="series" externalId={summary.tvdbId} />}
          <button type="button" onClick={() => void monitorSeries()}>
            {toggle(summary?.monitored ?? false)}
          </button>
          <button
            type="button"
            onClick={() =>
              void run(() => command(base, 'RefreshSeries', { seriesIds: [seriesId] }))
            }
          >
            {translate('refreshScan')}
          </button>
          <button
            type="button"
            onClick={() => void run(() => command(base, 'SeriesSearch', { seriesId }))}
          >
            {translate('searchMonitored')}
          </button>
          <ManageFiles
            base={base}
            route="series"
            id={id}
            onChanged={() => Promise.all([episodes.reload(), files.reload()])}
          />
          <RenameFiles base={base} route="series" id={id} />
          <TitleHistory
            base={base}
            version={instance.apiVersion!}
            target={{ seriesId }}
            label={translate('history')}
          />
        </>
      }
    >
      {message}
      {opened && (
        <Modal title={opened.title} onClose={() => setOpened(undefined)}>
          <p>
            {[
              translate('season', { number: String(opened.seasonNumber) }),
              `#${opened.episodeNumber}`,
              opened.airDateUtc && new Date(opened.airDateUtc).toLocaleString(),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p>{opened.overview || translate('noOverview')}</p>
          <p>{state(opened, byId.get(opened.episodeFileId))}</p>
          <p>{byId.get(opened.episodeFileId)?.relativePath}</p>
        </Modal>
      )}
      {summary && (
        <>
          <EditForm base={base} route="series" id={id} current={summary} onSaved={series.reload} />
          <DeleteTitle base={base} route="series" id={id} title={summary.title} />
        </>
      )}
      {bazarr && <SeriesSubtitles bazarr={bazarr} id={id} />}
      {seasons.map((number, index) => {
        const list = episodes
          .data!.filter((episode) => episode.seasonNumber === number)
          .sort((a, b) => b.episodeNumber - a.episodeNumber);
        const monitored = summary?.seasons?.find(
          (season) => season.seasonNumber === number,
        )?.monitored;
        const name = number
          ? translate('season', { number: String(number) })
          : translate('specials');
        const count = translate('episodeCount', {
          count: String(list.filter((episode) => episode.hasFile).length),
          total: String(list.length),
        });
        return (
          <details key={number} className={styles.section} open={index === 0}>
            <summary>
              {[name, count, monitored !== undefined && monitoring(monitored)]
                .filter(Boolean)
                .join(' · ')}
            </summary>
            <p className={styles.actions}>
              {monitored !== undefined && (
                <button
                  type="button"
                  aria-label={translate(monitored ? 'unmonitorSeason' : 'monitorSeason', {
                    number: String(number),
                  })}
                  onClick={() => void monitorSeason(number)}
                >
                  {toggle(monitored)}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void run(() => command(base, 'SeasonSearch', { seriesId, seasonNumber: number }))
                }
              >
                {translate('searchSeason')}
              </button>
              <InteractiveSearch
                base={base}
                version={instance.apiVersion!}
                target={{ seriesId, seasonNumber: number }}
                label={translate('interactiveSearchSeason', { number: String(number) })}
              />
              <TitleHistory
                base={base}
                version={instance.apiVersion!}
                target={{ seriesId, seasonNumber: number }}
                label={translate('historySeason', { number: String(number) })}
              />
            </p>
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>{translate('columnTitle')}</th>
                    <th>{translate('columnAirDate')}</th>
                    <th>{translate('columnMonitoring')}</th>
                    <th>{translate('filterState')}</th>
                    <th>{translate('columnActions')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((episode) => (
                    <tr key={episode.id}>
                      <td>{episode.episodeNumber}</td>
                      <td>
                        <button type="button" onClick={() => setOpened(episode)}>
                          {episode.title}
                        </button>
                      </td>
                      <td>
                        {episode.airDateUtc && new Date(episode.airDateUtc).toLocaleDateString()}
                      </td>
                      <td>{monitoring(episode.monitored)}</td>
                      <td>{state(episode, byId.get(episode.episodeFileId))}</td>
                      <td>
                        <button
                          type="button"
                          aria-label={translate(
                            episode.monitored ? 'unmonitorEpisode' : 'monitorEpisode',
                            { number: String(episode.episodeNumber) },
                          )}
                          onClick={() => void monitorEpisode(episode)}
                        >
                          {toggle(episode.monitored)}
                        </button>{' '}
                        <button
                          type="button"
                          aria-label={translate('searchEpisode', {
                            number: String(episode.episodeNumber),
                          })}
                          onClick={() =>
                            void run(() =>
                              command(base, 'EpisodeSearch', { episodeIds: [episode.id] }),
                            )
                          }
                        >
                          {translate('search')}
                        </button>{' '}
                        <InteractiveSearch
                          base={base}
                          version={instance.apiVersion!}
                          target={{ episodeId: episode.id }}
                          label={translate('interactiveSearchEpisode', {
                            number: String(episode.episodeNumber),
                          })}
                        />{' '}
                        <TitleHistory
                          base={base}
                          version={instance.apiVersion!}
                          target={{ episodeId: episode.id }}
                          label={translate('historyEpisode', {
                            number: String(episode.episodeNumber),
                          })}
                        />
                        {byId.has(episode.episodeFileId) && (
                          <>
                            {' '}
                            <button
                              type="button"
                              aria-label={translate('deleteEpisodeFile', {
                                number: String(episode.episodeNumber),
                              })}
                              onClick={() => deleteFile(byId.get(episode.episodeFileId)!)}
                            >
                              {translate('deleteFile')}
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        );
      })}
    </DetailsPage>
  );
}
