// The tags of one instance and how much each is used.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { useApi } from './useApi';

interface Detail {
  id: number;
  label: string;
  // One list of identifiers for each kind of thing that holds the tag.
  [kind: string]: unknown;
}

const uses = (tag: Detail) =>
  Object.values(tag).reduce<number>(
    (total, value) => total + (Array.isArray(value) ? value.length : 0),
    0,
  );

export function TagList({ base }: { base: string }) {
  const tags = useApi<Detail[]>(`${base}/tag/detail`, ['tag']);
  const { run, message } = useActions();
  const [label, setLabel] = useState('');

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await request(`${base}/tag`, { label });
      setLabel('');
      await tags.reload();
    });
  };
  const remove = (tag: Detail) => {
    if (!window.confirm(translate('confirmDeleteNamed', { name: tag.label }))) return;
    void run(async () => {
      await request(`${base}/tag/${tag.id}`, undefined, 'DELETE');
      await tags.reload();
    });
  };

  return (
    <>
      <form className={styles.actions} onSubmit={add}>
        <input
          aria-label={translate('tagName')}
          placeholder={translate('tagName')}
          required
          value={label}
          onChange={(event) => setLabel(event.target.value)}
        />
        <button type="submit">{translate('add')}</button>
      </form>
      {message}
      {tags.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!tags.data && !tags.failed && <p>{translate('loading')}</p>}
      <ul className={styles.list}>
        {tags.data?.map((tag) => (
          <li key={tag.id}>
            {tag.label} · {translate('tagUses', { count: String(uses(tag)) })}{' '}
            <button
              type="button"
              aria-label={translate('deleteName', { name: tag.label })}
              onClick={() => remove(tag)}
            >
              {translate('delete')}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
