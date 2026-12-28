// Chooses what a new indexer is made from.
import { useState } from 'react';

import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import type { Indexer } from './indexers';
import { Modal } from './Modal';
import { useApi } from './useApi';

// Prowlarr knows hundreds of definitions: only the first matches are listed.
const shown = 50;

interface Props {
  base: string;
  onChoose: (indexer: Indexer) => void;
  onClose: () => void;
}

export function AddIndexer({ base, onChoose, onClose }: Props) {
  const { data, failed } = useApi<Indexer[]>(`${base}/indexer/schema`);
  const [filter, setFilter] = useState('');
  const [protocol, setProtocol] = useState('');
  const [privacy, setPrivacy] = useState('');
  const found = (data ?? []).filter(
    (schema) =>
      `${schema.implementationName} ${schema.name}`.toLowerCase().includes(filter.toLowerCase()) &&
      (!protocol || schema.protocol === protocol) &&
      (!privacy || schema.privacy === privacy),
  );
  const choices = (
    label: 'columnProtocol' | 'privacy',
    values: string[],
    set: (v: string) => void,
  ) => (
    <label>
      {translate(label)}
      <select onChange={(event) => set(event.target.value)}>
        <option value="">{translate('filterAll')}</option>
        {values.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <Modal wide title={translate('addIndexer')} onClose={onClose}>
      <div className={styles.actions}>
        <label>
          {translate('filterName')}
          <input value={filter} onChange={(event) => setFilter(event.target.value)} />
        </label>
        {choices('columnProtocol', ['torrent', 'usenet'], setProtocol)}
        {choices('privacy', ['public', 'semiPrivate', 'private'], setPrivacy)}
      </div>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      <ul>
        {found.slice(0, shown).map((schema) => (
          <li key={`${schema.implementationName} ${schema.name}`}>
            <button
              type="button"
              onClick={() => onChoose({ ...schema, id: 0, name: schema.implementationName ?? '' })}
            >
              {schema.implementationName}
            </button>{' '}
            {schema.protocol} · {schema.privacy} · {schema.description}
            {schema.presets?.map((preset) => (
              <button
                key={preset.name}
                type="button"
                aria-label={translate('choosePreset', { name: preset.name })}
                onClick={() => onChoose({ ...preset, id: 0 })}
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
