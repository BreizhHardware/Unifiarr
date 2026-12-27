// The settings of the instances, one section at a time.
import { useState } from 'react';
import { NavLink, useParams } from 'react-router';

import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { PageContent } from './PageContent';
import { ProviderList } from './ProviderList';
import { sections, type Section } from './providers';
import { RootFolders } from './RootFoldersPage';
import { TagList } from './TagList';
import type { Health } from './useHealth';

// The settings of one instance, shown for the instance the user picks.
function PerInstance({ instances, section }: { instances: Health[]; section?: Section }) {
  const holders = instances.filter(
    (instance) => instance.apiVersion && (section?.types.includes(instance.type) ?? true),
  );
  const [picked, setPicked] = useState<string>();
  const instance = holders.find((candidate) => candidate.id === picked) ?? holders[0];
  if (!instance) return <p>{translate('noInstance')}</p>;
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  return (
    <>
      <InstanceSelect instances={holders} value={instance.id} onChange={setPicked} />
      {section ? (
        <ProviderList
          key={instance.id}
          base={base}
          path={(instance.apiVersion === 'v5' && section.v5) || section.path}
          section={section}
        />
      ) : (
        <TagList key={instance.id} base={base} />
      )}
    </>
  );
}

export function SettingsPage({ instances }: { instances: Health[] | undefined }) {
  const name = useParams().section ?? '';
  const section = sections[name];
  const title: TranslationKey = section?.title ?? (name === 'tags' ? 'tags' : 'rootFolders');
  const links: [string, TranslationKey][] = [
    ['', 'rootFolders'],
    ...Object.entries(sections).map(([path, { title }]): [string, TranslationKey] => [path, title]),
    ['tags', 'tags'],
  ];
  return (
    <PageContent title={translate(title)}>
      <nav className={styles.tabs} aria-label={translate('navSettings')}>
        {links.map(([path, label]) => (
          <NavLink key={path} to={path ? `/settings/${path}` : '/settings'} end>
            {translate(label)}
          </NavLink>
        ))}
      </nav>
      {!instances && <p>{translate('loading')}</p>}
      {instances &&
        (section || name === 'tags' ? (
          <PerInstance key={name} instances={instances} section={section} />
        ) : (
          <RootFolders instances={instances} />
        ))}
    </PageContent>
  );
}
