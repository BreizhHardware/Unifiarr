// The servers Unifiarr talks to: add, try, change and remove them.
import { useId, useState, type FormEvent } from 'react';

import { ApiError, request } from './api';
import styles from './CleanupPage.module.css';
import table from './DetailsPage.module.css';
import { isKey, translate, type TranslationKey } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';

const kinds = {
  sonarr: 'Sonarr',
  radarr: 'Radarr',
  prowlarr: 'Prowlarr',
  bazarr: 'Bazarr',
  jellyfin: 'Jellyfin',
  seerr: 'Seerr',
};

export interface Connection {
  id: string;
  type: keyof typeof kinds;
  name: string;
  url: string;
  sonarr?: string;
  radarr?: string;
  // Declared in the configuration file, where only it changes.
  file: boolean;
}

interface Tried {
  reachable: boolean;
  error: string;
  version: string;
}

const problem = (cause: unknown): TranslationKey => {
  const key = `serverError_${cause instanceof ApiError ? cause.code : ''}`;
  return isKey(key) ? (key as TranslationKey) : 'errorUnexpected';
};

interface EditorProps {
  connection?: Connection;
  // What a new server is at first.
  type?: Connection['type'];
  connections: Connection[];
  onClose: () => void;
  onSaved: () => void;
}

export function Editor(props: EditorProps) {
  const { connection, connections, onClose, onSaved } = props;
  const id = useId();
  const [type, setType] = useState(connection?.type ?? props.type ?? 'sonarr');
  const [error, setError] = useState<TranslationKey>();
  const [tried, setTried] = useState<Tried>();
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const test = (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'test';
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(undefined);
    setTried(undefined);
    try {
      if (test) {
        setTried(await request<Tried>('connections/test', { ...data, id: connection?.id }));
      } else {
        const path = connection ? `connections/${connection.id}` : 'connections';
        await request(path, data, connection && 'PUT');
        onSaved();
        return;
      }
    } catch (cause) {
      setError(problem(cause));
    }
    setBusy(false);
  }

  const field = (name: string, label: TranslationKey, input: React.ReactNode) => (
    <div className={styles.row}>
      <label className={styles.name} htmlFor={id + name}>
        {translate(label)}
      </label>
      <div className={styles.control}>{input}</div>
    </div>
  );
  const handled = (name: 'sonarr' | 'radarr') =>
    field(
      name,
      name === 'sonarr' ? 'serverHandlesSonarr' : 'serverHandlesRadarr',
      <select id={id + name} name={name} defaultValue={connection?.[name] ?? ''}>
        <option value="">{translate('none')}</option>
        {connections
          .filter((other) => other.type === name)
          .map((other) => (
            <option key={other.id} value={other.id}>
              {other.name}
            </option>
          ))}
      </select>,
    );

  return (
    <Modal title={connection ? connection.name : translate('serverAdd')} onClose={onClose} wide>
      <form onSubmit={(event) => void submit(event)}>
        {field(
          'type',
          'columnType',
          <select
            id={`${id}type`}
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value as Connection['type'])}
          >
            {Object.entries(kinds).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>,
        )}
        {field(
          'name',
          'columnName',
          <input id={`${id}name`} name="name" required defaultValue={connection?.name} />,
        )}
        {field(
          'url',
          'serverUrl',
          <input id={`${id}url`} name="url" type="url" required defaultValue={connection?.url} />,
        )}
        {field(
          'key',
          'serverApiKey',
          <>
            <input
              id={`${id}key`}
              name="apiKey"
              type="password"
              autoComplete="off"
              required={!connection}
            />
            {connection && <p className={styles.help}>{translate('serverKeepKey')}</p>}
          </>,
        )}
        {type === 'bazarr' && handled('sonarr')}
        {type === 'bazarr' && handled('radarr')}
        {error && <p role="alert">✗ {translate(error)}</p>}
        {tried && (
          <p role="status">
            {tried.reachable
              ? `✓ ${translate('serverReached', { version: tried.version })}`
              : `✗ ${translate(`serverTried_${tried.error}` as TranslationKey)}`}
          </p>
        )}
        <div className={styles.footer}>
          <button type="submit" value="save" disabled={busy}>
            {translate('save')}
          </button>
          <button type="submit" value="test" disabled={busy}>
            {translate('test')}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ServersPage({ onChange }: { onChange: () => void }) {
  const { data, failed, reload } = useApi<{ connections: Connection[] }>('connections');
  // null to add one.
  const [edited, setEdited] = useState<Connection | null>();
  const [error, setError] = useState<TranslationKey>();

  const changed = () => {
    setEdited(undefined);
    void reload();
    onChange();
  };

  async function remove(connection: Connection) {
    if (!window.confirm(translate('serverConfirmRemove', { name: connection.name }))) return;
    setError(undefined);
    try {
      await request(`connections/${connection.id}`, undefined, 'DELETE');
      changed();
    } catch (cause) {
      setError(problem(cause));
    }
  }

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  return (
    <>
      <div className={styles.footer}>
        <button type="button" onClick={() => setEdited(null)}>
          {translate('serverAdd')}
        </button>
      </div>
      {error && <p role="alert">✗ {translate(error)}</p>}
      <div className={table.scroll}>
        <table className={table.table}>
          <thead>
            <tr>
              <th>{translate('columnName')}</th>
              <th>{translate('columnType')}</th>
              <th>{translate('serverUrl')}</th>
              <th>{translate('columnActions')}</th>
            </tr>
          </thead>
          <tbody>
            {data.connections.map((connection) => (
              <tr key={connection.id}>
                <td>{connection.name}</td>
                <td>{kinds[connection.type]}</td>
                <td>{connection.url}</td>
                <td>
                  {connection.file ? (
                    translate('serverFromFile')
                  ) : (
                    <div className={styles.footer}>
                      <button type="button" onClick={() => setEdited(connection)}>
                        {translate('edit')}
                      </button>
                      <button type="button" onClick={() => void remove(connection)}>
                        {translate('delete')}
                      </button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {edited !== undefined && (
        <Editor
          connection={edited ?? undefined}
          connections={data.connections}
          onClose={() => setEdited(undefined)}
          onSaved={changed}
        />
      )}
    </>
  );
}
