// Adds one search result to one instance.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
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

interface Lookup extends Record<string, unknown> {
  seasonTypes?: { type: string; name: string }[];
}

interface Named {
  id: number;
  name?: string;
  label?: string;
}

const seriesMonitor: [string, TranslationKey][] = [
  ['all', 'monitorAll'],
  ['future', 'monitorFuture'],
  ['missing', 'monitorMissing'],
  ['existing', 'monitorExisting'],
  ['firstSeason', 'monitorFirstSeason'],
  ['lastSeason', 'monitorLastSeason'],
  ['pilot', 'monitorPilot'],
  ['none', 'monitorNone'],
];
const movieMonitor: [string, TranslationKey][] = [
  ['movieOnly', 'monitorMovieOnly'],
  ['movieAndCollection', 'monitorMovieAndCollection'],
  ['none', 'monitorNone'],
];
const availability: [string, TranslationKey][] = [
  ['announced', 'availabilityAnnounced'],
  ['inCinemas', 'availabilityInCinemas'],
  ['released', 'availabilityReleased'],
];
const seriesTypes: [string, TranslationKey][] = [
  ['standard', 'typeStandard'],
  ['daily', 'typeDaily'],
  ['anime', 'typeAnime'],
];

function options(list: [string, TranslationKey][]) {
  return list.map(([value, label]) => (
    <option key={value} value={value}>
      {translate(label)}
    </option>
  ));
}

export function AddForm({ found, instance }: { found: Found; instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = found.type === 'series';
  const profiles = useApi<Named[]>(`${base}/qualityprofile`);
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
        ...result,
        qualityProfileId: Number(text('profile')),
        rootFolderPath: text('folder'),
        tags: form.getAll('tags').map(Number),
        ...(orders.length > 0 && { seasonType: text('seasonType') }),
        monitored: text('monitor') !== 'none',
        ...(series
          ? {
              seriesType: text('seriesType'),
              seasonFolder: form.has('seasonFolder'),
              addOptions: { monitor: text('monitor'), searchForMissingEpisodes: search },
            }
          : {
              minimumAvailability: text('availability'),
              addOptions: { monitor: text('monitor'), searchForMovie: search },
            }),
      });
      await navigate(`/${route}/${instance.id}/${added.id}`);
    });
    setBusy(false);
  }

  if (profiles.failed || folders.failed || lookup.failed || (lookup.data && !result)) {
    return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  }
  if (!profiles.data || !folders.data || !result) return <p>{translate('loading')}</p>;
  return (
    <form
      className={styles.actions}
      aria-label={translate('addTo', { name: instance.name })}
      onSubmit={(event) => void add(event)}
    >
      <label>
        {translate('qualityProfile')}
        <select name="profile">
          {profiles.data.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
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
      <label>
        {translate('monitor')}
        <select name="monitor">{options(series ? seriesMonitor : movieMonitor)}</select>
      </label>
      {series ? (
        <>
          <label>
            {translate('seriesType')}
            <select name="seriesType">{options(seriesTypes)}</select>
          </label>
          {orders.length > 0 && (
            <label>
              {translate('seasonOrder')}
              <select
                name="seasonType"
                defaultValue={orders.find((order) => order.type === 'official')?.type}
              >
                {orders.map((order) => (
                  <option key={order.type} value={order.type}>
                    {order.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <input type="checkbox" name="seasonFolder" defaultChecked />
            {translate('seasonFolder')}
          </label>
        </>
      ) : (
        <label>
          {translate('minimumAvailability')}
          <select name="availability" defaultValue="released">
            {options(availability)}
          </select>
        </label>
      )}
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
