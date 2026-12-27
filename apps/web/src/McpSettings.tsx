// Turns the MCP server on, for assistants to read what Unifiarr shows.
import { useState } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './CleanupPage.module.css';
import { translate } from './i18n';
import { useApi } from './useApi';

const path = 'mcp';

export function McpSettings() {
  const { data, failed, reload } = useApi<{ enabled: boolean; access: string }>(path);
  const [token, setToken] = useState('');
  const { run, message } = useActions();

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const { enabled } = data;

  const enable = () => {
    if (enabled && !window.confirm(translate('mcpConfirmReplace'))) return;
    void run(async () => {
      const made = await request<{ token: string }>(path, undefined, 'POST');
      setToken(made.token);
      await reload();
    });
  };
  const disable = () => {
    if (!window.confirm(translate('mcpConfirmDisable'))) return;
    void run(async () => {
      await request(path, undefined, 'DELETE');
      setToken('');
      await reload();
    });
  };

  const allow = (access: string) => {
    if (access === 'delete' && !window.confirm(translate('mcpConfirmDelete'))) return;
    void run(async () => {
      await request(path, { access }, 'PUT');
      await reload();
    });
  };

  return (
    <div className={styles.column}>
      <section className={styles.card}>
        <h2>{translate('mcp')}</h2>
        <p className={styles.help}>{translate('mcpExplanation')}</p>
        <p>{translate(enabled ? 'mcpOn' : 'mcpOff')}</p>
        {token && (
          <>
            <p>
              <label>
                {translate('mcpAddress')} <input readOnly value={`${window.location.origin}/mcp`} />
              </label>
            </p>
            <p>
              <label>
                {translate('mcpToken')} <input readOnly value={token} />
              </label>
            </p>
            <p className={styles.help}>{translate('mcpTokenOnce')}</p>
          </>
        )}
        {enabled && (
          <p>
            <label>
              {translate('mcpAccess')}{' '}
              <select value={data.access} onChange={(event) => allow(event.target.value)}>
                <option value="read">{translate('mcpAccessRead')}</option>
                <option value="write">{translate('mcpAccessWrite')}</option>
                <option value="delete">{translate('mcpAccessDelete')}</option>
              </select>
            </label>
          </p>
        )}
        <div className={styles.footer}>
          <button type="button" onClick={enable}>
            {translate(enabled ? 'mcpNewToken' : 'mcpEnable')}
          </button>
          {enabled && (
            <button type="button" onClick={disable}>
              {translate('mcpDisable')}
            </button>
          )}
        </div>
        {message}
      </section>
    </div>
  );
}
