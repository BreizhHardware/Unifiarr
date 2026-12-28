// Adds one search result to one instance.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { useActions } from './actions';
import { AddOptions, newTitle, type Lookup, type Named } from './AddOptions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { RootFolder } from './RootFoldersPage';
import { useApi } from './useApi';
import type { Health } from './useHealth';

export interface Found {
  key: string;
  type: 'series' | 'movie';
  externalId: number;
  title: string;
  year: number;
  overview: string;
  poster?: string;
  copies: { instanceId: string; id: number }[];
}

export function AddForm({ found, instance }: { found: Found; instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = found.type === 'series';
  const folders = useApi<RootFolder[]>(`${base}/rootfolder`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const route = series ? 'series' : 'movie';
  const external = series ? 'tvdbId' : 'tmdbId';
  // The instance wants back what it answers to its own search.
  const term = `${series ? 'tvdb' : 'tmdb'}:${found.externalId}`;
  const lookup = useApi<Lookup[]>(`${base}/${route}/lookup?term=${encodeURIComponent(term)}`);
  const result = lookup.data?.find((value) => value[external] === found.externalId);
  // Sonarr v5 also asks which order of the seasons to follow.
  const orders = result?.seasonTypes ?? [];
  const navigate = useNavigate();
  const { run, message } = useActions();
  const [busy, setBusy] = useState(false);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => form.get(name) as string;
    setBusy(true);
    await run(async () => {
      const search = form.has('search');
      const added = await request<{ id: number }>(`${base}/${route}`, {
        ...newTitle(result!, form, series, search, instance),
        rootFolderPath: text('folder'),
        tags: form.getAll('tags').map(Number),
      });
      await navigate(`/${route}/${instance.id}/${added.id}`);
    });
    setBusy(false);
  }

  if (folders.failed || lookup.failed || (lookup.data && !result)) {
    return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  }
  if (!folders.data || !result) return <p>{translate('loading')}</p>;
  return (
    <form
      className={styles.actions}
      aria-label={translate('addTo', { name: instance.name })}
      onSubmit={(event) => void add(event)}
    >
      <label>
        {translate('rootFolder')}
        <select name="folder" required>
          {folders.data.map((folder) => (
            <option key={folder.id} value={folder.path}>
              {folder.path}
            </option>
          ))}
        </select>
      </label>
      <AddOptions base={base} series={series} orders={orders} />
      {!!tags.data?.length && (
        <label>
          {translate('tags')}
          <select name="tags" multiple>
            {tags.data.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <input type="checkbox" name="search" />
        {translate('searchOnAdd')}
      </label>
      {folders.data.length === 0 && <p role="alert">✗ {translate('noRootFolder')}</p>}
      <button type="submit" disabled={busy}>
        {translate('addTo', { name: instance.name })}
      </button>
      {message}
    </form>
  );
}
