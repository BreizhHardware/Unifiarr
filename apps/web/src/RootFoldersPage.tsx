import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { FolderBrowser } from './FolderBrowser';
import { translate } from './i18n';
import { formatSize } from './library';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

export interface RootFolder {
  id: number;
  path: string;
  accessible?: boolean;
  freeSpace?: number;
  unmappedFolders?: { name: string; path: string }[];
}

function InstanceFolders({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const { data, failed, reload } = useApi<RootFolder[]>(`${base}/rootfolder`, ['rootfolder']);
  const [path, setPath] = useState('');
  const [browsing, setBrowsing] = useState(false);
  const { run, message } = useActions();

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await request(`${base}/rootfolder`, { path });
      setPath('');
      await reload();
    });
  };
  const remove = (folder: RootFolder) => {
    if (!window.confirm(translate('confirmRemoveFolder', { path: folder.path }))) return;
    void run(async () => {
      await request(`${base}/rootfolder/${folder.id}`, undefined, 'DELETE');
      await reload();
    });
  };

  return (
    <section aria-label={instance.name}>
      <h2>{instance.name}</h2>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      <ul className={styles.list}>
        {data?.map((folder) => (
          <li key={folder.id}>
            {folder.path} ·{' '}
            {folder.accessible === false
              ? `✗ ${translate('notAccessible')}`
              : translate('freeSpace', { size: formatSize(folder.freeSpace ?? 0) })}{' '}
            <Link
              to={`/import/${instance.id}/${folder.id}`}
              aria-label={translate('importFolder', { path: folder.path })}
            >
              {translate('importLibrary')}
            </Link>{' '}
            <button
              type="button"
              aria-label={translate('removeFolder', { path: folder.path })}
              onClick={() => remove(folder)}
            >
              {translate('remove')}
            </button>
          </li>
        ))}
      </ul>
      <form className={styles.actions} onSubmit={add}>
        <input
          aria-label={translate('folderPath')}
          placeholder={translate('folderPath')}
          required
          value={path}
          onChange={(event) => setPath(event.target.value)}
        />
        <button type="button" aria-expanded={browsing} onClick={() => setBrowsing(!browsing)}>
          {translate('browse')}
        </button>
        <button type="submit">{translate('addRootFolder')}</button>
      </form>
      {browsing && <FolderBrowser base={base} onChoose={setPath} />}
      {message}
    </section>
  );
}

export function RootFoldersPage({ instances }: { instances: Health[] | undefined }) {
  const holders = instances?.filter((instance) => instance.type !== 'prowlarr');
  return (
    <PageContent title={translate('rootFolders')}>
      {!holders && <p>{translate('loading')}</p>}
      {holders?.length === 0 && <p>{translate('noInstance')}</p>}
      {holders?.map((instance) => (
        <InstanceFolders key={instance.id} instance={instance} />
      ))}
    </PageContent>
  );
}
