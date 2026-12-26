// What one indexer can do, and what it did lately.
import styles from './DetailsPage.module.css';
import { eventName } from './prowlarrEvents';
import { translate } from './i18n';
import type { HistoryEntry, Indexer } from './indexers';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Props {
  base: string;
  indexer: Indexer;
  onClose: () => void;
}

export function IndexerInfo({ base, indexer, onClose }: Props) {
  const history = useApi<HistoryEntry[]>(
    `${base}/history/indexer?indexerId=${indexer.id}&limit=20`,
  );
  const capabilities = indexer.capabilities;
  const facts: [string, string | undefined][] = [
    [translate('description'), indexer.description],
    [translate('language'), indexer.language],
    [translate('columnProtocol'), indexer.protocol],
    [translate('privacy'), indexer.privacy],
    [translate('rawSearch'), capabilities?.supportsRawSearch ? '✓' : '✗'],
    [translate('typeSearch'), capabilities?.searchParams?.join(', ')],
    [translate('typeTv'), capabilities?.tvSearchParams?.join(', ')],
    [translate('typeFilm'), capabilities?.movieSearchParams?.join(', ')],
  ];
  return (
    <Modal wide title={indexer.name} onClose={onClose}>
      <dl className={styles.facts}>
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3>{translate('categories')}</h3>
      <ul>
        {capabilities?.categories?.map((category) => (
          <li key={category.id}>
            {category.id} {category.name}
            <ul>
              {category.subCategories?.map((child) => (
                <li key={child.id}>
                  {child.id} {child.name}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <h3>{translate('recentHistory')}</h3>
      {history.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      <ul>
        {history.data?.map((entry) => (
          <li key={entry.id}>
            {entry.successful ? '✓' : '✗'} {new Date(entry.date).toLocaleString()} ·{' '}
            {eventName(entry.eventType)} · {entry.data.query || entry.data.grabTitle}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
