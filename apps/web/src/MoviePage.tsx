import type { ReactNode } from 'react';

import { command, update, useActions } from './actions';
import { request } from './api';
import { DeleteTitle } from './DeleteTitle';
import { DetailsPage } from './DetailsPage';
import styles from './DetailsPage.module.css';
import { EditForm, type Editable } from './EditForm';
import type { Image } from './details';
import { InteractiveSearch } from './InteractiveSearch';
import { ManageFiles } from './ManageFiles';
import { RenameFiles } from './RenameFiles';
import { TitleHistory } from './TitleHistory';
import { MovieSubtitles } from './Subtitles';
import { Favourite } from './Favourite';
import { translate } from './i18n';
import { formatSize, monitoring } from './library';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Movie extends Editable {
  tmdbId: number;
  title: string;
  year: number;
  overview?: string;
  path?: string;
  studio?: string;
  runtime: number;
  monitored: boolean;
  hasFile: boolean;
  images?: Image[];
}

interface MovieFile {
  id: number;
  relativePath: string;
  size: number;
  quality?: { quality?: { name?: string } };
  languages?: { name: string }[];
  releaseGroup?: string;
  edition?: string;
}

interface ExtraFile {
  id: number;
  relativePath: string;
  type: string;
}

interface Credit {
  id: number;
  personName: string;
  type: 'cast' | 'crew';
  character?: string;
  job?: string;
}

interface AlternativeTitle {
  id: number;
  title: string;
}

interface SectionProps {
  title: string;
  columns: string[];
  rows: { id: number; cells: ReactNode[] }[];
}

// A table, left out when there is nothing to list.
function Section({ title, columns, rows }: SectionProps) {
  if (rows.length === 0) return null;
  return (
    <section className={styles.section}>
      <h2>{title}</h2>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              {columns.map((column) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                {row.cells.map((cell, index) => (
                  <td key={columns[index]}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface Props {
  base: string;
  instance: Health;
  id: string;
  // The Bazarr that handles the subtitles of the instance.
  bazarr?: string;
}

const onFile = ['moviefile'];

export function MoviePage({ base, instance, id, bazarr }: Props) {
  const movie = useApi<Movie>(`${base}/movie/${id}`, ['movie', 'moviefile']);
  const files = useApi<MovieFile[]>(`${base}/moviefile?movieId=${id}`, onFile);
  const extras = useApi<ExtraFile[]>(`${base}/extrafile?movieId=${id}`, onFile);
  const credits = useApi<Credit[]>(`${base}/credit?movieId=${id}`);
  const others = useApi<AlternativeTitle[]>(`${base}/alttitle?movieId=${id}`);
  const summary = movie.data;
  const { run, message } = useActions();
  const movieIds = [Number(id)];

  const monitorMovie = () =>
    run(async () => {
      await update<Movie>(`${base}/movie/${id}`, (current) => ({
        ...current,
        monitored: !current.monitored,
      }));
      await movie.reload();
    });

  const deleteFile = (file: MovieFile) => {
    if (!window.confirm(translate('confirmDeleteFile', { path: file.relativePath }))) return;
    void run(async () => {
      await request(`${base}/moviefile/${file.id}`, undefined, 'DELETE');
      await Promise.all([movie.reload(), files.reload()]);
    });
  };

  return (
    <DetailsPage
      instance={instance}
      summary={summary}
      failed={[movie, files, extras, credits, others].some((request) => request.failed)}
      facts={[
        summary?.studio,
        summary && translate('minutes', { count: String(summary.runtime) }),
        summary && monitoring(summary.monitored),
        summary && translate(summary.hasFile ? 'stateComplete' : 'stateMissing'),
      ]}
      actions={
        <>
          {summary && <Favourite type="movie" externalId={summary.tmdbId} />}
          <button type="button" onClick={() => void monitorMovie()}>
            {translate(summary?.monitored ? 'unmonitor' : 'monitor')}
          </button>
          <button
            type="button"
            onClick={() => void run(() => command(base, 'RefreshMovie', { movieIds }))}
          >
            {translate('refreshScan')}
          </button>
          <button
            type="button"
            onClick={() => void run(() => command(base, 'MoviesSearch', { movieIds }))}
          >
            {translate('searchMovie')}
          </button>
          <InteractiveSearch
            base={base}
            version={instance.apiVersion!}
            target={{ movieId: movieIds[0]! }}
            label={translate('interactiveSearch')}
          />
          <ManageFiles
            base={base}
            route="movie"
            id={id}
            onChanged={() => Promise.all([movie.reload(), files.reload()])}
          />
          <RenameFiles base={base} route="movie" id={id} />
          <TitleHistory
            base={base}
            version={instance.apiVersion!}
            target={{ movieId: movieIds[0]! }}
            label={translate('history')}
          />
        </>
      }
    >
      {message}
      {summary && (
        <>
          <EditForm base={base} route="movie" id={id} current={summary} onSaved={movie.reload} />
          <DeleteTitle base={base} route="movie" id={id} title={summary.title} />
        </>
      )}
      {bazarr && <MovieSubtitles bazarr={bazarr} id={id} />}
      <Section
        title={translate('columnFiles')}
        columns={[
          translate('columnPath'),
          translate('columnQuality'),
          translate('sortSize'),
          translate('columnLanguages'),
          translate('columnReleaseGroup'),
          translate('columnEdition'),
          translate('columnActions'),
        ]}
        rows={(files.data ?? []).map((file) => ({
          id: file.id,
          cells: [
            file.relativePath,
            file.quality?.quality?.name,
            formatSize(file.size),
            file.languages?.map((language) => language.name).join(', '),
            file.releaseGroup,
            file.edition,
            <button key="delete" type="button" onClick={() => deleteFile(file)}>
              {translate('deleteFile')}
            </button>,
          ],
        }))}
      />
      <Section
        title={translate('extraFiles')}
        columns={[translate('columnPath'), translate('filterType')]}
        rows={(extras.data ?? []).map((file) => ({
          id: file.id,
          cells: [file.relativePath, file.type],
        }))}
      />
      {(['cast', 'crew'] as const).map((type) => (
        <Section
          key={type}
          title={translate(type)}
          columns={[translate('columnName'), translate('columnRole')]}
          rows={(credits.data ?? [])
            .filter((credit) => credit.type === type)
            .map((credit) => ({
              id: credit.id,
              cells: [credit.personName, type === 'cast' ? credit.character : credit.job],
            }))}
        />
      ))}
      <Section
        title={translate('alternativeTitles')}
        columns={[translate('columnTitle')]}
        rows={(others.data ?? []).map((other) => ({ id: other.id, cells: [other.title] }))}
      />
    </DetailsPage>
  );
}
