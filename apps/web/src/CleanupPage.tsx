// The cleanup of media nobody watches: its rules and a dry run of them.
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';

import { useActions } from './actions';
import { ApiError, request } from './api';
import layout from './CleanupPage.module.css';
import { isKey, translate, type TranslationKey } from './i18n';
import { formatSize } from './library';
import { PageContent } from './PageContent';
import styles from './DetailsPage.module.css';
import { useApi } from './useApi';
import { holdsTitles, type Health } from './useHealth';

interface Rules {
  enabled: boolean;
  instances: string[];
  watchedDays: number;
  unwatchedDays: number;
  seriesScope: 'season' | 'series';
  protectFavourites: boolean;
  excludedTags: string[];
  excludedCollections: string[];
  after: 'unmonitor' | 'exclude' | 'keep';
  maxPerRun: number;
  automatic: boolean;
  graceDays: number;
}

interface Candidate {
  instanceId: string;
  id: number;
  title: string;
  year?: number;
  season?: number;
  size: number;
  watched: boolean;
  since: string;
}

interface Deletion extends Omit<Candidate, 'id' | 'year'> {
  id: number;
  at: string;
  outcome: string;
}

interface Pending {
  instanceId: string;
  id: number;
  season?: number;
  title: string;
  size: number;
  due: string;
  kept: boolean;
}

interface Result {
  candidates: Candidate[];
  size: number;
  unmatched: number;
}

const names = (value: FormDataEntryValue | null) =>
  String(value)
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

// One setting: its name, its control, and what it does.
function Row(props: {
  name: TranslationKey;
  id?: string;
  help?: TranslationKey;
  children: ReactNode;
}) {
  const Name = props.id ? 'label' : 'span';
  return (
    <div className={layout.row}>
      <Name className={layout.name} htmlFor={props.id}>
        {translate(props.name)}
      </Name>
      <div className={layout.control}>
        {props.children}
        {props.help && <p className={layout.help}>{translate(props.help)}</p>}
      </div>
    </div>
  );
}

