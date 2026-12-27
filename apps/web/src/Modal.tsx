import { useEffect, useId, useRef, type ReactNode } from 'react';

import { translate } from './i18n';
import styles from './StatusPage.module.css';

interface Props {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

// The native dialog traps the focus and closes on Escape.
export function Modal({ title, onClose, children, wide }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={wide ? `${styles.modal} ${styles.wide}` : styles.modal}
      aria-labelledby={heading}
      // A dialog opened from this one closes on its own.
      onClose={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <h2 id={heading}>{title}</h2>
      {children}
      <form method="dialog">
        <button type="submit">{translate('close')}</button>
      </form>
    </dialog>
  );
}
