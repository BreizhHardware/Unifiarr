import type { ReactNode } from 'react';

import styles from './Layout.module.css';

interface Props {
  title: string;
  // Buttons of the page toolbar.
  actions?: ReactNode;
  children: ReactNode;
}

export function PageContent({ title, actions, children }: Props) {
  return (
    <>
      <div className={styles.toolbar}>
        <h1>{title}</h1>
        {actions}
      </div>
      <div className={styles.page}>{children}</div>
    </>
  );
}