function RulesForm(props: { rules: Rules; instances: Health[]; onSaved: () => Promise<void> }) {
  const { rules } = props;
  const { run, message } = useActions();
  const id = useId();

  const save = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const next: Rules = {
      enabled: data.has('enabled'),
      instances: data.getAll('instances').map(String),
      watchedDays: Number(data.get('watchedDays')),
      unwatchedDays: Number(data.get('unwatchedDays')),
      seriesScope: data.get('seriesScope') as Rules['seriesScope'],
      protectFavourites: data.has('protectFavourites'),
      excludedTags: names(data.get('excludedTags')),
      excludedCollections: names(data.get('excludedCollections')),
      after: data.get('after') as Rules['after'],
      maxPerRun: Number(data.get('maxPerRun')),
      automatic: data.has('automatic'),
      graceDays: Number(data.get('graceDays')),
    };
    const starting = next.enabled && next.automatic && !(rules.enabled && rules.automatic);
    const question = translate('cleanupAutomaticConfirm', { days: String(next.graceDays) });
    if (starting && !window.confirm(question)) return;
    void run(async () => {
      await request('cleanup/rules', next, 'PUT');
      await props.onSaved();
    });
  };

  const number = (
    name: 'watchedDays' | 'unwatchedDays' | 'maxPerRun' | 'graceDays',
    label: TranslationKey,
    help: TranslationKey,
    min: number,
  ) => (
    <Row name={label} id={`${id}${name}`} help={help}>
      <input
        id={`${id}${name}`}
        type="number"
        name={name}
        min={min}
        required
        defaultValue={rules[name]}
      />
    </Row>
  );
  const check = (
    name: 'enabled' | 'protectFavourites' | 'automatic',
    title: TranslationKey,
    label: TranslationKey,
    help: TranslationKey,
  ) => (
    <Row name={title} help={help}>
      <label>
        <input type="checkbox" name={name} defaultChecked={rules[name]} />
        {translate(label)}
      </label>
    </Row>
  );
  const list = (name: 'excludedTags' | 'excludedCollections', label: TranslationKey) => (
    <Row name={label} id={`${id}${name}`} help="cleanupCommas">
      <input id={`${id}${name}`} name={name} defaultValue={rules[name].join(', ')} />
    </Row>
  );

  return (
    <form data-guard aria-label={translate('cleanupRules')} onSubmit={save}>
      <section className={layout.card}>
        <h2>{translate('cleanupGeneral')}</h2>
        {check('enabled', 'navCleanup', 'cleanupEnabled', 'cleanupEnabledHelp')}
        <Row name="cleanupInstances">
          <div className={layout.choices}>
            {props.instances.map((instance) => (
              <label key={instance.id}>
                <input
                  type="checkbox"
                  name="instances"
                  value={instance.id}
                  defaultChecked={rules.instances.includes(instance.id)}
                />
                {instance.name}
              </label>
            ))}
          </div>
        </Row>
      </section>
      <section className={layout.card}>
        <h2>{translate('cleanupDelete')}</h2>
        {number('watchedDays', 'cleanupWatchedDays', 'cleanupWatchedDaysHelp', 1)}
        {number('unwatchedDays', 'cleanupUnwatchedDays', 'cleanupUnwatchedDaysHelp', 0)}
        <Row name="cleanupSeriesScope" id={`${id}scope`} help="cleanupSeriesScopeHelp">
          <select id={`${id}scope`} name="seriesScope" defaultValue={rules.seriesScope}>
            <option value="season">{translate('cleanupBySeason')}</option>
            <option value="series">{translate('cleanupBySeries')}</option>
          </select>
        </Row>
        <Row name="cleanupAfter" id={`${id}after`} help="cleanupAfterHelp">
          <select id={`${id}after`} name="after" defaultValue={rules.after}>
            <option value="unmonitor">{translate('cleanupUnmonitor')}</option>
            <option value="exclude">{translate('cleanupExclude')}</option>
            <option value="keep">{translate('cleanupKeepMonitored')}</option>
          </select>
        </Row>
        {number('maxPerRun', 'cleanupMaxPerRun', 'cleanupMaxPerRunHelp', 1)}
      </section>
      <section className={layout.card}>
        <h2>{translate('cleanupKeep')}</h2>
        {check(
          'protectFavourites',
          'cleanupFavourites',
          'cleanupProtectFavourites',
          'cleanupFavouritesHelp',
        )}
        {list('excludedTags', 'cleanupExcludedTags')}
        {list('excludedCollections', 'cleanupExcludedCollections')}
      </section>
      <section className={layout.card}>
        <h2>{translate('cleanupAutomatic')}</h2>
        {check('automatic', 'cleanupAutomatic', 'cleanupAutomaticOn', 'cleanupAutomaticHelp')}
        {number('graceDays', 'cleanupGraceDays', 'cleanupGraceDaysHelp', 1)}
      </section>
      <div className={layout.footer}>
        <button type="submit">{translate('save')}</button>
        {message}
      </div>
    </form>
  );
}

// Where the upcoming deletions are announced. The address is never sent back.
function Notification() {
  const state = useApi<{ configured: boolean }>('cleanup/notification');
  const { run, message } = useActions();
  const [done, setDone] = useState<TranslationKey>();
  const id = useId();
  const save = (url: string, answer: TranslationKey) => {
    setDone(undefined);
    void run(async () => {
      await request('cleanup/notification', { url }, 'PUT');
      await state.reload();
      setDone(answer);
    });
  };
  const test = () => {
    setDone(undefined);
    void run(async () => {
      await request('cleanup/notification/test', {});
      setDone('cleanupWebhookSent');
    });
  };
  const configured = state.data?.configured;
  return (
    <form
      data-guard
      className={layout.card}
      aria-label={translate('cleanupNotifications')}
      onSubmit={(event) => {
        event.preventDefault();
        const form = event.currentTarget;
        save(String(new FormData(form).get('webhook')).trim(), 'cleanupWebhookSaved');
        form.reset();
      }}
    >
      <h2>{translate('cleanupNotifications')}</h2>
      <Row name="cleanupWebhook" id={id} help="cleanupWebhookHelp">
        <input id={id} name="webhook" type="password" autoComplete="off" required />
        {configured && <p>✓ {translate('cleanupWebhookSet')}</p>}
      </Row>
      <div className={layout.footer}>
        <button type="submit">{translate('save')}</button>
        {configured && (
          <>
            <button type="button" onClick={test}>
              {translate('cleanupWebhookTest')}
            </button>
            <button type="button" onClick={() => save('', 'cleanupWebhookRemoved')}>
              {translate('cleanupWebhookRemove')}
            </button>
          </>
        )}
        {done && <span aria-live="polite">{translate(done)}</span>}
        {message}
      </div>
    </form>
  );
}

