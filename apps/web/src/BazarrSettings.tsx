// The languages, profiles and providers of a Bazarr. Its other settings stay in Bazarr.
import { useId, useState, type FormEvent } from 'react';

import { request } from './api';
import styles from './CleanupPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { Modal } from './Modal';
import { useApi } from './useApi';

interface Input {
  type: 'text' | 'password' | 'switch' | 'chips' | 'select';
  key: string;
  name?: string;
  description?: string;
  options?: { label: string; value: string }[];
}

interface Provider {
  key: string;
  name?: string;
  description?: string;
  inputs: Input[];
}

interface Item {
  id: number;
  language: string;
  hi: string;
  forced: string;
  audio_exclude: string;
  audio_only_include?: string;
}

// Whatever else Bazarr keeps in a profile goes back as it came.
interface Profile {
  profileId: number;
  name: string;
  cutoff: number | null;
  profileType?: string;
  items: Item[];
  [other: string]: unknown;
}

interface Default {
  enabled: boolean;
  profile: number | null;
}

export interface Settings {
  languages: { code2: string; name: string; enabled: boolean }[];
  profiles: Profile[];
  series: Default;
  movies: Default;
  enabledProviders: string[];
  providers: Provider[];
  values: Record<string, Record<string, unknown>>;
}

type Save = (change: object) => Promise<boolean>;

const label = (provider: Provider) => provider.name ?? provider.key;
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).replaceAll('_', ' ');

function Languages({ settings, save }: { settings: Settings; save: Save }) {
  const enabled = settings.languages.filter((language) => language.enabled);
  const set = (codes: string[]) => void save({ languages: codes });
  const codes = enabled.map((language) => language.code2);
  return (
    <section className={styles.card}>
      <h2>{translate('bazarrLanguages')}</h2>
      <p className={styles.help}>{translate('bazarrLanguagesHelp')}</p>
      <div className={styles.footer}>
        {enabled.map((language) => (
          <button
            key={language.code2}
            type="button"
            aria-label={translate('removeNamed', { name: language.name })}
            // Bazarr keeps its languages when it is given none.
            disabled={enabled.length === 1}
            onClick={() => set(codes.filter((code) => code !== language.code2))}
          >
            {language.name} ×
          </button>
        ))}
        <select
          aria-label={translate('bazarrAddLanguage')}
          value=""
          onChange={(event) => set([...codes, event.target.value])}
        >
          <option value="">{translate('bazarrAddLanguage')}</option>
          {settings.languages
            .filter((language) => !language.enabled)
            .map((language) => (
              <option key={language.code2} value={language.code2}>
                {language.name}
              </option>
            ))}
        </select>
      </div>
    </section>
  );
}

interface ProfileProps {
  settings: Settings;
  profile?: Profile;
  save: Save;
  onClose: () => void;
}

