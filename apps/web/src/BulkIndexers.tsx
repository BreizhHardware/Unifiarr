// Changes several indexers at once: what is left alone stays as it is.
import type { FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { Named } from './indexers';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Props {
  base: string;
  ids: number[];
  onSaved: () => void;
  onClose: () => void;
}

export function BulkIndexers({ base, ids, onSaved, onClose }: Props) {
  const profiles = useApi<Named[]>(`${base}/appprofile`);
  const tags = useApi<Named[]>(`${base}/tag`);
  const { run, message } = useActions();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const number = (name: string) => (data.get(name) ? Number(data.get(name)) : undefined);
    const enable = data.get('enable');
    const chosen = data.getAll('tags').map(Number);
    void run(async () => {
      await request(
        `${base}/indexer/bulk`,
        {
          ids,
          enable: enable ? enable === 'true' : undefined,
          appProfileId: number('appProfileId'),
          priority: number('priority'),
          ...(data.get('applyTags') && { tags: chosen, applyTags: data.get('applyTags') }),
        },
        'PUT',
      );
      onSaved();
    });
  }

  const unchanged = <option value="">{translate('unchanged')}</option>;
  return (
    <Modal
      title={translate('indexerEditSelected', { count: String(ids.length) })}
      onClose={onClose}
    >
      <form onSubmit={save}>
        <div className={styles.fields}>
          <label>
            {translate('indexerEnabled')}
            <select name="enable">
              {unchanged}
              <option value="true">{translate('indexerEnabled')}</option>
              <option value="false">{translate('indexerDisabled')}</option>
            </select>
          </label>
          <label>
            {translate('columnSyncProfile')}
            <select name="appProfileId">
              {unchanged}
              {profiles.data?.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {translate('columnPriority')}
            <input name="priority" type="number" min={1} max={50} />
          </label>
          <label>
            {translate('applyTags')}
            <select name="applyTags">
              {unchanged}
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