// What the automatic mode lists, and what it was told to keep.
function Waiting({ instances }: { instances: Health[] }) {
  const list = useApi<Pending[]>('cleanup/pending');
  const { run, message } = useActions();
  const name = (id: string) => instances.find((instance) => instance.id === id)?.name ?? id;
  const keep = (found: Pending) =>
    void run(async () => {
      const { instanceId, id, season, kept } = found;
      await request('cleanup/pending', { instanceId, id, season, kept: !kept }, 'PUT');
      await list.reload();
    });
  const check = () =>
    void run(async () => {
      await request('cleanup/run', {});
      await list.reload();
    });
  return (
    <section className={layout.card} aria-label={translate('cleanupWaiting')}>
      <h2>{translate('cleanupWaiting')}</h2>
      <p>{translate('cleanupWaitingHelp')}</p>
      <button type="button" onClick={check}>
        {translate('cleanupCheckNow')}
      </button>
      {message}
      {list.data?.length === 0 && <p>{translate('cleanupNothingWaiting')}</p>}
      {list.data && list.data.length > 0 && (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{translate('columnTitle')}</th>
                <th>{translate('columnInstances')}</th>
                <th>{translate('sortSize')}</th>
                <th>{translate('cleanupDue')}</th>
                <th>{translate('columnActions')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((found) => {
                const label =
                  found.season === undefined
                    ? found.title
                    : `${found.title} · ${translate('season', { number: String(found.season) })}`;
                return (
                  <tr key={keyOf(found)}>
                    <td>{label}</td>
                    <td>{name(found.instanceId)}</td>
                    <td>{formatSize(found.size)}</td>
                    <td>
                      {found.kept
                        ? `♥ ${translate('cleanupKeptByYou')}`
                        : new Date(found.due).toLocaleDateString()}
                    </td>
                    <td>
                      <button
                        type="button"
                        aria-label={`${translate(found.kept ? 'cleanupAllow' : 'cleanupKeepTitle')} · ${label}`}
                        onClick={() => keep(found)}
                      >
                        {translate(found.kept ? 'cleanupAllow' : 'cleanupKeepTitle')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const reason = ({ watched, since }: { watched: boolean; since: string }) =>
  translate(watched ? 'cleanupLastPlayed' : 'cleanupNeverPlayed', {
    date: new Date(since).toLocaleDateString(),
  });

const keyOf = (found: { instanceId: string; id: number; season?: number }) =>
  `${found.instanceId} ${found.id} ${found.season ?? ''}`;

function DryRun({
  instances,
  max,
  requests,
}: {
  instances: Health[];
  max: number;
  requests: boolean;
}) {
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<TranslationKey>();
  const [running, setRunning] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<string>();
  const log = useApi<Deletion[]>('cleanup/log');

  async function preview() {
    setRunning(true);
    setResult(undefined);
    setError(undefined);
    setChosen([]);
    try {
      setResult(await request<Result>('cleanup/preview'));
    } catch (cause) {
      const key = `cleanupError_${cause instanceof ApiError ? cause.code : ''}`;
      setError(isKey(key) ? (key as TranslationKey) : 'errorUnexpected');
    }
    setRunning(false);
  }

  async function remove() {
    const items = result!.candidates.filter((found) => chosen.includes(keyOf(found)));
    const size = formatSize(items.reduce((sum, found) => sum + found.size, 0));
    const asked = translate('cleanupConfirm', { count: String(items.length), size });
    const question = requests ? `${asked} ${translate('cleanupConfirmRequests')}` : asked;
    if (!window.confirm(question)) return;
    setRunning(true);
    setError(undefined);
    setOutcome(undefined);
    try {
      const answer = await request<{ items: { outcome: string }[] }>('cleanup/delete', {
        items: items.map(({ instanceId, id, season }) => ({ instanceId, id, season })),
      });
      const done = answer.items.filter((item) => item.outcome === 'deleted').length;
      setOutcome(
        translate('cleanupDone', { done: String(done), count: String(answer.items.length) }),
      );
      setResult(undefined);
      await log.reload();
    } catch (cause) {
      const key = `cleanupError_${cause instanceof ApiError ? cause.code : ''}`;
      setError(isKey(key) ? (key as TranslationKey) : 'errorUnexpected');
    }
    setRunning(false);
  }

  const named = (found: { title: string; year?: number; season?: number }) =>
    [
      found.title + (found.year ? ` (${found.year})` : ''),
      found.season !== undefined && translate('season', { number: String(found.season) }),
    ]
      .filter(Boolean)
      .join(' · ');

  const name = (id: string) => instances.find((instance) => instance.id === id)?.name ?? id;
  return (
    <section className={layout.card} aria-label={translate('cleanupPreview')}>
      <h2>{translate('cleanupPreview')}</h2>
      <p>{translate('cleanupDryRun')}</p>
      <button type="button" disabled={running} onClick={() => void preview()}>
        {translate('cleanupRun')}
      </button>
      {running && <p>{translate('loading')}</p>}
      {error && <p role="alert">✗ {translate(error)}</p>}
      {outcome && <p aria-live="polite">{outcome}</p>}
      {result && (
        <>
          <p>
            {translate('cleanupTotal', {
              count: String(result.candidates.length),
              size: formatSize(result.size),
            })}
          </p>
          {result.unmatched > 0 && (
            <p>{translate('cleanupUnmatched', { count: String(result.unmatched) })}</p>
          )}
          {result.candidates.length > 0 && (
            <div className={styles.scroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{translate('cleanupChoose')}</th>
                    <th>{translate('columnTitle')}</th>
                    <th>{translate('columnInstances')}</th>
                    <th>{translate('sortSize')}</th>
                    <th>{translate('cleanupReason')}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.candidates.map((found) => {
                    const series = instances.find((i) => i.id === found.instanceId)?.type;
                    const page = series === 'sonarr' ? 'series' : 'movie';
                    return (
                      <tr key={keyOf(found)}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={translate('select', {
                              name: `${named(found)} · ${name(found.instanceId)}`,
                            })}
                            checked={chosen.includes(keyOf(found))}
                            onChange={(event) =>
                              setChosen(
                                event.target.checked
                                  ? [...chosen, keyOf(found)]
                                  : chosen.filter((key) => key !== keyOf(found)),
                              )
                            }
                          />
                        </td>
                        <td>
                          <Link to={`/${page}/${found.instanceId}/${found.id}`}>
                            {named(found)}
                          </Link>
                        </td>
                        <td>{name(found.instanceId)}</td>
                        <td>{formatSize(found.size)}</td>
                        <td>{reason(found)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {result.candidates.length > 0 && (
            <>
              <p>{translate('cleanupIrreversible', { max: String(max) })}</p>
              <button
                type="button"
                disabled={running || chosen.length === 0 || chosen.length > max}
                onClick={() => void remove()}
              >
                {translate('cleanupDeleteSelected', { count: String(chosen.length) })}
              </button>
            </>
          )}
        </>
      )}
      {log.data && log.data.length > 0 && (
        <>
          <h2>{translate('cleanupLog')}</h2>
          <div className={styles.scroll}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>{translate('cleanupDate')}</th>
                  <th>{translate('columnTitle')}</th>
                  <th>{translate('columnInstances')}</th>
                  <th>{translate('sortSize')}</th>
                  <th>{translate('cleanupReason')}</th>
                  <th>{translate('cleanupOutcome')}</th>
                </tr>
              </thead>
              <tbody>
                {log.data.map((entry) => (
                  <tr key={entry.id}>
                    <td>{new Date(entry.at).toLocaleString()}</td>
                    <td>{named(entry)}</td>
                    <td>{name(entry.instanceId)}</td>
                    <td>{formatSize(entry.size)}</td>
                    <td>{reason(entry)}</td>
                    <td>
                      {entry.outcome === 'deleted' ? '✓' : '✗'}{' '}
                      {translate(`cleanupOutcome_${entry.outcome}` as TranslationKey)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

export function CleanupPage({ instances }: { instances: Health[] | undefined }) {
  const settings = useApi<{ rules: Rules; mediaServers: number; requestServers: number }>(
    'cleanup/rules',
  );
  const holders = instances?.filter(holdsTitles) ?? [];
  return (
    <PageContent title={translate('navCleanup')}>
      {settings.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {(!settings.data || !instances) && !settings.failed && <p>{translate('loading')}</p>}
      {settings.data && instances && (
        <div className={layout.column}>
          {settings.data.mediaServers === 0 && <p>{translate('cleanupNoMediaServer')}</p>}
          <RulesForm rules={settings.data.rules} instances={holders} onSaved={settings.reload} />
          {settings.data.rules.enabled && settings.data.rules.automatic && (
            <>
              <Notification />
              <Waiting instances={holders} />
            </>
          )}
          {settings.data.rules.enabled && (
            <DryRun
              instances={holders}
              max={settings.data.rules.maxPerRun}
              requests={settings.data.requestServers > 0}
            />
          )}
        </div>
      )}
    </PageContent>
  );
}
