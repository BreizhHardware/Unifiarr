// Quality profiles of the TRaSH Guides: nothing is applied that was not shown.
import { useState } from 'react';

import { request } from './api';
import styles from './DetailsPage.module.css';
import { isKey, translate, type TranslationKey } from './i18n';
import { reasons } from './indexers';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Catalogue {
  profiles: {
    id: string;
    name: string;
    description: string;
    applied: boolean;
    outdated: boolean;
  }[];
  restorable: string | null;
}

interface Options {
  formats: string[];
  scores: Record<string, number> | null;
  sizes: string;
  naming: Record<string, string> | null;
}

interface Difference {
  setting: string;
  from: string;
  to: string;
}

interface Preview {
  profile: { name: string; action: Action; managed: boolean };
  differences: Difference[];
  formats: {
    id: string;
    name: string;
    action: Action;
    managed: boolean;
    current: number | null;
    score: number;
    guideScore: number;
  }[];
  groups: {
    name: string;
    description: string;
    formats: { id: string; name: string; selected: boolean }[];
  }[];
  sizeKinds: string[] | null;
  sizes: Difference[];
  namingVariants: Record<string, Record<string, string>> | null;
  naming: Difference[];
  conflicts: string[];
  options: Options;
}

type Action = 'create' | 'update' | 'unchanged';

const actions: Record<Action, TranslationKey> = {
  create: 'trashCreate',
  update: 'trashUpdate',
  unchanged: 'trashUnchanged',
};

// The guides write their descriptions with a little HTML, which is not run.
// A parsed document runs nothing and loads nothing.
const plain = (description: string) =>
  new DOMParser().parseFromString(description.replace(/<br\s*\/?>/gi, '\n'), 'text/html').body
    .textContent;

const setting = (name: string) =>
  isKey(`option_${name}`) ? translate(`option_${name}` as TranslationKey) : name;

// What would be overwritten though Unifiarr did not create it.
const unmanaged = ({ profile, formats }: Preview) => [
  ...(profile.action === 'update' && !profile.managed ? [profile.name] : []),
  ...formats
    .filter((format) => format.action === 'update' && !format.managed)
    .map((format) => format.name),
];

function Differences({ title, list }: { title: TranslationKey; list: Difference[] }) {
  if (list.length === 0) return null;
  return (
    <>
      <h3>{translate(title)}</h3>
      <ul>
        {list.map((difference) => (
          <li key={difference.setting}>
            {setting(difference.setting)}: {difference.from || '—'} → {difference.to}
          </li>
        ))}
      </ul>
    </>
  );
}

