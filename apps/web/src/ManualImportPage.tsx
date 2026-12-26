// Imports files of a folder chosen by hand.
import { useState, type FormEvent } from 'react';

import { command, useActions } from './actions';
import styles from './DetailsPage.module.css';
import { FolderBrowser } from './FolderBrowser';
import { translate } from './i18n';
import { ImportCandidates } from './ImportCandidates';
import { ParseTitle } from './ParseTitle';
import type { Health } from './useHealth';

// The favourite folders are kept by the browser, for each instance.
const storageKey = (instance: Health) => `unifiarr.folders.${instance.id}`;

function savedFolders(instance: Health): string[] {
  return JSON.parse(window.localStorage.getItem(storageKey(instance)) ?? '[]') as string[];
}

export function ManualImportPage({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = instance.type === 'sonarr';
  const [path, setPath] = useState('');
  const [listed, setListed] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const [favourites, setFavourites] = useState(() => savedFolders(instance));
  const { run, message } = useActions();
  const favourite = favourites.includes(path);

  function list(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setListed(path);
  }

  function keep(next: string[]) {
    window.localStorage.setItem(storageKey(instance), JSON.stringify(next));
    setFavourites(next);
  }

  return (
    <>
      <form className={styles.actions} aria-label={translate('tabImport')} onSubmit={list}>
        <label>
          {translate('folderPath')}
          <input required value={path} onChange={(event) => setPath(event.target.value)} />
        </label>
        <button type="button" aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>
          {translate('browse')}
        </button>
        <button type="submit">{translate('listFiles')}</button>
        <button
          type="button"
          disabled={!path}
          onClick={() =>
            void run(() =>
              command(base, series ? 'DownloadedEpisodesScan' : 'DownloadedMoviesScan', { path }),
            )
          }
        >
          {translate('scanFolder')}
        </button>
        <button
          type="button"
          disabled={!path}
          onClick={() =>
            keep(favourite ? favourites.filter((other) => other !== path) : [...favourites, path])
          }
        >
          {translate(favourite ? 'removeFavourite' : 'addFavourite')}
        </button>
      </form>
      {favourites.length > 0 && (
        <ul className={styles.actions} aria-label={translate('favouriteFolders')}>
          {favourites.map((folder) => (
            <li key={folder}>
              <button type="button" onClick={() => setPath(folder)}>
                ★ {folder}
              </button>
            </li>
          ))}
        </ul>
      )}
      {browsing && <FolderBrowser base={base} onChoose={setPath} />}
      {message}
      {listed && (
        <ImportCandidates
          key={listed}
          base={base}
          version={instance.apiVersion!}
          series={series}
          source={{ folder: listed }}
        />
      )}
      <ParseTitle base={base} />
    </>
  );
}
