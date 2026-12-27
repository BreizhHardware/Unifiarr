// Quality profiles: what is wanted, in which order, and what formats are worth.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { reasons } from './indexers';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Quality {
  id?: number;
  name?: string;
  quality?: { id: number; name: string };
  items?: Quality[];
  allowed: boolean;
}

interface Language {
  id: number;
  name: string;
}

export interface Profile {
  id?: number;
  name: string;
  upgradeAllowed: boolean;
  cutoff: number;
  items: Quality[];
  minFormatScore: number;
  cutoffFormatScore: number;
  minUpgradeFormatScore: number;
  formatItems: { format: number; name: string; score: number }[];
  language?: Language;
}

// A quality has its own identifier; a group of qualities has one too.
const identity = (item: Quality) => item.quality?.id ?? item.id!;
const label = (item: Quality) => item.quality?.name ?? item.name!;

const scores: [keyof Profile, TranslationKey][] = [
  ['minFormatScore', 'minFormatScore'],
  ['cutoffFormatScore', 'cutoffFormatScore'],
  ['minUpgradeFormatScore', 'minUpgradeFormatScore'],
];

function Editor(props: {
  base: string;
  profile: Profile;
  radarr: boolean;
  onSaved: () => void;
  onClose: () => void;
}) {
  const languages = useApi<Language[]>(`${props.base}/language`);
  const [profile, setProfile] = useState(props.profile);
  const [errors, setErrors] = useState<string[]>([]);
  const url = `${props.base}/qualityprofile`;
  // The applications list the worst first: the best is shown on top.
  const shown = profile.items.map((item, index) => ({ item, index })).reverse();

  const change = (index: number, item: Quality) =>
    setProfile({
      ...profile,
      items: profile.items.map((held, at) => (at === index ? item : held)),
    });
  const raise = (index: number) => {
    const items = [...profile.items];
    [items[index], items[index + 1]] = [items[index + 1]!, items[index]!];
    setProfile({ ...profile, items });
  };

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await request(
        profile.id ? `${url}/${profile.id}` : url,
        profile,
        profile.id ? 'PUT' : 'POST',
      );
      props.onSaved();
    } catch (error) {
      setErrors([translate('actionFailed'), ...reasons(error)]);
    }
  }

  return (
    <Modal wide title={profile.name || translate('qualityProfiles')} onClose={props.onClose}>
      <form onSubmit={(event) => void save(event)}>
        <div className={styles.fields}>
          <label>
            {translate('columnName')}
            <input
              required
              value={profile.name}
              onChange={(event) => setProfile({ ...profile, name: event.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={profile.upgradeAllowed}
              onChange={(event) => setProfile({ ...profile, upgradeAllowed: event.target.checked })}
            />
            {translate('upgradesAllowed')}
          </label>
          <label>
            {translate('upgradeUntil')}
            <select
              value={profile.cutoff}
              onChange={(event) => setProfile({ ...profile, cutoff: Number(event.target.value) })}
            >
              {shown
                .filter(({ item }) => item.allowed)
                .map(({ item }) => (
                  <option key={identity(item)} value={identity(item)}>
                    {label(item)}
                  </option>
                ))}
            </select>
          </label>
          {scores.map(([name, text]) => (
            <label key={name}>
              {translate(text)}
              <input
                type="number"
                value={profile[name] as number}
                onChange={(event) => setProfile({ ...profile, [name]: Number(event.target.value) })}
              />
            </label>
          ))}
          {props.radarr && (
            <label>
              {translate('language')}
              <select
                value={profile.language?.id}
                onChange={(event) =>
                  setProfile({
                    ...profile,
                    language: languages.data!.find((l) => l.id === Number(event.target.value)),
                  })
                }
              >
                {languages.data?.map((language) => (
                  <option key={language.id} value={language.id}>
                    {language.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <h3>{translate('qualities')}</h3>
        <ul className={styles.list}>
          {shown.map(({ item, index }, position) => (
            <li key={identity(item)}>
              <label>
                <input
                  type="checkbox"
                  checked={item.allowed}
                  onChange={(event) => change(index, { ...item, allowed: event.target.checked })}
                />
                {label(item)}
              </label>
              {position > 0 && (
                <button
                  type="button"
                  aria-label={translate('moveUpName', { name: label(item) })}
                  onClick={() => raise(index)}
                >
                  ↑
                </button>
              )}
            </li>
          ))}
        </ul>
        {profile.formatItems.length > 0 && <h3>{translate('customFormats')}</h3>}
        <div className={styles.fields}>
          {profile.formatItems.map((entry) => (
            <label key={entry.format}>
              {entry.name}
              <input
                type="number"
                value={entry.score}
                onChange={(event) =>
                  setProfile({
                    ...profile,
                    formatItems: profile.formatItems.map((held) =>
                      held.format === entry.format
                        ? { ...held, score: Number(event.target.value) }
                        : held,
                    ),
                  })
                }
              />
            </label>
          ))}
        </div>
        <button type="submit">{translate('save')}</button>
        {errors.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </form>
    </Modal>
  );
}

export function QualityProfiles({ base, radarr }: { base: string; radarr: boolean }) {
  const url = `${base}/qualityprofile`;
  const profiles = useApi<Profile[]>(url);
  const schema = useApi<Profile>(`${url}/schema`);
  const { run, message } = useActions();
  const [editing, setEditing] = useState<Profile>();

  return (
    <section className={styles.section} aria-label={translate('qualityProfiles')}>
      <h2>{translate('qualityProfiles')}</h2>
      <button
        type="button"
        disabled={!schema.data}
        onClick={() => setEditing({ ...schema.data!, id: undefined, name: '' })}
      >
        {translate('add')}
      </button>
      {message}
      {profiles.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!profiles.data && !profiles.failed && <p>{translate('loading')}</p>}
      <ul className={styles.list}>
        {profiles.data?.map((profile) => (
          <li key={profile.id}>
            <strong>{profile.name}</strong>{' '}
            {profile.items
              .filter((item) => item.allowed)
              .map(label)
              .reverse()
              .join(', ')}{' '}
            <button
              type="button"
              aria-label={translate('editName', { name: profile.name })}
              onClick={() => setEditing(profile)}
            >
              {translate('edit')}
            </button>
            <button
              type="button"
              aria-label={translate('cloneName', { name: profile.name })}
              onClick={() =>
                setEditing({
                  ...profile,
                  id: undefined,
                  name: translate('copyName', { name: profile.name }),
                })
              }
            >
              {translate('clone')}
            </button>
            <button
              type="button"
              aria-label={translate('deleteName', { name: profile.name })}
              onClick={() => {
                if (!window.confirm(translate('confirmDeleteNamed', { name: profile.name })))
                  return;
                void run(async () => {
                  await request(`${url}/${profile.id}`, undefined, 'DELETE');
                  await profiles.reload();
                });
              }}
            >
              {translate('delete')}
            </button>
          </li>
        ))}
      </ul>
      {editing && (
        <Editor
          base={base}
          profile={editing}
          radarr={radarr}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void profiles.reload();
          }}
        />
      )}
    </section>
  );
}
