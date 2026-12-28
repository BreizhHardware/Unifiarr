// The keyboard shortcuts, and the warning before unsaved changes are lost.
import { useEffect, useState } from 'react';

import { translate } from './i18n';
import { Modal } from './Modal';

const typing = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, select, textarea') !== null;

// "?" lists the shortcuts, "/" goes to the search of the header.
export function useShortcuts() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function press(event: KeyboardEvent) {
      if (typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '?') setOpen(true);
      if (event.key === '/') {
        event.preventDefault();
        document.querySelector<HTMLInputElement>('[role="search"] input')?.focus();
      }
    }
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);

  return (
    open && (
      <Modal title={translate('shortcuts')} onClose={() => setOpen(false)}>
        <dl>
          <dt>
            <kbd>/</kbd>
          </dt>
          <dd>{translate('findTitle')}</dd>
          <dt>
            <kbd>?</kbd>
          </dt>
          <dd>{translate('shortcuts')}</dd>
          <dt>
            <kbd>Esc</kbd>
          </dt>
          <dd>{translate('close')}</dd>
        </dl>
      </Modal>
    )
  );
}

// Watches the forms marked with data-guard: leaving one that was changed and not
// saved, by a link or by closing the page, asks first.
export function useUnsavedGuard() {
  useEffect(() => {
    const changed = new Set<Element>();
    // A form that is no longer shown has nothing left to lose.
    const unsaved = () => [...changed].some((form) => form.isConnected);

    function input(event: Event) {
      const form = (event.target as Element).closest('form[data-guard]');
      if (form) changed.add(form);
    }
    function submit(event: Event) {
      changed.delete(event.target as Element);
    }
    function click(event: MouseEvent) {
      if (!(event.target as Element).closest('a[href]') || !unsaved()) return;
      if (window.confirm(translate('confirmLeave'))) changed.clear();
      else {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    function unload(event: BeforeUnloadEvent) {
      if (unsaved()) event.preventDefault();
    }

    document.addEventListener('input', input, true);
    document.addEventListener('submit', submit, true);
    document.addEventListener('click', click, true);
    window.addEventListener('beforeunload', unload);
    return () => {
      document.removeEventListener('input', input, true);
      document.removeEventListener('submit', submit, true);
      document.removeEventListener('click', click, true);
      window.removeEventListener('beforeunload', unload);
    };
  }, []);
}
