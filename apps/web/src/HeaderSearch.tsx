// The search of the header, like Sonarr's: the titles of the library, then a
// search to add what is not there yet.
import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';

import { Icon } from './Icon';
import styles from './HeaderSearch.module.css';
import { translate } from './i18n';
import type { Library } from './library';
import { useApi } from './useApi';

const addPath = (term: string) => `/add?term=${encodeURIComponent(term)}`;

function matches(library: Library | undefined, term: string) {
  const wanted = term.toLowerCase();
  return (library?.titles ?? [])
    .filter((title) => title.title.toLowerCase().includes(wanted))
    .slice(0, 6)
    .map((title) => ({
      key: title.key,
      label: title.year > 0 ? `${title.title} (${title.year})` : title.title,
      path: `/${title.type}/${title.copies[0]!.instanceId}/${title.copies[0]!.id}`,
    }));
}

function Suggestions({ term, onChoose }: { term: string; onChoose: () => void }) {
  const { data } = useApi<Library>('unified/library');
  const found = matches(data, term);
  return (
    <div className={styles.suggestions}>
      {found.length > 0 && (
        <>
          <p>{translate('existingTitles')}</p>
          {found.map((title) => (
            <Link key={title.key} to={title.path} onClick={onChoose}>
              {title.label}
            </Link>
          ))}
        </>
      )}
      <p>{translate('addNewTitle')}</p>
      <Link to={addPath(term)} onClick={onChoose}>
        {translate('searchFor', { term })}
      </Link>
    </div>
  );
}

export function HeaderSearch() {
  const [value, setValue] = useState('');
  const navigate = useNavigate();
  const term = value.trim();
  const reset = () => setValue('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!term) return;
    void navigate(addPath(term));
    reset();
  }

  return (
    <form
      role="search"
      aria-label={translate('findTitle')}
      className={styles.search}
      onSubmit={submit}
      onKeyDown={(event) => {
        if (event.key === 'Escape') reset();
      }}
    >
      <Icon name="search" />
      <input
        type="search"
        aria-label={translate('findTitle')}
        placeholder={translate('findTitle')}
        autoComplete="off"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
      {term && <Suggestions term={term} onChoose={reset} />}
    </form>
  );
}
