import { useState } from 'react';

import { translate } from './i18n';
import { Modal } from './Modal';
import { PageContent } from './PageContent';
import styles from './StatusPage.module.css';
import type { Health } from './useHealth';

const types = { sonarr: 'Sonarr', radarr: 'Radarr', prowlarr: 'Prowlarr' };

// Every state has a symbol and a label: colour is never the only clue.
function state(instance: Health) {
  if (!instance.reachable) {
    const key = instance.error === 'unauthorized' ? 'stateWrongKey' : 'stateUnreachable';
    return <p className={styles.error}>{translate(key)}</p>;
  }
  if (instance.issues.length > 0) {
    const count = String(instance.issues.length);
    return <p className={styles.warning}>{translate('stateWarnings', { count })}</p>;
  }
  return <p className={styles.ok}>{translate('stateHealthy')}</p>;
}

interface Props {
  instances: Health[] | undefined;
  failed: boolean;
  onRefresh: () => void;
}

export function StatusPage({ instances, failed, onRefresh }: Props) {
  const [selected, setSelected] = useState<string>();
  const detail = instances?.find((instance) => instance.id === selected);
  const refresh = (
    <button type="button" onClick={onRefresh}>
      ⟳ {translate('refresh')}
    </button>
  );

  return (
    <PageContent title={translate('instanceStatus')} actions={refresh}>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!instances && !failed && <p>{translate('loading')}</p>}
      {instances?.length === 0 && <p>{translate('noInstance')}</p>}
      <ul className={styles.cards}>
        {instances?.map((instance) => (
          <li key={instance.id} className={styles.card} aria-label={instance.name}>
            <h2>{instance.name}</h2>
            <p>{types[instance.type]}</p>
            {state(instance)}
            <p>{translate(instance.realtime ? 'realtimeOn' : 'realtimeOff')}</p>
            <button type="button" onClick={() => setSelected(instance.id)}>
              {translate('details')}
            </button>
          </li>
        ))}
      </ul>
      {detail && (
        <Modal title={detail.name} onClose={() => setSelected(undefined)}>
          {detail.reachable && (
            <p>
              {translate('versionInfo', {
                version: detail.version ?? '',
                api: detail.apiVersion ?? '',
              })}
            </p>
          )}
          {detail.issues.length === 0 && <p>{translate('noWarning')}</p>}
          <ul>
            {detail.issues.map((issue) => (
              <li key={issue.source + issue.message}>{issue.message}</li>
            ))}
          </ul>
        </Modal>
      )}
    </PageContent>
  );
}
