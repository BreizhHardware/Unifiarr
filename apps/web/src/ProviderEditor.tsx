// Adds or changes one provider of a kind.
import { useRef, useState, type FormEvent } from 'react';

import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { reasons, type Named } from './indexers';
import { Modal } from './Modal';
import { ProviderField, read } from './ProviderField';
import { applies, type Provider, type Section } from './providers';
import { chosen, SettingInput } from './SettingInput';
import { useApi } from './useApi';

interface Props {
  base: string;
  path: string;
  section: Section;
  provider: Provider;
  onSaved: () => void;
  onClose: () => void;
}

export function ProviderEditor({ base, path, section, provider, onSaved, onClose }: Props) {
  const tags = useApi<Named[]>(`${base}/tag`);
  const [advanced, setAdvanced] = useState(false);
  const [result, setResult] = useState<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const settings = section.settings.filter((setting) => applies(setting, provider));

  function current(): Provider {
    const element = form.current!;
    const data = new FormData(element);
    return {
      ...provider,
      name: data.get('name') as string,
      tags: data.getAll('tags').map(Number),
      ...Object.fromEntries(settings.map((setting) => [setting.name, chosen(setting, data)])),
      fields: provider.fields.map((field) => ({
        ...field,
        value: read(field, data, element.elements.namedItem(field.name) as Element | null),
      })),
    };
  }

  async function send(target: string, method: string, done: () => void) {
    setResult([translate('loading')]);
    try {
      await request(`${base}/${target}`, current(), method);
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
    const target = provider.id ? `${path}/${provider.id}` : path;
    void send(target, provider.id ? 'PUT' : 'POST', onSaved);
  }

  return (
    <Modal wide title={provider.name || provider.implementationName!} onClose={onClose}>
      {!tags.data ? (
        <p>{translate('loading')}</p>
      ) : (
        <form ref={form} onSubmit={save}>
          <div className={styles.fields}>
            <label>
              {translate('columnName')}
              <input name="name" required defaultValue={provider.name} />
            </label>
            {settings.map((setting) => (
              <SettingInput
                key={setting.name}
                base={base}
                setting={setting}
                value={provider[setting.name]}
              />
            ))}
            <label>
              {translate('tags')}
              <select name="tags" multiple defaultValue={provider.tags?.map(String)}>
                {tags.data.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.label}
                  </option>
                ))}
              </select>
            </label>
            {provider.fields
              .filter((field) => field.type !== 'hidden' && (advanced || !field.advanced))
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
                void send(`${path}/test`, 'POST', () => setResult([translate('testPassed')]))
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
