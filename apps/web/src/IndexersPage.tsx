// The indexers of Prowlarr and what they do.
import { useState } from 'react';
import { NavLink, useParams } from 'react-router';

import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { IndexerList } from './IndexerList';
import { IndexerStats } from './IndexerStats';
import { InstanceSelect } from './InstanceSelect';
import { PageContent } from './PageContent';
import { ProwlarrHistory } from './ProwlarrHistory';
import { ProwlarrSearch } from './ProwlarrSearch';
import type { Health } from './useHealth';

const tabs: Record<string, { label: TranslationKey; page: (props: { base: string }) => unknown }> =
  {
    list: { label: 'tabIndexers', page: IndexerList },
    stats: { label: 'tabStats', page: IndexerStats },
    search: { label: 'tabSearch', page: ProwlarrSearch },
    history: { label: 'tabHistory', page: ProwlarrHistory },
  };

export function IndexersPage({ instances }: { instances: Health[] | undefined }) {
  const holders = instances?.filter((instance) => instance.type === 'prowlarr') ?? [];
  const tab = useParams().tab;
  const Tab = (tabs[tab ?? 'list'] ?? tabs.list!).page as typeof IndexerList;
  const [chosen, setChosen] = useState<string>();
  const instance = holders.find((candidate) => candidate.id === chosen) ?? holders[0];
  return (
    <PageContent title={translate('navIndexers')}>
      {!instances && <p>{translate('loading')}</p>}
      {instances && !instance && <p>{translate('noInstance')}</p>}
      {instance && (
        <>
          <nav className={styles.tabs} aria-label={translate('navIndexers')}>
            {Object.entries(tabs).map(([path, { label }]) => (
              <NavLink key={path} to={`/indexers/${path}`}>
                {translate(label)}
              </NavLink>
            ))}
          </nav>
          <div className={styles.actions}>
            <InstanceSelect instances={holders} value={instance.id} onChange={setChosen} />
          </div>
          {instance.apiVersion ? (
            <Tab key={instance.id} base={`instances/${instance.id}/api/${instance.apiVersion}`} />
          ) : (
            <p>{translate('titleUnavailable')}</p>
          )}
        </>
      )}
    </PageContent>
  );
}
