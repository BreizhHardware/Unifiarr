// Which options each settings tab shows, for each application.
import type { TranslationKey } from './i18n';
import { NamingExamples, OptionsForm, ResetApiKey } from './OptionsForm';
import type { Health } from './useHealth';

interface Resource {
  // The name under config/, and under settings/ for Sonarr v5.
  path: string;
  v5?: string;
  title: TranslationKey;
  types: Health['type'][];
  // Only Sonarr v5 has it.
  onlyV5?: boolean;
  warning?: TranslationKey;
}

const media: Health['type'][] = ['sonarr', 'radarr'];
const all: Health['type'][] = ['sonarr', 'radarr', 'prowlarr'];

export const optionTabs: Record<string, { title: TranslationKey; resources: Resource[] }> = {
  media: {
    title: 'mediaManagement',
    resources: [
      { path: 'mediamanagement', title: 'mediaManagement', types: media },
      { path: 'naming', title: 'naming', types: media },
    ],
  },
  options: {
    title: 'options',
    resources: [
      { path: 'indexer', title: 'navIndexers', types: media },
      { path: 'downloadclient', title: 'downloadClients', types: media },
      { path: 'importlist', title: 'importLists', types: media },
      { path: 'metadata', title: 'metadata', types: media },
    ],
  },
  general: {
    title: 'general',
    resources: [
      { path: 'host', v5: 'general', title: 'general', types: all, warning: 'confirmGeneral' },
      { path: 'update', title: 'tabUpdates', types: ['sonarr'], onlyV5: true },
      { path: 'development', title: 'development', types: ['prowlarr'] },
    ],
  },
  interface: {
    title: 'userInterface',
    resources: [{ path: 'ui', title: 'userInterface', types: all }],
  },
};

export function OptionTab({ tab, instance }: { tab: string; instance: Health }) {
  const v5 = instance.apiVersion === 'v5';
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const shown = optionTabs[tab]!.resources.filter(
    (resource) =>
      resource.types.includes(instance.type) &&
      (v5 || !resource.onlyV5) &&
      // Metadata has options of its own only in Radarr and Sonarr v5.
      (resource.path !== 'metadata' || v5 || instance.type === 'radarr'),
  );
  return (
    <>
      {shown.map((resource) => {
        const path = v5 ? `settings/${resource.v5 ?? resource.path}` : `config/${resource.path}`;
        return (
          <div key={resource.path}>
            <OptionsForm
              base={base}
              path={path}
              title={resource.title}
              warning={resource.warning}
            />
            {resource.path === 'naming' && <NamingExamples base={base} path={path} />}
          </div>
        );
      })}
      {tab === 'general' && <ResetApiKey base={base} />}
    </>
  );
}
