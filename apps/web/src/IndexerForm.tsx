// Adds or changes one indexer.
import { useRef, useState, type FormEvent } from 'react';

import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { reasons, type Field, type Indexer, type Named } from './indexers';
import { Modal } from './Modal';
import { ProviderField, read } from './ProviderField';
import { useApi } from './useApi';

interface Props {
  base: string;
  indexer: Indexer;
  onSaved: () => void;
  onClose: () => void;
}

export function IndexerForm({ base, indexer, onSaved, onClose }: Props) {
  const profiles = useApi<Named[]>(`${base}/appprofile`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const [advanced, setAdvanced] = useState(false);
  const [result, setResult] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);

  // The base address is chosen among those the definition knows.
  // Generic implementations know none: it is then typed.
  const urls = indexer.indexerUrls?.filter(Boolean) ?? [];
  const fields: Field[] = indexer.fields.map((field) =>
    field.name === 'baseUrl' && urls.length > 0
      ? { ...field, selectOptions: urls.map((url) => ({ value: url, name: url })) }
      : field,
  );

  function current(): Indexer {
    const element = form.current!;
    const data = new FormData(element);
    return {
      ...indexer,
      name: data.get('name') as string,
      enable: data.has('enable'),
      redirect: indexer.supportsRedirect ? data.has('redirect') : indexer.redirect,
      priority: Number(data.get('priority')),
      appProfileId: Number(data.get('appProfileId')),
      tags: data.getAll('tags').map(Number),
      fields: fields.map((field, index) => ({
        ...indexer.fields[index]!,
        value: read(field, data, element.elements.namedItem(field.name) as Element | null),
      })),
    };
  }

  async function send(path: string, method: string, done: () => void) {
    setResult([translate('loading')]);
    try {
      await request(`${base}/${path}`, current(), method);
      done();
    } catch (error) {
      const explained = reasons(error);
      setResult(
        explained.length > 0 ? explained.map((line) => `✗ ${line}`) : [translate('actionFailed')],
      );
    }
  }

  function save(event: FormEvent) {
    event.preventDefault();
    void send(
      indexer.id ? `indexer/${indexer.id}` : 'indexer',
      indexer.id ? 'PUT' : 'POST',
      onSaved,
    );
  }

  return (
    <Modal wide title={indexer.name || translate('addIndexer')} onClose={onClose}>
      {!profiles.data || !tags.data ? (
        <p>{translate('loading')}</p>
      ) : (
        <form ref={form} onSubmit={save}>
          <div className={styles.fields}>
            <label>
              {translate('columnName')}
              <input name="name" required defaultValue={indexer.name} />
            </label>
            <label>
              <input type="checkbox" name="enable" defaultChecked={indexer.enable} />
              {translate('indexerEnabled')}
            </label>
            {indexer.supportsRedirect && (
              <label>
                <input type="checkbox" name="redirect" defaultChecked={indexer.redirect} />
                {translate('redirect')}
              </label>
            )}
            <label>
              {translate('columnSyncProfile')}
              <select name="appProfileId" defaultValue={indexer.appProfileId}>
                {profiles.data.map((profile) => (
                  <option key={profile.id} value={profile.id}>
                    {profile.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {translate('columnPriority')}
              <input
                name="priority"
                type="number"
                min={1}
                max={50}
                defaultValue={indexer.priority}
              />
            </label>
            <label>
              {translate('tags')}
              <select name="tags" multiple defaultValue={indexer.tags.map(String)}>
                {tags.data.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.label}
                  </option>
                ))}
              </select>
            </label>
            {fields
              .filter((field) => advanced || !field.advanced)
              .map((field) => (
                <ProviderField key={field.name} field={field} />
              ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={advanced}
              onChange={(event) => setAdvanced(event.target.checked)}
            />
            {translate('showAdvanced')}
          </label>
          <div className={styles.actions}>
            <button type="submit">{translate('save')}</button>
            <button
              type="button"
              onClick={() =>
                void send('indexer/test', 'POST', () => setResult([translate('testPassed')]))
              }
            >
              {translate('test')}
            </button>
          </div>
          <div aria-live="polite">
            {result.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </form>
      )}
    </Modal>
  );
}
