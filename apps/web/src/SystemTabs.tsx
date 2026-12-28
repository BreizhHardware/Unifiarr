// The system screens: what each instance runs, saved and logged.
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';

import { command, useActions } from './actions';
import { ApiError, request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { InstanceSelect } from './InstanceSelect';
import { formatSize } from './library';
import { Modal } from './Modal';
import { Pager } from './Pager';
import { useApi } from './useApi';
import type { Health } from './useHealth';

interface Tab {
  base: string;
}

const date = (value?: string) => (value ? new Date(value).toLocaleString() : '');

function Table({ columns, children }: { columns: TranslationKey[]; children: ReactNode }) {
  return (
    <div className={styles.scroll}>
      <table className={styles.table}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{translate(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

// What a list shows before it has something.
function Waiting({ data, failed }: { data: unknown; failed: boolean }) {
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  return data ? null : <p>{translate('loading')}</p>;
}

interface Task {
  id: number;
  name: string;
  taskName: string;
  interval: number;
  lastExecution?: string;
  nextExecution?: string;
}

interface Command {
  id: number;
  name: string;
  commandName?: string;
  status: string;
  queued?: string;
}

function Tasks({ base }: Tab) {
  const tasks = useApi<Task[]>(`${base}/system/task`, ['command']);
  const queue = useApi<Command[]>(`${base}/command`, ['command']);
  const { run, message } = useActions();
  return (
    <>
      {message}
      <Waiting {...tasks} />
      <Table
        columns={[
          'columnName',
          'columnInterval',
          'columnLastRun',
          'columnNextRun',
          'columnActions',
        ]}
      >
        {tasks.data?.map((task) => (
          <tr key={task.id}>
            <td>{task.name}</td>
            <td>{translate('minutes', { count: String(task.interval) })}</td>
            <td>{date(task.lastExecution)}</td>
            <td>{date(task.nextExecution)}</td>
            <td>
              <button
                type="button"
                aria-label={translate('runName', { name: task.name })}
                onClick={() =>
                  void run(async () => {
                    await command(base, task.taskName);
                    await queue.reload();
                  })
                }
              >
                {translate('runNow')}
              </button>
            </td>
          </tr>
        ))}
      </Table>
      <h2>{translate('taskQueue')}</h2>
      <Waiting {...queue} />
      <Table columns={['columnName', 'columnStatus', 'columnDate', 'columnActions']}>
        {queue.data?.map((entry) => (
          <tr key={entry.id}>
            <td>{entry.commandName ?? entry.name}</td>
            <td>{entry.status}</td>
            <td>{date(entry.queued)}</td>
            <td>
              {/* Only what has not started yet can be cancelled. */}
              {entry.status === 'queued' && (
                <button
                  type="button"
                  aria-label={translate('cancelName', { name: entry.commandName ?? entry.name })}
                  onClick={() =>
                    void run(async () => {
                      await request(`${base}/command/${entry.id}`, undefined, 'DELETE');
                      await queue.reload();
                    })
                  }
                >
                  {translate('cancel')}
                </button>
              )}
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

interface Backup {
  id: number;
  name: string;
  type: string;
  size?: number;
  time: string;
}

// Backups hold the keys and passwords of the instance: they stay on it, and
// none can be downloaded from here.
function Backups({ base }: Tab) {
  const backups = useApi<Backup[]>(`${base}/system/backup`, ['command']);
  const { run, message } = useActions();
  const [result, setResult] = useState('');

  const act = (question: string, action: () => Promise<unknown>) => {
    if (window.confirm(question)) void run(action);
  };

  async function upload(file: File) {
    if (!window.confirm(translate('confirmRestore', { name: file.name }))) return;
    const body = new FormData();
    body.append('restore', file);
    setResult(translate('loading'));
    try {
      const response = await fetch(`/api/${base}/system/backup/restore/upload`, {
        method: 'POST',
        body,
      });
      if (!response.ok) throw new ApiError('internal');
      setResult(translate('restoreStarted'));
    } catch {
      setResult(translate('actionFailed'));
    }
  }

  return (
    <>
      <div className={styles.actions}>
        <button type="button" onClick={() => void run(() => command(base, 'Backup'))}>
          {translate('backupNow')}
        </button>
        <label>
          {translate('restoreFile')}
          <input
            type="file"
            accept=".zip,.db,.xml"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
      </div>
      {message}
      <p aria-live="polite">{result}</p>
      <Waiting {...backups} />
      {backups.data?.length === 0 && <p>{translate('noBackup')}</p>}
      <Table columns={['columnName', 'columnType', 'columnSize', 'columnDate', 'columnActions']}>
        {backups.data?.map((backup) => (
          <tr key={backup.id}>
            <td>{backup.name}</td>
            <td>{backup.type}</td>
            <td>{formatSize(backup.size ?? 0)}</td>
            <td>{date(backup.time)}</td>
            <td>
              <button
                type="button"
                aria-label={translate('restoreName', { name: backup.name })}
                onClick={() =>
                  act(translate('confirmRestore', { name: backup.name }), () =>
                    request(`${base}/system/backup/restore/${backup.id}`, {}),
                  )
                }
              >
                {translate('restore')}
              </button>
              <button
                type="button"
                aria-label={translate('deleteName', { name: backup.name })}
                onClick={() =>
                  act(translate('confirmDeleteNamed', { name: backup.name }), async () => {
                    await request(`${base}/system/backup/${backup.id}`, undefined, 'DELETE');
                    await backups.reload();
                  })
                }
              >
                {translate('delete')}
              </button>
            </td>
          </tr>
        ))}
      </Table>
    </>
  );
}

interface Update {
  version: string;
  releaseDate: string;
  installed: boolean;
  installable: boolean;
  latest: boolean;
  changes?: { new?: string[]; fixed?: string[] };
}

function Updates({ base }: Tab) {
  const updates = useApi<Update[]>(`${base}/update`);
  const { run, message } = useActions();
  const install = (version: string) => {
    if (!window.confirm(translate('confirmInstall', { version }))) return;
    void run(() => command(base, 'ApplicationUpdate'));
  };
  return (
    <>
      {message}
      <Waiting {...updates} />
      <ul className={styles.list}>
        {updates.data?.map((update) => (
          <li key={update.version}>
            <h2>{update.version}</h2>
            <p>
              {date(update.releaseDate)}
              {update.installed && ` · ✓ ${translate('installed')}`}
            </p>
            <ul>
              {update.changes?.new?.map((change) => (
                <li key={change}>
                  {translate('changeNew')}: {change}
                </li>
              ))}
              {update.changes?.fixed?.map((change) => (
                <li key={change}>
                  {translate('changeFixed')}: {change}
                </li>
              ))}
            </ul>
            {update.installable && update.latest && !update.installed && (
              <button type="button" onClick={() => install(update.version)}>
                {translate('install')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

interface Events {
  totalRecords: number;
  records: {
    id: number;
    time: string;
    level: string;
    logger: string;
    message: string;
  }[];
}

const pageSize = 50;
const symbols: Record<string, string> = { error: '✗', fatal: '✗', warn: '⚠' };

function EventLog({ base }: Tab) {
  const [page, setPage] = useState(1);
  const [level, setLevel] = useState('');
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    sortKey: 'time',
    sortDirection: 'descending',
    ...(level && { level }),
  });
  const events = useApi<Events>(`${base}/log?${query}`);
  const { run, message } = useActions();
  return (
    <>
      <div className={styles.actions}>
        <label>
          {translate('columnLevel')}
          <select
            value={level}
            onChange={(event) => {
              setLevel(event.target.value);
              setPage(1);
            }}
          >
            <option value="">{translate('filterAll')}</option>
            {['info', 'warn', 'error'].map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void events.reload()}>
          {translate('refresh')}
        </button>
        <button
          type="button"
          onClick={() => {
            if (!window.confirm(translate('confirmClearEvents'))) return;
            void run(async () => {
              await command(base, 'ClearLog');
              await events.reload();
            });
          }}
        >
          {translate('clearEvents')}
        </button>
      </div>
      {message}
      <Waiting {...events} />
      <Table columns={['columnLevel', 'columnDate', 'columnComponent', 'columnMessage']}>
        {events.data?.records.map((entry) => (
          <tr key={entry.id}>
            <td>
              {symbols[entry.level] ?? 'ℹ'} {entry.level}
            </td>
            <td>{date(entry.time)}</td>
            <td>{entry.logger}</td>
            <td>{entry.message}</td>
          </tr>
        ))}
      </Table>
      <Pager
        page={page}
        total={events.data?.totalRecords ?? 0}
        pageSize={pageSize}
        onChange={setPage}
      />
    </>
  );
}

interface LogFile {
  id: number;
  filename: string;
  lastWriteTime: string;
}

// The content of a log file, which the server has cleared of secrets.
function LogViewer({ url, name, onClose }: { url: string; name: string; onClose: () => void }) {
  const [text, setText] = useState<string>();
  useEffect(() => {
    void fetch(url)
      .then(async (response) => {
        if (!response.ok) throw new ApiError('internal');
        setText(await response.text());
      })
      .catch(() => setText(translate('errorUnexpected')));
  }, [url]);
  return (
    <Modal wide title={name} onClose={onClose}>
      {text === undefined ? (
        <p>{translate('loading')}</p>
      ) : (
        <>
          <a href={`data:text/plain;charset=utf-8,${encodeURIComponent(text)}`} download={name}>
            {translate('download')}
          </a>
          <pre className={styles.scroll}>{text}</pre>
        </>
      )}
    </Modal>
  );
}

function LogFiles({ base, path, purge }: Tab & { path: string; purge: string }) {
  const files = useApi<LogFile[]>(`${base}/${path}`, ['command']);
  const { run, message } = useActions();
  const [shown, setShown] = useState<string>();
  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          onClick={() => {
            if (!window.confirm(translate('confirmDeleteLogs'))) return;
            void run(async () => {
              await command(base, purge);
              await files.reload();
            });
          }}
        >
          {translate('deleteLogs')}
        </button>
      </div>
      {message}
      <Waiting {...files} />
      <Table columns={['columnName', 'columnDate', 'columnActions']}>
        {files.data?.map((file) => (
          <tr key={file.id}>
            <td>{file.filename}</td>
            <td>{date(file.lastWriteTime)}</td>
            <td>
              <button
                type="button"
                aria-label={translate('viewName', { name: file.filename })}
                onClick={() => setShown(file.filename)}
              >
                {translate('view')}
              </button>
            </td>
          </tr>
        ))}
      </Table>
      {shown && (
        <LogViewer
          url={`/api/${base}/${path}/${encodeURIComponent(shown)}`}
          name={shown}
          onClose={() => setShown(undefined)}
        />
      )}
    </>
  );
}

const tabs: Record<string, ComponentType<Tab>> = {
  tasks: Tasks,
  backups: Backups,
  updates: Updates,
  events: EventLog,
  logs: ({ base }) => (
    <>
      <LogFiles base={base} path="log/file" purge="DeleteLogFiles" />
      <h2>{translate('updaterLogs')}</h2>
      <LogFiles base={base} path="log/file/update" purge="DeleteUpdateLogFiles" />
    </>
  ),
};

// One tab of the system section, for the instance the user picks.
export function SystemTab({ tab, instances }: { tab: string; instances: Health[] }) {
  const holders = instances.filter((instance) => instance.apiVersion);
  const [picked, setPicked] = useState<string>();
  const instance = holders.find((candidate) => candidate.id === picked) ?? holders[0];
  const Content = tabs[tab];
  if (!Content) return null;
  if (!instance) return <p>{translate('noInstance')}</p>;
  return (
    <>
      <InstanceSelect instances={holders} value={instance.id} onChange={setPicked} />
      <Content key={instance.id} base={`instances/${instance.id}/api/${instance.apiVersion}`} />
    </>
  );
}
