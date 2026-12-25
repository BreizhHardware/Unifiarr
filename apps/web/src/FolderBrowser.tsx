// The folders of an instance, to choose one without typing its path.
import { useState } from 'react';

import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { useApi } from './useApi';

interface Listing {
  parent?: string;
  directories: { name: string; path: string }[];
}

interface Props {
  base: string;
  onChoose: (path: string) => void;
}

export function FolderBrowser({ base, onChoose }: Props) {
  const [path, setPath] = useState('/');
  const { data, failed } = useApi<Listing>(
    `${base}/filesystem?path=${encodeURIComponent(path)}&includeFiles=false`,
  );
  const open = (next: string) => {
    setPath(next);
    onChoose(next);
  };

  return (
    <div>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      <ul className={styles.actions} aria-label={translate('folders')}>
        {data?.parent !== undefined && (
          <li>
            <button type="button" onClick={() => open(data.parent || '/')}>
              ↑ {translate('parentFolder')}
            </button>
          </li>
        )}
        {data?.directories.map((directory) => (
          <li key={directory.path}>
            <button type="button" onClick={() => open(directory.path)}>
              {directory.name}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
