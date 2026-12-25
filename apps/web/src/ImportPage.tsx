// Brings the folders of a root folder that no title uses into the library.
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';

import { useActions } from './actions';
import { AddOptions, newTitle, type Lookup } from './AddOptions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { PageContent } from './PageContent';
import type { RootFolder } from './RootFoldersPage';
import { useApi } from './useApi';
import type { Health } from './useHealth';

// Every folder is searched for: a page at a time.
const pageSize = 20;

type Folder = NonNullable<RootFolder['unmappedFolders']>[number];

interface RowProps {
  base: string;
  series: boolean;
  folder: Folder;
  results: Map<string, Lookup[]>;
}

function Row({ base, series, folder, results }: RowProps) {
  const route = series ? 'series' : 'movie';
  const { data, failed } = useApi<Lookup[]>(
    `${base}/${route}/lookup?term=${encodeURIComponent(folder.name)}`,
  );
  // Titles that the instance already holds cannot be imported again.
  const matches = data?.filter((match) => !match.id);
  if (matches) results.set(folder.path, matches);

  return (
    <li className={styles.actions}>
      <label>
        <input type="checkbox" name="folder" value={folder.path} disabled={!matches?.length} />
        {folder.name}
      </label>
      {failed && <span role="alert">✗ {translate('errorUnexpected')}</span>}
      {!data && !failed && <span>{translate('loading')}</span>}
      {matches?.length === 0 && <span>{translate('noMatch')}</span>}
      {!!matches?.length && (
        <select name={folder.path} aria-label={translate('matchFor', { name: folder.name })}>
          {matches.map((match, index) => (
            <option key={index} value={index}>
              {match.title} {match.year ? `(${match.year})` : ''}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

function Folders({ instance, folderId }: { instance: Health; folderId: string }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = instance.type === 'sonarr';
  const { data, failed, reload } = useApi<RootFolder>(`${base}/rootfolder/${folderId}`);
  const [shown, setShown] = useState(pageSize);
  // Filled by the rows, read on submit: not something to render.
  const [results] = useState(() => new Map<string, Lookup[]>());
  const { run, message } = useActions();

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const folders = data.unmappedFolders ?? [];

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const external = series ? 'tvdbId' : 'tmdbId';
    // Two folders of one title would be refused: the first one wins.
    const chosen = new Map<unknown, object>();
    for (const path of form.getAll('folder') as string[]) {
      const match = results.get(path)![Number(form.get(path))]!;
      if (!chosen.has(match[external])) {
        chosen.set(match[external], {
          ...newTitle(match, form, series, false, instance),
          path,
        });
      }
    }
    if (chosen.size === 0) return;
    void run(async () => {
      await request(`${base}/${series ? 'series' : 'movie'}/import`, [...chosen.values()]);
      await reload();
    });
  }

  return (
    <form onSubmit={submit}>
      <h2>
        {instance.name} · {data.path}
      </h2>
      {folders.length === 0 ? (
        <p>{translate('nothingToImport')}</p>
      ) : (
        <>
          <div className={styles.actions}>
            <AddOptions base={base} series={series} />
            <button type="submit">{translate('importSelected')}</button>
          </div>
          <ul className={styles.list}>
            {folders.slice(0, shown).map((folder) => (
              <Row
                key={folder.path}
                base={base}
                series={series}
                folder={folder}
                results={results}
              />
            ))}
          </ul>
          {folders.length > shown && (
            <button type="button" onClick={() => setShown(shown + pageSize)}>
              {translate('showMore')}
            </button>
          )}
        </>
      )}
      {message}
    </form>
  );
}

export function ImportPage({ instances }: { instances: Health[] | undefined }) {
  const { instanceId, folderId } = useParams();
  const instance = instances?.find((candidate) => candidate.id === instanceId);
  return (
    <PageContent
      title={translate('importLibrary')}
      actions={<Link to="/settings">{translate('rootFolders')}</Link>}
    >
      {!instances && <p>{translate('loading')}</p>}
      {instances && !instance && <p>{translate('noInstance')}</p>}
      {instance && <Folders instance={instance} folderId={folderId!} />}
    </PageContent>
  );
}
