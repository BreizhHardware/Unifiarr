// What an instance is doing, or has done.
import { useState } from 'react';
import { NavLink, useParams } from 'react-router';

import { BlocklistPage } from './BlocklistPage';
import styles from './DetailsPage.module.css';
import { HistoryPage } from './HistoryPage';
import { translate, type TranslationKey } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { PageContent } from './PageContent';
import { QueuePage } from './QueuePage';
import type { Health } from './useHealth';

const tabs: Record<string, { label: TranslationKey; page: typeof QueuePage }> = {
  queue: { label: 'tabQueue', page: QueuePage },
  history: { label: 'tabHistory', page: HistoryPage },
  blocklist: { label: 'tabBlocklist', page: BlocklistPage },
};

export function ActivityPage({ instances }: { instances: Health[] | undefined }) {
  const holders = instances?.filter((instance) => instance.type !== 'prowlarr') ?? [];
  const tab = useParams().tab ?? 'queue';
  const Tab = (tabs[tab] ?? tabs.queue!).page;
  const [chosen, setChosen] = useState<string>();
  const instance = holders.find((candidate) => candidate.id === chosen) ?? holders[0];
  return (
    <PageContent title={translate('navActivity')}>
      {!instances && <p>{translate('loading')}</p>}
      {instances && !instance && <p>{translate('noInstance')}</p>}
      {instance && (
        <>
          <div className={styles.actions}>
            {Object.entries(tabs).map(([path, { label }]) => (
              <NavLink key={path} to={`/activity/${path}`}>
                {translate(label)}
              </NavLink>
            ))}
            <InstanceSelect instances={holders} value={instance.id} onChange={setChosen} />
          </div>
          {/* An instance that cannot be reached has no known API version. */}
          {instance.apiVersion ? (
            <Tab key={instance.id} instance={instance} />
          ) : (
            <p>{translate('titleUnavailable')}</p>
          )}
        </>
      )}
    </PageContent>
  );
}
