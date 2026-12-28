import { request } from './api';
import { useActions } from './actions';
import { useState } from 'react';
import { NavLink, useParams } from 'react-router';

import { translate, type TranslationKey } from './i18n';
import { Modal } from './Modal';
import { PageContent } from './PageContent';
import tabStyles from './DetailsPage.module.css';
import { SystemTab } from './SystemTabs';
import styles from './StatusPage.module.css';
import { formatSize } from './library';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const tabs = [
  ['status', 'instanceStatus'],
  ['tasks', 'tabTasks'],
  ['backups', 'tabBackups'],
  ['updates', 'tabUpdates'],
  ['events', 'tabEvents'],
  ['logs', 'tabLogs'],
] as const;

const types = { sonarr: 'Sonarr', radarr: 'Radarr', prowlarr: 'Prowlarr', bazarr: 'Bazarr' };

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

interface Status {
  appName: string;
  osName?: string;
  osVersion?: string;
  runtimeVersion?: string;
  databaseType?: string;
  appData?: string;
  startTime?: string;
}

interface Disk {
  path: string;
  freeSpace: number;
  totalSpace: number;
}

// The warnings that testing everything again may clear.
const testable: [string, string, TranslationKey][] = [
  ['Indexer', 'indexer', 'testAllIndexers'],
  ['DownloadClient', 'downloadclient', 'testAllDownloadClients'],
];

function TestAll({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const { run, message } = useActions();
  return (
    <>
      {testable
        .filter(([source]) => instance.issues.some((issue) => issue.source.startsWith(source)))
        .map(([, path, label]) => (
          <button
            key={path}
            type="button"
            onClick={() => void run(() => request(`${base}/${path}/testall`, undefined, 'POST'))}
          >
            {translate(label)}
          </button>
        ))}
      {message}
    </>
  );
}

// What the instance says about itself, and about its disks.
function About({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const about = useApi<Status>(`${base}/system/status`);
  // Prowlarr has no disks to tell about.
  const disks = useApi<Disk[]>(`${base}/${instance.type === 'prowlarr' ? 'health' : 'diskspace'}`);
  const status = about.data;
  return (
    <>
      {status && (
        <p>
          {[
            status.appName,
            `${status.osName ?? ''} ${status.osVersion ?? ''}`,
            status.runtimeVersion,
            status.databaseType,
            status.appData,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      <ul>
        {instance.type !== 'prowlarr' &&
          disks.data?.map((disk) => (
            <li key={disk.path}>
              {disk.path} ·{' '}
              {translate('freeOf', {
                free: formatSize(disk.freeSpace),
                total: formatSize(disk.totalSpace),
              })}
            </li>
          ))}
      </ul>
    </>
  );
}

// Restarts or stops the application itself.
function Power({ instance }: { instance: Health }) {
  const base = `instances/${instance.id}/api/${instance.apiVersion}`;
  const { run, message } = useActions();
  const ask = (path: string, question: TranslationKey) => {
    if (window.confirm(translate(question, { name: instance.name }))) {
      void run(() => request(`${base}/system/${path}`, {}));
    }
  };
  return (
    <p>
      <button type="button" onClick={() => ask('restart', 'confirmRestart')}>
        {translate('restart')}
      </button>{' '}
      <button type="button" onClick={() => ask('shutdown', 'confirmShutdown')}>
        {translate('shutdown')}
      </button>
      {message}
    </p>
  );
}

interface Props {
  instances: Health[] | undefined;
  failed: boolean;
  onRefresh: () => void;
}

export function StatusPage({ instances, failed, onRefresh }: Props) {
  const [selected, setSelected] = useState<string>();
  const detail = instances?.find((instance) => instance.id === selected);
  const tab = useParams().tab ?? 'status';
  const title = tabs.find(([name]) => name === tab)?.[1] ?? 'instanceStatus';
  const nav = (
    <nav className={tabStyles.tabs} aria-label={translate('navSystem')}>
      {tabs.map(([name, label]) => (
        <NavLink key={name} to={`/system/${name}`}>
          {translate(label)}
        </NavLink>
      ))}
    </nav>
  );
  const refresh = (
    <button type="button" onClick={onRefresh}>
      ⟳ {translate('refresh')}
    </button>
  );

  if (title !== 'instanceStatus') {
    return (
      <PageContent title={translate(title)}>
        {nav}
        <SystemTab tab={tab} instances={instances ?? []} />
      </PageContent>
    );
  }
  return (
    <PageContent title={translate('instanceStatus')} actions={refresh}>
      {nav}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!instances && !failed && <p>{translate('loading')}</p>}
      {instances?.length === 0 && <p>{translate('noInstance')}</p>}
      <ul className={styles.cards}>
        {instances?.map((instance) => (
          <li key={instance.id} className={styles.card} aria-label={instance.name}>
            <h2>{instance.name}</h2>
            <p>{types[instance.type]}</p>
            {state(instance)}
            {/* Bazarr sends no real-time messages. */}
            {instance.type !== 'bazarr' && (
              <p>{translate(instance.realtime ? 'realtimeOn' : 'realtimeOff')}</p>
            )}
            <button type="button" onClick={() => setSelected(instance.id)}>
              {translate('details')}
            </button>
          </li>
        ))}
      </ul>
      {detail && (
        <Modal title={detail.name} onClose={() => setSelected(undefined)}>
          {detail.reachable && detail.apiVersion && (
            <p>
              {translate('versionInfo', {
                version: detail.version ?? '',
                api: detail.apiVersion ?? '',
              })}
            </p>
          )}
          {detail.apiVersion && detail.reachable && <About instance={detail} />}
          {detail.issues.length === 0 && <p>{translate('noWarning')}</p>}
          <ul>
            {detail.issues.map((issue) => (
              <li key={issue.source + issue.message}>{issue.message}</li>
            ))}
          </ul>
          <TestAll instance={detail} />
          {detail.reachable && detail.apiVersion && detail.type !== 'bazarr' && (
            <Power instance={detail} />
          )}
        </Modal>
      )}
    </PageContent>
  );
}
