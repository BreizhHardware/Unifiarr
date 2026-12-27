// Choosing what a new provider is made from, and changing several at once.
import type { FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { Named } from './indexers';
import { Modal } from './Modal';
import type { Provider, Section } from './providers';
import { chosen, SettingInput } from './SettingInput';
import { useApi } from './useApi';

export function AddProvider(props: {
  url: string;
  onChoose: (provider: Provider) => void;
  onClose: () => void;
}) {
  const { data, failed } = useApi<Provider[]>(`${props.url}/schema`);
  return (
    <Modal title={translate('add')} onClose={props.onClose}>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      <ul className={styles.list}>
        {data?.map((schema) => (
          <li key={schema.implementationName}>
            <button
              type="button"
              onClick={() => props.onChoose({ ...schema, id: 0, name: schema.implementationName! })}
            >
              {schema.implementationName}
            </button>
            {schema.presets?.map((preset) => (
              <button
                key={preset.name}
                type="button"
                aria-label={translate('choosePreset', { name: preset.name })}
                onClick={() => props.onChoose({ ...preset, id: 0 })}
              >
                {translate('preset')}: {preset.name}
              </button>
            ))}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function BulkProviders(props: {
  base: string;
  path: string;
  section: Section;
  // What the chosen providers hold, which tells the settings they have.
  sample: Provider;
  ids: number[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const tags = useApi<Named[]>(`${props.base}/tag`);
  const { run, message } = useActions();
  const settings = props.section.settings.filter(
    (setting) => setting.bulk && setting.name in props.sample,
  );

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const changes = settings.map((setting) => [setting.name, chosen(setting, data, true)]);
    void run(async () => {
      await request(
        `${props.base}/${props.path}/bulk`,
        {
          ids: props.ids,
          ...Object.fromEntries(changes),
          ...(data.get('applyTags') && {
            tags: data.getAll('tags').map(Number),
            applyTags: data.get('applyTags'),
          }),
        },
        'PUT',
      );
      props.onSaved();
    });
  }

  return (
    <Modal
      title={translate('indexerEditSelected', { count: String(props.ids.length) })}
      onClose={props.onClose}
    >
      <form onSubmit={save}>
        <div className={styles.fields}>
          {settings.map((setting) => (
            <SettingInput key={setting.name} base={props.base} setting={setting} optional />
          ))}
          <label>
            {translate('applyTags')}
            <select name="applyTags">
              <option value="">{translate('unchanged')}</option>
              <option value="add">{translate('tagsAdd')}</option>
              <option value="remove">{translate('tagsRemove')}</option>
              <option value="replace">{translate('tagsReplace')}</option>
            </select>
          </label>
          <label>
            {translate('tags')}
            <select name="tags" multiple>
              {tags.data?.map((tag) => (
                <option key={tag.id} value={tag.id}>
                  {tag.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <button type="submit">{translate('save')}</button>
        {message}
      </form>
    </Modal>
  );
}