function ProfilePreview(props: {
  url: string;
  first: Preview;
  onClose: () => void;
  onApplied: () => void;
}) {
  const [preview, setPreview] = useState(props.first);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const { options } = preview;

  const failed = (error: unknown) => setErrors([translate('actionFailed'), ...reasons(error)]);

  // Every choice is previewed before it can be applied.
  async function choose(changed: Partial<Options>) {
    setBusy(true);
    setErrors([]);
    try {
      setPreview(
        await request<Preview>(`${props.url}/preview`, { options: { ...options, ...changed } }),
      );
    } catch (error) {
      failed(error);
    }
    setBusy(false);
  }

  async function apply() {
    const names = unmanaged(preview);
    if (names.length > 0) {
      const list = names.join(', ');
      if (!window.confirm(translate('confirmOverwrite', { names: list }))) return;
    }
    setBusy(true);
    setErrors([]);
    try {
      await request(`${props.url}/apply`, { options, overwrite: names });
      props.onApplied();
    } catch (error) {
      failed(error);
      setBusy(false);
    }
  }

  function score(id: string, typed: string, guide: number) {
    const scores = { ...options.scores };
    // An empty score, or the one of the guides, follows the guides again.
    if (typed === '' || Number(typed) === guide) delete scores[id];
    else scores[id] = Number(typed);
    void choose({ scores });
  }

  return (
    <Modal wide title={preview.profile.name} onClose={props.onClose}>
      <p>
        <strong>{translate(actions[preview.profile.action])}</strong>
      </p>
      <p>{translate('recyclarrWarning')}</p>
      {preview.conflicts.map((pair) => (
        <p key={pair} role="alert">
          ⚠ {translate('trashConflict', { names: pair })}
        </p>
      ))}
      <Differences title="trashSettings" list={preview.differences} />
      <h3>{translate('customFormats')}</h3>
      <table>
        <thead>
          <tr>
            <th>{translate('columnName')}</th>
            <th>{translate('trashChange')}</th>
            <th>{translate('trashCurrentScore')}</th>
            <th>{translate('trashNewScore')}</th>
          </tr>
        </thead>
        <tbody>
          {preview.formats.map((format) => (
            <tr key={format.id}>
              <td>{format.name}</td>
              <td>{translate(actions[format.action])}</td>
              <td>{format.current ?? '—'}</td>
              <td>
                <input
                  key={format.score}
                  type="number"
                  aria-label={translate('trashScoreOf', { name: format.name })}
                  defaultValue={format.score}
                  disabled={busy}
                  onBlur={(event) => {
                    if (event.target.value === String(format.score)) return;
                    score(format.id, event.target.value, format.guideScore);
                  }}
                />
                {format.score !== format.guideScore && (
                  <small>
                    {' '}
                    {translate('trashGuideScore', { score: String(format.guideScore) })}
                  </small>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {preview.groups.map((group) => (
        <fieldset key={group.name} disabled={busy}>
          <legend>{group.name}</legend>
          <p style={{ whiteSpace: 'pre-line' }}>{plain(group.description)}</p>
          {group.formats.map((format) => (
            <label key={format.id}>
              <input
                type="checkbox"
                checked={format.selected}
                onChange={(event) =>
                  void choose({
                    formats: event.target.checked
                      ? [...options.formats, format.id]
                      : options.formats.filter((id) => id !== format.id),
                  })
                }
              />
              {format.name}
            </label>
          ))}
        </fieldset>
      ))}
      <div className={styles.fields}>
        {preview.sizeKinds && (
          <label>
            {translate('qualityDefinitions')}
            <select
              value={options.sizes}
              disabled={busy}
              onChange={(event) => void choose({ sizes: event.target.value })}
            >
              <option value="">{translate('trashKeep')}</option>
              {preview.sizeKinds.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
          </label>
        )}
        {Object.entries(preview.namingVariants ?? {}).map(([name, variants]) => (
          <label key={name}>
            {setting(name)}
            <select
              value={options.naming?.[name] ?? ''}
              disabled={busy}
              onChange={(event) =>
                void choose({ naming: { ...options.naming, [name]: event.target.value } })
              }
            >
              <option value="">{translate('trashKeep')}</option>
              {Object.keys(variants).map((variant) => (
                <option key={variant}>{variant}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <Differences title="qualityDefinitions" list={preview.sizes} />
      <Differences title="naming" list={preview.naming} />
      <button type="button" disabled={busy} onClick={() => void apply()}>
        {translate('apply')}
      </button>
      <div aria-live="polite">
        {errors.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </Modal>
  );
}

export function TrashGuides({ instance }: { instance: string }) {
  const base = `trash/${instance}`;
  const catalogue = useApi<Catalogue>(`${base}/profiles`);
  const [shown, setShown] = useState<{ url: string; preview: Preview }>();
  const [message, setMessage] = useState('');

  async function preview(id: string) {
    const url = `${base}/profiles/${id}`;
    setMessage(translate('loading'));
    try {
      // Without options, those chosen last time are taken up.
      setShown({ url, preview: await request<Preview>(`${url}/preview`, {}) });
      setMessage('');
    } catch {
      setMessage(translate('actionFailed'));
    }
  }

  async function restore() {
    if (!window.confirm(translate('confirmRestoreTrash'))) return;
    setMessage(translate('loading'));
    try {
      await request(`${base}/rollback`, {});
      await catalogue.reload();
      setMessage(`✓ ${translate('trashRestored')}`);
    } catch (error) {
      setMessage([translate('actionFailed'), ...reasons(error)].join(' '));
    }
  }

  const restorable = catalogue.data?.restorable;
  return (
    <section className={styles.section} aria-label={translate('trashGuides')}>
      <h2>{translate('trashGuides')}</h2>
      <p>{translate('trashIntro')}</p>
      {restorable && (
        <button type="button" onClick={() => void restore()}>
          {translate('trashRestore', { date: new Date(restorable).toLocaleString() })}
        </button>
      )}
      <p aria-live="polite">{message}</p>
      {catalogue.failed && <p role="alert">✗ {translate('trashUnavailable')}</p>}
      {!catalogue.data && !catalogue.failed && <p>{translate('loading')}</p>}
      <ul className={styles.list}>
        {catalogue.data?.profiles.map((profile) => (
          <li key={profile.id}>
            <strong>{profile.name}</strong>{' '}
            {profile.outdated ? (
              <span>↻ {translate('trashOutdated')} </span>
            ) : (
              profile.applied && <span>✓ {translate('trashApplied')} </span>
            )}
            <button
              type="button"
              aria-label={translate('trashPreviewName', { name: profile.name })}
              onClick={() => void preview(profile.id)}
            >
              {translate('trashPreview')}
            </button>
            <p style={{ whiteSpace: 'pre-line' }}>{plain(profile.description)}</p>
          </li>
        ))}
      </ul>
      {shown && (
        <ProfilePreview
          url={shown.url}
          first={shown.preview}
          onClose={() => setShown(undefined)}
          onApplied={() => {
            setShown(undefined);
            setMessage(`✓ ${translate('saved')}`);
            void catalogue.reload();
          }}
        />
      )}
    </section>
  );
}
