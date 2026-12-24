import { useEffect, useState } from 'react';

import styles from './App.module.css';
import { translate, type TranslationKey } from './i18n';

export function App() {
  const [status, setStatus] = useState<TranslationKey>('serverChecking');

  useEffect(() => {
    fetch('/api/health')
      .then((response) => setStatus(response.ok ? 'serverOnline' : 'serverOffline'))
      .catch(() => setStatus('serverOffline'));
  }, []);

  return (
    <main className={styles.main}>
      <h1>{translate('appName')}</h1>
      <p role="status">{translate(status)}</p>
    </main>
  );
}
