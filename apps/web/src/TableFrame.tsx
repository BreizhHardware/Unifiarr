// A table whose first column holds the selection boxes.
import type { ReactNode } from 'react';

import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';

export function TableFrame(props: { columns: TranslationKey[]; children: ReactNode }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            <th />
            {props.columns.map((column) => (
              <th key={column}>{translate(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>{props.children}</tbody>
      </table>
    </div>
  );
}
