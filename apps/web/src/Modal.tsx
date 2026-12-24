import { useEffect, useId, useRef, type ReactNode } from 'react';

import { translate } from './i18n';
import styles from './StatusPage.module.css';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
}

// The native dialog traps the focus and closes on Escape.
export function Modal({ title, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog ref={dialog} className={styles.modal} aria-labelledby={heading} onClose={onClose}>
      <h2 id={heading}>{title}</h2>
      {children}
      <form method="dialog">
        <button type="submit">{translate('close')}</button>
      </form>
    </dialog>
  );
}
