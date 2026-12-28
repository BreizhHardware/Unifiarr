// Corrects what an application knows about its files, and deletes several.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { formatSize } from './library';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Named {
  id: number;
  name: string;
}

interface File {
  id: number;
  relativePath: string;
  size: number;
  quality?: { quality?: Named; revision?: object };
  languages?: Named[];
  releaseGroup?: string;
}

// The qualities of a profile come alone or in groups.
interface QualityItem {
  quality?: Named;
  items: QualityItem[];
}

const flatten = (items: QualityItem[]): Named[] =>
  items.flatMap((item) => (item.quality ? [item.quality] : flatten(item.items)));

interface Props {
  base: string;
  route: 'series' | 'movie';
  id: string;
  onChanged: () => Promise<unknown>;
}

function Files({ base, route, id, onChanged }: Props) {
  const file = route === 'series' ? 'episodefile' : 'moviefile';
  const files = useApi<File[]>(`${base}/${file}?${route}Id=${id}`);
  const schema = useApi<{ items: QualityItem[] }>(`${base}/qualityprofile/schema`);
  const languages = useApi<Named[]>(`${base}/language`);
  const flags = useApi<Named[]>(`${base}/indexerflag`);
  const [chosen, setChosen] = useState<number[]>([]);
  const { run, message } = useActions();

  const all = [files, schema, languages, flags];
  if (all.some((read) => read.failed)) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!files.data || !schema.data || !languages.data || !flags.data) {
    return <p>{translate('loading')}</p>;
  }
  if (files.data.length === 0) return <p>{translate('noFile')}</p>;

  const qualities = flatten(schema.data.items);
  const selected = files.data.filter((entry) => chosen.includes(entry.id));
  const done = async () => {
    await Promise.all([files.reload(), onChanged()]);
  };

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quality = qualities.find((entry) => entry.id === Number(form.get('quality') || NaN));
    const spoken = form.getAll('languages').map(Number);
    const marks = form.getAll('flags').map(Number);
    const group = form.get('releaseGroup') as string;
    const edition = (form.get('edition') ?? '') as string;
    void run(async () => {
      // Only what was filled in changes; the rest is left as it is.
      const changes = selected.map((entry) => ({
        id: entry.id,
        ...(quality && { quality: { ...entry.quality, quality } }),
        ...(spoken.length > 0 && {
          languages: languages.data!.filter((language) => spoken.includes(language.id)),
        }),
        ...(marks.length > 0 && { indexerFlags: marks.reduce((sum, mark) => sum | mark, 0) }),
        ...(group && { releaseGroup: group }),
        ...(edition && { edition }),
      }));
      await request(`${base}/${file}/bulk`, changes, 'PUT');
      await done();
    });
  }

  const remove = () => {
    const question = translate('confirmDeleteFiles', { count: String(selected.length) });
    if (!window.confirm(question)) return;
    void run(async () => {
      const key = route === 'series' ? 'episodeFileIds' : 'movieFileIds';
      await request(`${base}/${file}/bulk`, { [key]: selected.map((entry) => entry.id) }, 'DELETE');
      setChosen([]);
      await done();
    });
  };

  const toggle = (value: number) =>
    setChosen((ids) =>
      ids.includes(value) ? ids.filter((other) => other !== value) : [...ids, value],
    );

  return (
    <>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th />
              <th>{translate('columnPath')}</th>
              <th>{translate('columnQuality')}</th>
              <th>{translate('columnLanguages')}</th>
              <th>{translate('columnReleaseGroup')}</th>
              <th>{translate('columnSize')}</th>
            </tr>
          </thead>
          <tbody>
            {files.data.map((entry) => (
              <tr key={entry.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={entry.relativePath}
                    checked={chosen.includes(entry.id)}
                    onChange={() => toggle(entry.id)}
                  />
                </td>
                <td>{entry.relativePath}</td>
                <td>{entry.quality?.quality?.name}</td>
                <td>{entry.languages?.map((language) => language.name).join(', ')}</td>
                <td>{entry.releaseGroup}</td>
                <td>{formatSize(entry.size)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form className={styles.actions} aria-label={translate('editSelected')} onSubmit={save}>
        <label>
          {translate('columnQuality')}
          <select name="quality">
            <option value="">{translate('noChange')}</option>
            {qualities.map((quality) => (
              <option key={quality.id} value={quality.id}>
                {quality.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('columnLanguages')}
          <select name="languages" multiple>
            {/* "Any" and "Original" describe a wish, not a file. */}
            {languages.data
              .filter((language) => language.id >= 0)
              .map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          {translate('columnReleaseGroup')}
          <input name="releaseGroup" />
        </label>
        {route === 'movie' && (
          <label>
            {translate('columnEdition')}
            <input name="edition" />
          </label>
        )}
        {flags.data.length > 0 && (
          <label>
            {translate('indexerFlags')}
            <select name="flags" multiple>
              {flags.data.map((flag) => (
                <option key={flag.id} value={flag.id}>
                  {flag.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="submit" disabled={selected.length === 0}>
          {translate('editSelectedCount', { count: String(selected.length) })}
        </button>
        <button type="button" disabled={selected.length === 0} onClick={remove}>
          {translate('deleteSelected')}
        </button>
        {message}
      </form>
    </>
  );
}

export function ManageFiles(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {translate('manageFiles')}
      </button>
      {open && (
        <Modal wide title={translate('manageFiles')} onClose={() => setOpen(false)}>
          <Files {...props} />
        </Modal>
      )}
    </>
  );
}
