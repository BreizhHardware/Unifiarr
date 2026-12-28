// The settings that connect an application to other services. They all share
// one shape: the applications describe their fields in a schema.
import type { TranslationKey } from './i18n';
import type { Field } from './indexers';
import type { Health } from './useHealth';

export interface Provider {
  id: number;
  name: string;
  implementationName?: string;
  tags?: number[];
  fields: Field[];
  presets?: Provider[];
  [setting: string]: unknown;
}

export interface Setting {
  name: string;
  label: TranslationKey;
  type: 'boolean' | 'number' | 'choice' | 'profile' | 'folder';
  values?: string[];
  // The flag of the provider that tells whether the setting applies to it.
  supports?: string;
  // Offered even when the schema leaves it out, having no value yet.
  always?: boolean;
  // Whether several providers can be given it at once.
  bulk?: boolean;
}

export interface Section {
  title: TranslationKey;
  path: string;
  // The path Sonarr v5 uses instead.
  v5?: string;
  types: Health['type'][];
  // Whether the applications change and delete several of them at once.
  bulk?: boolean;
  // The applications ship them all: none is added or deleted.
  fixed?: boolean;
  settings: Setting[];
}

const flag = (name: string, label: TranslationKey, bulk = false): Setting => ({
  name,
  label,
  type: 'boolean',
  bulk,
});

const trigger = (event: string, label: TranslationKey): Setting => ({
  name: `on${event}`,
  supports: `supportsOn${event}`,
  label,
  type: 'boolean',
});

const priority: Setting = { name: 'priority', label: 'columnPriority', type: 'number', bulk: true };

export const sections: Record<string, Section> = {
  downloadclients: {
    title: 'downloadClients',
    path: 'downloadclient',
    types: ['sonarr', 'radarr', 'prowlarr'],
    bulk: true,
    settings: [
      flag('enable', 'indexerEnabled', true),
      priority,
      flag('removeCompletedDownloads', 'removeCompleted', true),
      flag('removeFailedDownloads', 'removeFailed', true),
    ],
  },
  connections: {
    title: 'connections',
    path: 'notification',
    v5: 'connection',
    types: ['sonarr', 'radarr', 'prowlarr'],
    settings: [
      trigger('Grab', 'onGrab'),
      trigger('Download', 'onImport'),
      trigger('Upgrade', 'onUpgrade'),
      trigger('ImportComplete', 'onImportComplete'),
      trigger('Rename', 'onRename'),
      trigger('SeriesAdd', 'onSeriesAdd'),
      trigger('SeriesDelete', 'onSeriesDelete'),
      trigger('EpisodeFileDelete', 'onEpisodeFileDelete'),
      trigger('EpisodeFileDeleteForUpgrade', 'onEpisodeFileDeleteForUpgrade'),
      trigger('MovieAdded', 'onMovieAdded'),
      trigger('MovieDelete', 'onMovieDelete'),
      trigger('MovieFileDelete', 'onMovieFileDelete'),
      trigger('MovieFileDeleteForUpgrade', 'onMovieFileDeleteForUpgrade'),
      trigger('HealthIssue', 'onHealthIssue'),
      trigger('HealthRestored', 'onHealthRestored'),
      trigger('ApplicationUpdate', 'onApplicationUpdate'),
      trigger('ManualInteractionRequired', 'onManualInteraction'),
      flag('includeHealthWarnings', 'includeHealthWarnings'),
      flag('includeManualGrabs', 'includeManualGrabs'),
    ],
  },
  indexers: {
    title: 'navIndexers',
    path: 'indexer',
    types: ['sonarr', 'radarr'],
    bulk: true,
    settings: [
      flag('enableRss', 'enableRss', true),
      flag('enableAutomaticSearch', 'enableAutomaticSearch', true),
      flag('enableInteractiveSearch', 'enableInteractiveSearch', true),
      priority,
    ],
  },
  importlists: {
    title: 'importLists',
    path: 'importlist',
    types: ['sonarr', 'radarr'],
    bulk: true,
    settings: [
      flag('enabled', 'indexerEnabled', true),
      flag('enableAuto', 'automaticAdd', true),
      flag('enableAutomaticAdd', 'automaticAdd', true),
      flag('searchForMissingEpisodes', 'searchMissing'),
      flag('searchOnAdd', 'searchOnAdd'),
      flag('seasonFolder', 'seasonFolder'),
      {
        name: 'shouldMonitor',
        label: 'monitor',
        type: 'choice',
        values: [
          'all',
          'future',
          'missing',
          'existing',
          'firstSeason',
          'lastSeason',
          'pilot',
          'recent',
          'none',
        ],
      },
      {
        name: 'monitorNewItems',
        label: 'monitorNewSeasons',
        type: 'choice',
        values: ['all', 'none'],
      },
      {
        name: 'seriesType',
        label: 'seriesType',
        type: 'choice',
        values: ['standard', 'daily', 'anime'],
      },
      {
        name: 'monitor',
        label: 'monitor',
        type: 'choice',
        values: ['movieOnly', 'movieAndCollection', 'none'],
      },
      {
        name: 'minimumAvailability',
        label: 'minimumAvailability',
        type: 'choice',
        values: ['announced', 'inCinemas', 'released'],
      },
      {
        name: 'qualityProfileId',
        label: 'qualityProfile',
        type: 'profile',
        always: true,
        bulk: true,
      },
      { name: 'rootFolderPath', label: 'rootFolder', type: 'folder', always: true, bulk: true },
    ],
  },
  applications: {
    title: 'applications',
    path: 'applications',
    types: ['prowlarr'],
    bulk: true,
    settings: [
      {
        name: 'syncLevel',
        label: 'syncLevel',
        type: 'choice',
        values: ['disabled', 'addOnly', 'fullSync'],
        bulk: true,
      },
    ],
  },
  metadata: {
    title: 'metadata',
    path: 'metadata',
    types: ['sonarr', 'radarr'],
    fixed: true,
    settings: [flag('enable', 'indexerEnabled')],
  },
  proxies: { title: 'indexerProxies', path: 'indexerproxy', types: ['prowlarr'], settings: [] },
};

export const applies = (setting: Setting, provider: Provider) =>
  setting.supports
    ? provider[setting.supports] === true
    : setting.always === true || setting.name in provider;
