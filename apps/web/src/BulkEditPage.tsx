// Changes many titles of one instance at once, as the selection mode of the
// applications does.
import { useState, type FormEvent } from 'react';

import { command, useActions } from './actions';
import { availability, options, seriesTypes, type Named } from './AddOptions';
import { request } from './api';
import forms from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { monitoring } from './library';
import { PageContent } from './PageContent';
import type { RootFolder } from './RootFoldersPage';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Entry {
  id: number;
  title: string;
  sortTitle: string;
  year: number;
  monitored: boolean;
  qualityProfileId?: number;
  path?: string;
}

const passes: [string, TranslationKey][] = [
  ['all', 'monitorAll'],
  ['future', 'monitorFuture'],
  ['missing', 'monitorMissing'],
  ['existing', 'monitorExisting'],
  ['firstSeason', 'monitorFirstSeason'],
  ['lastSeason', 'monitorLastSeason'],
  ['pilot', 'monitorPilot'],
  ['none', 'monitorNone'],
];
const tagChanges: [string, TranslationKey][] = [
  ['add', 'tagsAdd'],
  ['remove', 'tagsRemove'],
  ['replace', 'tagsReplace'],
];

const unchanged = <option value="">{translate('noChange')}</option>;
const yesNo = (
  <>
    {unchanged}
    <option value="true">{translate('yes')}</option>
    <option value="false">{translate('no')}</option>
  </>
);

