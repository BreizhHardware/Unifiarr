// The plain lists of the settings: what each entry holds, and where they live.
import type { TranslationKey } from './i18n';
import type { Health } from './useHealth';

export interface FieldSpec {
  name: string;
  label: TranslationKey;
  type: 'text' | 'number' | 'boolean' | 'list' | 'tags' | 'choice';
  choices?: string[];
}

export type Entry = { id?: number } & Record<string, unknown>;

export interface Resource {
  title: TranslationKey;
  path: string;
  // Where the list is read, when it is not where entries are written.
  list?: string;
  types: Health['type'][];
  fields: FieldSpec[];
  // What a new entry starts from.
  template: Entry;
  // Whether several entries can be deleted at once.
  bulk?: boolean;
  // Whether the application describes what a new entry starts from.
  schema?: boolean;
  // Whether entries have an order that can be changed.
  ordered?: boolean;
}

const text = (name: string, label: TranslationKey): FieldSpec => ({ name, label, type: 'text' });
const number = (name: string, label: TranslationKey): FieldSpec => ({
  name,
  label,
  type: 'number',
});
const flag = (name: string, label: TranslationKey): FieldSpec => ({ name, label, type: 'boolean' });
const tags: FieldSpec = { name: 'tags', label: 'tags', type: 'tags' };

const delay: Resource = {
  title: 'delayProfiles',
  path: 'delayprofile',
  types: ['sonarr', 'radarr'],
  ordered: true,
  fields: [
    flag('enableUsenet', 'enableUsenet'),
    flag('enableTorrent', 'enableTorrent'),
    {
      name: 'preferredProtocol',
      label: 'preferredProtocol',
      type: 'choice',
      choices: ['usenet', 'torrent'],
    },
    number('usenetDelay', 'usenetDelay'),
    number('torrentDelay', 'torrentDelay'),
    flag('bypassIfHighestQuality', 'bypassIfHighestQuality'),
    flag('bypassIfAboveCustomFormatScore', 'bypassIfAboveScore'),
    number('minimumCustomFormatScore', 'minFormatScore'),
    tags,
  ],
  template: {
    enableUsenet: true,
    enableTorrent: true,
    preferredProtocol: 'usenet',
    usenetDelay: 0,
    torrentDelay: 0,
    bypassIfHighestQuality: false,
    bypassIfAboveCustomFormatScore: false,
    minimumCustomFormatScore: 0,
    tags: [],
  },
};

const release: Resource = {
  title: 'releaseProfiles',
  path: 'releaseprofile',
  types: ['sonarr', 'radarr'],
  fields: [
    text('name', 'columnName'),
    flag('enabled', 'indexerEnabled'),
    { name: 'required', label: 'mustContain', type: 'list' },
    { name: 'ignored', label: 'mustNotContain', type: 'list' },
    tags,
  ],
  template: { name: '', enabled: true, required: [], ignored: [], tags: [] },
};

const mappings: Resource = {
  title: 'remotePathMappings',
  path: 'remotepathmapping',
  types: ['sonarr', 'radarr'],
  fields: [text('host', 'host'), text('remotePath', 'remotePath'), text('localPath', 'localPath')],
  template: { host: '', remotePath: '', localPath: '' },
};

const syncProfiles: Resource = {
  title: 'syncProfiles',
  path: 'appprofile',
  schema: true,
  types: ['prowlarr'],
  fields: [
    text('name', 'columnName'),
    flag('enableRss', 'enableRss'),
    flag('enableAutomaticSearch', 'enableAutomaticSearch'),
    flag('enableInteractiveSearch', 'enableInteractiveSearch'),
    number('minimumSeeders', 'minimumSeeders'),
  ],
  template: {
    name: '',
    enableRss: true,
    enableAutomaticSearch: true,
    enableInteractiveSearch: true,
    minimumSeeders: 1,
  },
};

// Sonarr v5 asks more of a release profile.
function releases(instance: Health): Resource {
  if (instance.apiVersion !== 'v5') return release;
  return {
    ...release,
    fields: [
      ...release.fields,
      flag('airDateRestriction', 'airDateRestriction'),
      number('airDateGracePeriod', 'airDateGracePeriod'),
      flag('allowSeasonPackWithoutAllEpisodesAired', 'allowEarlySeasonPack'),
      { name: 'excludedTags', label: 'excludedTags', type: 'tags' },
    ],
    template: {
      ...release.template,
      airDateRestriction: false,
      airDateGracePeriod: 0,
      allowSeasonPackWithoutAllEpisodesAired: false,
      excludedTags: [],
      indexerIds: [],
    },
  };
}

// Each application excludes its own titles from its lists, under its own route.
export function exclusions(instance: Health): Resource {
  const radarr = instance.type === 'radarr';
  const path = radarr ? 'exclusions' : 'importlistexclusion';
  return {
    title: 'exclusions',
    path,
    bulk: true,
    // Sonarr v5 pages the list itself.
    list: `${path}${instance.apiVersion === 'v5' ? '' : '/paged'}?page=1&pageSize=1000`,
    types: ['sonarr', 'radarr'],
    fields: radarr
      ? [
          text('movieTitle', 'columnName'),
          number('tmdbId', 'tmdbId'),
          number('movieYear', 'sortYear'),
        ]
      : [text('title', 'columnName'), number('tvdbId', 'tvdbId')],
    template: radarr ? { movieTitle: '', tmdbId: 0, movieYear: 0 } : { title: '', tvdbId: 0 },
  };
}

export const resourceTabs: Record<
  string,
  { title: TranslationKey; resources: (instance: Health) => Resource[] }
> = {
  delays: { title: 'delayProfiles', resources: () => [delay] },
  releases: { title: 'releaseProfiles', resources: (instance) => [releases(instance)] },
  paths: { title: 'remotePathMappings', resources: () => [mappings] },
  exclusions: { title: 'exclusions', resources: (instance) => [exclusions(instance)] },
  sync: { title: 'syncProfiles', resources: () => [syncProfiles] },
};
