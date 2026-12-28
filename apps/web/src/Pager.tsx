// Moves between the pages of a long list.
import styles from './DetailsPage.module.css';
import { translate } from './i18n';

interface Props {
  page: number;
  total: number;
  pageSize: number;
  onChange: (page: number) => void;
}

export function Pager({ page, total, pageSize, onChange }: Props) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages === 1 && page === 1) return null;
  return (
    <div className={styles.actions}>
      <button type="button" disabled={page === 1} onClick={() => onChange(page - 1)}>
        ‹ {translate('previous')}
      </button>
      <span>{translate('pageOf', { page: String(page), pages: String(pages) })}</span>
      <button type="button" disabled={page >= pages} onClick={() => onChange(page + 1)}>
        {translate('next')} ›
      </button>
    </div>
  );
}