function Titles({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const series = instance.type === 'sonarr';
  const resource = series ? 'series' : 'movie';
  const key = series ? 'seriesIds' : 'movieIds';
  const titles = useApi<Entry[]>(`${base}/${resource}`, [resource]);
  const profiles = useApi<Named[]>(`${base}/qualityprofile`);
  const folders = useApi<RootFolder[]>(`${base}/rootfolder`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const [chosen, setChosen] = useState<number[]>([]);
  const { run, message } = useActions();

  const reads = [titles, profiles, folders, tags];
  if (reads.some((read) => read.failed)) {
    return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  }
  if (!titles.data || !profiles.data || !folders.data || !tags.data) {
    return <p>{translate('loading')}</p>;
  }

  const list = [...titles.data].sort((a, b) => a.sortTitle.localeCompare(b.sortTitle));
  const ids = list.filter((entry) => chosen.includes(entry.id)).map((entry) => entry.id);
  const none = ids.length === 0;
  const count = { count: String(ids.length) };
  const profile = (id?: number) => profiles.data!.find((entry) => entry.id === id)?.name;
  const toggle = (id: number) =>
    setChosen((current) =>
      current.includes(id) ? current.filter((other) => other !== id) : [...current, id],
    );

  function edit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => (form.get(name) ?? '') as string;
    const picked = form.getAll('tags').map(Number);
    const applyTags = text('applyTags');
    const values = {
      ...(text('monitored') && { monitored: text('monitored') === 'true' }),
      ...(text('profile') && { qualityProfileId: Number(text('profile')) }),
      ...(text('availability') && { minimumAvailability: text('availability') }),
      ...(text('seriesType') && { seriesType: text('seriesType') }),
      ...(text('seasonFolder') && { seasonFolder: text('seasonFolder') === 'true' }),
      ...(text('rootFolder') && {
        rootFolderPath: text('rootFolder'),
        moveFiles: form.has('moveFiles'),
      }),
      // Replacing with no tag removes them all.
      ...((picked.length > 0 || applyTags === 'replace') && { tags: picked, applyTags }),
    };
    void run(async () => {
      await request(`${base}/${resource}/editor`, { [key]: ids, ...values }, 'PUT');
      await titles.reload();
    });
  }

  function monitorSeasons(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const monitor = new FormData(event.currentTarget).get('monitor') as string;
    void run(async () => {
      await request(`${base}/seasonpass`, {
        series: ids.map((id) => ({ id })),
        monitoringOptions: { monitor },
      });
      await titles.reload();
    });
  }

  function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const deleteFiles = form.has('deleteFiles');
    const question = deleteFiles ? 'confirmDeleteWithFiles' : 'confirmDeleteTitles';
    if (!window.confirm(translate(question, count))) return;
    void run(async () => {
      await request(
        `${base}/${resource}/editor`,
        {
          [key]: ids,
          deleteFiles,
          // Sonarr and Radarr name the same option differently.
          [series ? 'addImportListExclusion' : 'addImportExclusion']: form.has('exclude'),
        },
        'DELETE',
      );
      setChosen([]);
      await titles.reload();
    });
  }

  const refresh = (values: object) =>
    void run(() => command(base, series ? 'RefreshSeries' : 'RefreshMovie', values));
  const rename = () => {
    if (!window.confirm(translate('confirmRename', count))) return;
    void run(() => command(base, series ? 'RenameSeries' : 'RenameMovie', { [key]: ids }));
  };

  return (
    <>
      <p className={forms.actions}>
        <button type="button" onClick={() => setChosen(list.map((entry) => entry.id))}>
          {translate('selectAll')}
        </button>
        <button type="button" disabled={none} onClick={() => setChosen([])}>
          {translate('selectNone')}
        </button>
        <button type="button" onClick={() => refresh({})}>
          {translate('updateAll')}
        </button>
        <button type="button" disabled={none} onClick={() => refresh({ [key]: ids })}>
          {translate('updateSelected')}
        </button>
        <button type="button" disabled={none} onClick={rename}>
          {translate('renameSelected')}
        </button>
      </p>
      {message}
      <p aria-live="polite">{translate('selectedCount', count)}</p>

      <form className={forms.actions} aria-label={translate('editSelected')} onSubmit={edit}>
        <label>
          {translate('columnMonitoring')}
          <select name="monitored">{yesNo}</select>
        </label>
        <label>
          {translate('qualityProfile')}
          <select name="profile">
            {unchanged}
            {profiles.data.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
        {series ? (
          <>
            <label>
              {translate('seriesType')}
              <select name="seriesType">
                {unchanged}
                {options(seriesTypes)}
              </select>
            </label>
            <label>
              {translate('seasonFolder')}
              <select name="seasonFolder">{yesNo}</select>
            </label>
          </>
        ) : (
          <label>
            {translate('minimumAvailability')}
            <select name="availability">
              {unchanged}
              {options(availability)}
            </select>
          </label>
        )}
        <label>
          {translate('moveToRootFolder')}
          <select name="rootFolder">
            {unchanged}
            {folders.data.map((folder) => (
              <option key={folder.id} value={folder.path}>
                {folder.path}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" name="moveFiles" />
          {translate('moveFiles')}
        </label>
        {tags.data.length > 0 && (
          <>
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
            <label>
              {translate('tagsChange')}
              <select name="applyTags">{options(tagChanges)}</select>
            </label>
          </>
        )}
        <button type="submit" disabled={none}>
          {translate('editSelectedCount', count)}
        </button>
      </form>

      {series && (
        <form
          className={forms.actions}
          aria-label={translate('seasonMonitoring')}
          onSubmit={monitorSeasons}
        >
          <label>
            {translate('seasonMonitoring')}
            <select name="monitor">{options(passes)}</select>
          </label>
          <button type="submit" disabled={none}>
            {translate('apply')}
          </button>
        </form>
      )}

      <form className={forms.actions} aria-label={translate('deleteSelected')} onSubmit={remove}>
        <label>
          <input type="checkbox" name="deleteFiles" />
          {translate('deleteFiles')}
        </label>
        <label>
          <input type="checkbox" name="exclude" />
          {translate('addExclusion')}
        </label>
        <button type="submit" disabled={none}>
          {translate('deleteSelected')}
        </button>
      </form>

      <div className={forms.scroll}>
        <table className={forms.table}>
          <thead>
            <tr>
              <th />
              <th>{translate('columnTitle')}</th>
              <th>{translate('sortYear')}</th>
              <th>{translate('columnMonitoring')}</th>
              <th>{translate('qualityProfile')}</th>
              <th>{translate('columnPath')}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={entry.title}
                    checked={chosen.includes(entry.id)}
                    onChange={() => toggle(entry.id)}
                  />
                </td>
                <td>{entry.title}</td>
                <td>{entry.year}</td>
                <td>{monitoring(entry.monitored)}</td>
                <td>{profile(entry.qualityProfileId)}</td>
                <td>{entry.path}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

export function BulkEditPage({ instances }: { instances: Health[] }) {
  const [chosen, setChosen] = useState('');
  const holders = instances.filter((instance) => instance.type !== 'prowlarr');
  const instance = holders.find((entry) => entry.id === chosen) ?? holders[0];
  return (
    <PageContent title={translate('bulkEdit')}>
      {instance && (
        <>
          <InstanceSelect instances={holders} value={instance.id} onChange={setChosen} />
          {instance.apiVersion ? (
            // Another instance starts with nothing selected.
            <Titles key={instance.id} instance={instance} />
          ) : (
            <p role="alert">✗ {translate('errorUnexpected')}</p>
          )}
        </>
      )}
    </PageContent>
  );
}
