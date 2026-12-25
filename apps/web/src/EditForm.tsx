// Changes a series or a movie, and moves its folder.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { availability, options, seriesTypes, type Named } from './AddOptions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { RootFolder } from './RootFoldersPage';
import { useApi } from './useApi';

export interface Editable {
  qualityProfileId?: number;
  tags?: number[];
  path?: string;
  seriesType?: string;
  seasonFolder?: boolean;
  minimumAvailability?: string;
}

interface Props {
  base: string;
  route: 'series' | 'movie';
  id: string;
  current: Editable;
  onSaved: () => Promise<void>;
}

function Fields({ base, route, id, current, onSaved }: Props) {
  const profiles = useApi<Named[]>(`${base}/qualityprofile`);
  const folders = useApi<RootFolder[]>(`${base}/rootfolder`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const { run, message } = useActions();

  if (profiles.failed || folders.failed || tags.failed) {
    return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  }
  if (!profiles.data || !folders.data || !tags.data) return <p>{translate('loading')}</p>;

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => form.get(name) as string;
    void run(async () => {
      let path = text('path');
      const root = text('rootFolder');
      if (root) {
        // The instance names the folder of a title after its own rules.
        const { folder } = await request<{ folder: string }>(`${base}/${route}/${id}/folder`);
        path = `${root.replace(/[/\\]$/, '')}/${folder}`;
      }
      const latest = await request<Editable>(`${base}/${route}/${id}`);
      await request(
        `${base}/${route}/${id}?moveFiles=${form.has('moveFiles')}`,
        {
          ...latest,
          qualityProfileId: Number(text('profile')),
          tags: form.getAll('tags').map(Number),
          path,
          ...(route === 'series'
            ? { seriesType: text('seriesType'), seasonFolder: form.has('seasonFolder') }
            : { minimumAvailability: text('availability') }),
        },
        'PUT',
      );
      await onSaved();
    });
  }

  return (
    <form className={styles.actions} aria-label={translate('edit')} onSubmit={save}>
      <label>
        {translate('qualityProfile')}
        <select name="profile" defaultValue={current.qualityProfileId}>
          {profiles.data.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      {route === 'series' ? (
        <>
          <label>
            {translate('seriesType')}
            <select name="seriesType" defaultValue={current.seriesType}>
              {options(seriesTypes)}
            </select>
          </label>
          <label>
            <input type="checkbox" name="seasonFolder" defaultChecked={current.seasonFolder} />
            {translate('seasonFolder')}
          </label>
        </>
      ) : (
        <label>
          {translate('minimumAvailability')}
          <select name="availability" defaultValue={current.minimumAvailability}>
            {options(availability)}
          </select>
        </label>
      )}
      {tags.data.length > 0 && (
        <label>
          {translate('tags')}
          <select name="tags" multiple defaultValue={current.tags?.map(String)}>
            {tags.data.map((tag) => (
              <option key={tag.id} value={tag.id}>
                {tag.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        {translate('folderPath')}
        <input name="path" required defaultValue={current.path} />
      </label>
      <label>
        {translate('moveToRootFolder')}
        <select name="rootFolder">
          <option value="">{translate('keepFolder')}</option>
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
      <button type="submit">{translate('save')}</button>
      {message}
    </form>
  );
}

export function EditForm(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <section className={styles.section}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {translate('edit')}
      </button>
      {open && <Fields {...props} />}
    </section>
  );
}
