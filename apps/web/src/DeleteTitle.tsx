// Deletes a series or a movie, after the confirmation the applications ask for.
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';

interface Props {
  base: string;
  route: 'series' | 'movie';
  id: string;
  title: string;
}

export function DeleteTitle({ base, route, id, title }: Props) {
  const [open, setOpen] = useState(false);
  const { run, message } = useActions();
  const navigate = useNavigate();

  function remove(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const query = new URLSearchParams({
      deleteFiles: String(form.has('deleteFiles')),
      // Sonarr and Radarr name the same option differently.
      [route === 'series' ? 'addImportListExclusion' : 'addImportExclusion']: String(
        form.has('exclude'),
      ),
    });
    void run(async () => {
      await request(`${base}/${route}/${id}?${query}`, undefined, 'DELETE');
      await navigate('/library');
    });
  }

  return (
    <section className={styles.section}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        {translate('delete')}
      </button>
      {open && (
        <form className={styles.actions} aria-label={translate('delete')} onSubmit={remove}>
          <p>⚠ {translate('confirmDeleteTitle', { title })}</p>
          <label>
            <input type="checkbox" name="deleteFiles" />
            {translate('deleteFiles')}
          </label>
          <label>
            <input type="checkbox" name="exclude" />
            {translate('addExclusion')}
          </label>
          <button type="submit">{translate('confirmDelete')}</button>
          <button type="button" onClick={() => setOpen(false)}>
            {translate('cancel')}
          </button>
          {message}
        </form>
      )}
    </section>
  );
}