function ProfileEditor({ settings, profile, save, onClose }: ProfileProps) {
  const [name, setName] = useState(profile?.name ?? '');
  const [items, setItems] = useState<Item[]>(profile?.items ?? []);
  const enabled = settings.languages.filter((language) => language.enabled);
  const named = (code: string) =>
    settings.languages.find((language) => language.code2 === code)?.name ?? code;

  async function submit(event: FormEvent) {
    event.preventDefault();
    const id = Math.max(0, ...settings.profiles.map((other) => other.profileId)) + 1;
    const base: Profile = profile ?? {
      profileId: id,
      name,
      cutoff: null,
      profileType: 'basic',
      items: [],
      mustContain: [],
      mustNotContain: [],
      originalFormat: null,
      tag: null,
    };
    // A cutoff on a language that was removed no longer means anything.
    const kept = base.cutoff === 65535 || items.some((item) => item.id === base.cutoff);
    const next = { ...base, name, items, cutoff: kept ? base.cutoff : null };
    const profiles = profile
      ? settings.profiles.map((other) => (other === profile ? next : other))
      : [...settings.profiles, next];
    if (await save({ profiles })) onClose();
  }

  const change = (id: number, field: 'hi' | 'forced', value: boolean) =>
    setItems(
      items.map((item) => (item.id === id ? { ...item, [field]: value ? 'True' : 'False' } : item)),
    );
  const add = (code: string) =>
    setItems([
      ...items,
      {
        id: Math.max(0, ...items.map((item) => item.id)) + 1,
        language: code,
        hi: 'False',
        forced: 'False',
        audio_exclude: 'False',
        audio_only_include: 'False',
      },
    ]);

  return (
    <Modal title={profile?.name ?? translate('bazarrAddProfile')} onClose={onClose}>
      <form data-guard onSubmit={(event) => void submit(event)}>
        <p>
          <label>
            {translate('columnName')}{' '}
            <input required value={name} onChange={(event) => setName(event.target.value)} />
          </label>
        </p>
        <ul className={styles.entries}>
          {items.map((item) => (
            <li key={item.id}>
              <span>{named(item.language)}</span>
              {(['hi', 'forced'] as const).map((field) => (
                <label key={field}>
                  <input
                    type="checkbox"
                    checked={item[field] === 'True'}
                    onChange={(event) => change(item.id, field, event.target.checked)}
                  />
                  {translate(field === 'hi' ? 'bazarrHi' : 'bazarrForced')}
                </label>
              ))}
              <button
                type="button"
                aria-label={translate('removeNamed', { name: named(item.language) })}
                onClick={() => setItems(items.filter((other) => other.id !== item.id))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
        <select
          aria-label={translate('bazarrAddLanguage')}
          value=""
          onChange={(event) => add(event.target.value)}
        >
          <option value="">{translate('bazarrAddLanguage')}</option>
          {enabled.map((language) => (
            <option key={language.code2} value={language.code2}>
              {language.name}
            </option>
          ))}
        </select>
        <p>
          <button type="submit" disabled={items.length === 0}>
            {translate('save')}
          </button>
        </p>
      </form>
    </Modal>
  );
}

function Profiles({ settings, save }: { settings: Settings; save: Save }) {
  // null to add one.
  const [edited, setEdited] = useState<Profile | null>();

  const remove = (profile: Profile) => {
    if (!window.confirm(translate('bazarrConfirmProfile', { name: profile.name }))) return;
    const without = (value: Default) =>
      value.profile === profile.profileId ? { enabled: false, profile: null } : undefined;
    void save({
      profiles: settings.profiles.filter((other) => other !== profile),
      series: without(settings.series),
      movies: without(settings.movies),
    });
  };
  const chosen = (name: 'series' | 'movies', title: TranslationKey) => (
    <div className={styles.row}>
      <span className={styles.name}>{translate(title)}</span>
      <div className={styles.control}>
        <select
          aria-label={translate(title)}
          value={(settings[name].enabled && settings[name].profile) || ''}
          onChange={(event) => {
            const id = Number(event.target.value) || null;
            void save({ [name]: { enabled: id !== null, profile: id } });
          }}
        >
          <option value="">{translate('none')}</option>
          {settings.profiles.map((profile) => (
            <option key={profile.profileId} value={profile.profileId}>
              {profile.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );

  return (
    <section className={styles.card}>
      <h2>{translate('bazarrProfiles')}</h2>
      <ul className={styles.entries}>
        {settings.profiles.map((profile) => (
          <li key={profile.profileId}>
            <span>{profile.name}</span>
            {profile.profileType === 'enhanced' ? (
              <span className={styles.help}>{translate('bazarrEnhanced')}</span>
            ) : (
              <button
                type="button"
                aria-label={`${translate('edit')} ${profile.name}`}
                onClick={() => setEdited(profile)}
              >
                {translate('edit')}
              </button>
            )}
            <button
              type="button"
              aria-label={`${translate('delete')} ${profile.name}`}
              onClick={() => remove(profile)}
            >
              {translate('delete')}
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => setEdited(null)}>
        {translate('bazarrAddProfile')}
      </button>
      {chosen('series', 'bazarrSeriesDefault')}
      {chosen('movies', 'bazarrMoviesDefault')}
      {edited !== undefined && (
        <ProfileEditor
          settings={settings}
          profile={edited ?? undefined}
          save={save}
          onClose={() => setEdited(undefined)}
        />
      )}
    </section>
  );
}

interface ProviderProps {
  settings: Settings;
  provider: Provider;
  save: Save;
  onClose: () => void;
}

function ProviderDialog({ settings, provider, save, onClose }: ProviderProps) {
  const id = useId();
  const values = settings.values[provider.key] ?? {};

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const entries = provider.inputs.map((input) => {
      if (input.type === 'switch') return [input.key, data.has(input.key)];
      const value = data.get(input.key) as string;
      if (input.type !== 'chips') return [input.key, value];
      const parts = value.split(',').map((part) => part.trim());
      return [input.key, parts.filter(Boolean)];
    });
    const enabled = settings.enabledProviders;
    const saved = await save({
      enabledProviders: enabled.includes(provider.key) ? enabled : [...enabled, provider.key],
      values: { [provider.key]: Object.fromEntries(entries) },
    });
    if (saved) onClose();
  }

  const control = (input: Input) => {
    const value = values[input.key];
    const shared = { id: id + input.key, name: input.key };
    if (input.type === 'switch') {
      return <input {...shared} type="checkbox" defaultChecked={value === true} />;
    }
    if (input.type === 'select') {
      return (
        <select {...shared} defaultValue={String(value ?? '')}>
          {input.options!.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      );
    }
    return (
      <input
        {...shared}
        type={input.type === 'password' ? 'password' : 'text'}
        autoComplete="off"
        defaultValue={Array.isArray(value) ? value.join(', ') : String(value ?? '')}
      />
    );
  };

  return (
    <Modal title={label(provider)} onClose={onClose} wide>
      {provider.description && <p className={styles.help}>{provider.description}</p>}
      <form data-guard onSubmit={(event) => void submit(event)}>
        {provider.inputs.map((input) => (
          <div key={input.key} className={styles.row}>
            <label className={styles.name} htmlFor={id + input.key}>
              {input.name ?? capital(input.key)}
            </label>
            <div className={styles.control}>
              {control(input)}
              {input.description && <p className={styles.help}>{input.description}</p>}
            </div>
          </div>
        ))}
        <div className={styles.footer}>
          <button type="submit">{translate('save')}</button>
        </div>
      </form>
    </Modal>
  );
}

function Providers({ settings, save }: { settings: Settings; save: Save }) {
  const [edited, setEdited] = useState<Provider>();
  const enabled = settings.enabledProviders;
  const known = (key: string) => settings.providers.find((provider) => provider.key === key);
  return (
    <section className={styles.card}>
      <h2>{translate('bazarrProviders')}</h2>
      <ul className={styles.entries}>
        {enabled.map((key) => {
          const provider = known(key);
          const name = provider ? label(provider) : key;
          return (
            <li key={key}>
              <span>{name}</span>
              {provider && provider.inputs.length > 0 && (
                <button
                  type="button"
                  aria-label={`${translate('edit')} ${name}`}
                  onClick={() => setEdited(provider)}
                >
                  {translate('edit')}
                </button>
              )}
              <button
                type="button"
                aria-label={translate('removeNamed', { name })}
                onClick={() =>
                  void save({ enabledProviders: enabled.filter((other) => other !== key) })
                }
              >
                ×
              </button>
            </li>
          );
        })}
      </ul>
      <select
        aria-label={translate('bazarrAddProvider')}
        value=""
        onChange={(event) => {
          const provider = known(event.target.value)!;
          if (provider.inputs.length > 0) setEdited(provider);
          else void save({ enabledProviders: [...enabled, provider.key] });
        }}
      >
        <option value="">{translate('bazarrAddProvider')}</option>
        {settings.providers
          .filter((provider) => !enabled.includes(provider.key))
          .map((provider) => (
            <option key={provider.key} value={provider.key}>
              {label(provider)}
            </option>
          ))}
      </select>
      {edited && (
        <ProviderDialog
          settings={settings}
          provider={edited}
          save={save}
          onClose={() => setEdited(undefined)}
        />
      )}
    </section>
  );
}

export function BazarrSettings({ instance }: { instance: string }) {
  const path = `bazarr/${instance}/settings`;
  const { data, failed, reload } = useApi<Settings>(path);
  const [error, setError] = useState(false);

  const save: Save = async (change) => {
    setError(false);
    try {
      await request(path, change);
      await reload();
      return true;
    } catch {
      setError(true);
      return false;
    }
  };

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  return (
    <div className={styles.column}>
      {error && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      <Languages settings={data} save={save} />
      <Profiles settings={data} save={save} />
      <Providers settings={data} save={save} />
    </div>
  );
}
