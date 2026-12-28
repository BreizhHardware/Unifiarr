// Asks how to remove downloads from the queue, then removes them.
import type { FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { Modal } from './Modal';
import {
  isPending,
  name,
  removalQuery,
  type BlocklistMethod,
  type QueueItem,
  type RemovalMethod,
} from './queue';

interface Props {
  base: string;
  apiVersion: string;
  items: QueueItem[];
  onRemoved: () => Promise<unknown>;
  onClose: () => void;
}

export function RemoveQueueItems({ base, apiVersion, items, onRemoved, onClose }: Props) {
  const { run, message } = useActions();
  // Releases held back are not in a download client yet.
  const pending = items.every(isPending);
  const canIgnore = items.every((item) => item.series || item.movie);
  const canChangeCategory = items.every((item) => item.downloadClientHasPostImportCategory);

  function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = removalQuery(
      apiVersion,
      (form.get('removal') ?? 'ignore') as RemovalMethod,
      form.get('blocklist') as BlocklistMethod,
    );
    void run(async () => {
      await (items.length === 1
        ? request(`${base}/queue/${items[0]!.id}?${query}`, undefined, 'DELETE')
        : request(`${base}/queue/bulk?${query}`, { ids: items.map((item) => item.id) }, 'DELETE'));
      await onRemoved();
      onClose();
    });
  }

  return (
    <Modal title={translate('removeFromQueue')} onClose={onClose}>
      <form className={styles.list} aria-label={translate('removeFromQueue')} onSubmit={remove}>
        <p>
          ⚠{' '}
          {items.length === 1
            ? translate('confirmRemoveDownload', { title: name(items[0]!) })
            : translate('confirmRemoveDownloads', { count: String(items.length) })}
        </p>
        {!pending && (
          <>
            <label>
              {translate('removalMethod')}{' '}
              {/* Nothing is deleted unless it is chosen, when something else can be done. */}
              <select
                name="removal"
                defaultValue={
                  canIgnore ? 'ignore' : canChangeCategory ? 'changeCategory' : 'removeFromClient'
                }
              >
                {canIgnore && <option value="ignore">{translate('removalIgnore')}</option>}
                {canChangeCategory && (
                  <option value="changeCategory">{translate('removalChangeCategory')}</option>
                )}
                <option value="removeFromClient">{translate('removalFromClient')}</option>
              </select>
            </label>
            <p>{translate('removalWarning')}</p>
          </>
        )}
        <label>
          {translate('blocklistRelease')}{' '}
          <select name="blocklist">
            <option value="doNotBlocklist">{translate('blocklistNot')}</option>
            <option value="blocklistAndSearch">{translate('blocklistAndSearch')}</option>
            <option value="blocklistOnly">{translate('blocklistOnly')}</option>
          </select>
        </label>
        <p>
          <button type="submit">{translate('remove')}</button>
        </p>
        {message}
      </form>
    </Modal>
  );
}
