// Shows what renaming the files would do, then asks the application to do it.
import { useState, type FormEvent } from 'react';

import { command, useActions } from './actions';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Rename {
  episodeFileId?: number;
  movieFileId?: number;
  existingPath: string;
  newPath: string;
}

interface Props {
  base: string;
  route: 'series' | 'movie';
  id: string;
}

function Preview({ base, route, id }: Props) {
  const { data, failed } = useApi<Rename[]>(`${base}/rename?${route}Id=${id}`);
  const { run, message } = useActions();

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  if (data.length === 0) return <p>{translate('nothingToRename')}</p>;

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const files = new FormData(event.currentTarget).getAll('files').map(Number);
    if (files.length === 0) return;
    void run(() => command(base, 'RenameFiles', { [`${route}Id`]: Number(id), files }));
  }

  return (
    <form aria-label={translate('renameFiles')} onSubmit={rename}>
      <ul className={styles.list}>
        {data.map((entry) => (
          <li key={entry.existingPath}>
            <label>
              <input
                type="checkbox"
                name="files"
                value={entry.episodeFileId ?? entry.movieFileId}
                defaultChecked
              />{' '}
              {entry.existingPath} → <strong>{entry.newPath}</strong>
            </label>
          </li>
        ))}
      </ul>
      <button type="submit">{translate('rename')}</button>
      {message}
    </form>
  );
}

export function RenameFiles(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {translate('renameFiles')}
      </button>
      {open && (
        <Modal wide title={translate('renameFiles')} onClose={() => setOpen(false)}>
          <Preview {...props} />
        </Modal>
      )}
    </>
  );
}
