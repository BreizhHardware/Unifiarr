// The settings of the instances, one section at a time.
import { useEffect, useRef, useState } from 'react';
import { NavLink, useParams } from 'react-router';

import { BazarrSettings } from './BazarrSettings';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { McpSettings } from './McpSettings';
import { OptionTab, optionTabs } from './OptionTabs';
import { PageContent } from './PageContent';
import { ProviderList } from './ProviderList';
import { QualityDefinitions } from './QualityDefinitions';
import { QualityProfiles } from './QualityProfiles';
import { ResourceList } from './ResourceList';
import { resourceTabs } from './resources';
import { kinds, RuleList } from './RuleList';
import { sections, type Section } from './providers';
import { RootFolders } from './RootFoldersPage';
import { ServersPage } from './ServersPage';
import { TagList } from './TagList';
import { TrashGuides } from './TrashGuides';
import { holdsTitles, type Health } from './useHealth';

// The tabs that are neither providers nor options, and who has them.
const own: Record<string, TranslationKey> = {
  tags: 'tags',
  profiles: 'qualityProfiles',
  qualities: 'qualityDefinitions',
  formats: 'customFormats',
  autotagging: 'autoTagging',
  trash: 'trashGuides',
  subtitles: 'subtitles',
  ...Object.fromEntries(Object.entries(resourceTabs).map(([path, { title }]) => [path, title])),
};

const holds = (tab: string, instance: Health) => {
  if (tab === 'tags') return true;
  if (tab === 'subtitles') return instance.type === 'bazarr';
  if (tab === 'sync') return instance.type === 'prowlarr';
  return holdsTitles(instance);
};

function Content({ tab, instance, base }: { tab: string; instance: Health; base: string }) {
  const v5 = instance.apiVersion === 'v5';
  if (tab === 'tags') return <TagList base={base} />;
  if (tab === 'trash') return <TrashGuides instance={instance.id} />;
  if (tab === 'profiles')
    return <QualityProfiles base={base} radarr={instance.type === 'radarr'} />;
  if (tab === 'qualities') return <QualityDefinitions base={base} v5={v5} />;
  if (kinds[tab]) return <RuleList base={base} kind={kinds[tab]} />;
  return resourceTabs[tab]!.resources(instance).map((resource) => (
    <ResourceList key={resource.path} base={base} resource={resource} />
  ));
}

// The settings of one instance, shown for the instance the user picks.
function PerInstance(props: { instances: Health[]; section?: Section; tab: string }) {
  const { instances, section, tab } = props;
  const holders = instances.filter(
    (instance) =>
      // Bazarr has no API version, and only its own tab.
      (tab === 'subtitles' ? instance.reachable : instance.apiVersion) &&
      (section ? section.types.includes(instance.type) : !own[tab] || holds(tab, instance)),
  );
  const [picked, setPicked] = useState<string>();
  const instance = holders.find((candidate) => candidate.id === picked) ?? holders[0];
  if (!instance) return <p>{translate('noInstance')}</p>;
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  return (
    <>
      <InstanceSelect instances={holders} value={instance.id} onChange={setPicked} />
      {tab === 'subtitles' ? (
        <BazarrSettings key={instance.id} instance={instance.id} />
      ) : optionTabs[tab] ? (
        <OptionTab key={instance.id} tab={tab} instance={instance} />
      ) : section ? (
        <ProviderList
          key={instance.id}
          base={base}
          path={(instance.apiVersion === 'v5' && section.v5) || section.path}
          section={section}
        />
      ) : (
        <Content key={instance.id} tab={tab} instance={instance} base={base} />
      )}
    </>
  );
}

interface Props {
  instances: Health[] | undefined;
  onServersChange: () => void;
}

export function SettingsPage({ instances, onServersChange }: Props) {
  const name = useParams().section ?? '';
  const section = sections[name];
  const options = optionTabs[name];
  const servers = name === 'servers';
  // The tabs that are about Unifiarr itself, not about one instance.
  const general = name === 'mcp' ? <McpSettings /> : undefined;
  const whole = servers ? <ServersPage onChange={onServersChange} /> : general;
  const title: TranslationKey = servers
    ? 'servers'
    : general
      ? 'mcp'
      : (section?.title ?? options?.title ?? own[name] ?? 'rootFolders');
  const links: [string, TranslationKey][] = [
    ['', 'rootFolders'],
    ['servers', 'servers'],
    ['mcp', 'mcp'],
    ...Object.entries(sections).map(([path, { title }]): [string, TranslationKey] => [path, title]),
    ...Object.entries(own),
    ...Object.entries(optionTabs).map(([path, { title }]): [string, TranslationKey] => [
      path,
      title,
    ]),
  ];
  // On a phone the tabs are scrolled: the open one is brought into sight.
  const tabs = useRef<HTMLElement>(null);
  useEffect(() => {
    const open = tabs.current?.querySelector('[aria-current="page"]');
    open?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
  }, [name]);
  return (
    <PageContent title={translate(title)}>
      <nav ref={tabs} className={styles.tabs} aria-label={translate('navSettings')}>
        {links.map(([path, label]) => (
          <NavLink key={path} to={path ? `/settings/${path}` : '/settings'} end>
            {translate(label)}
          </NavLink>
        ))}
      </nav>
      {whole}
      {!whole && !instances && <p>{translate('loading')}</p>}
      {!whole &&
        instances &&
        (section || options || own[name] ? (
          <PerInstance key={name} instances={instances} section={section} tab={name} />
        ) : (
          <RootFolders instances={instances} />
        ))}
    </PageContent>
  );
}
