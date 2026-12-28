// The options of one screen of an application, whatever they are: each is shown
// by the kind of value it holds, and what is not shown is saved untouched.
import { useState, type FormEvent } from 'react';

import { command, useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { isKey, translate, type TranslationKey } from './i18n';
import { reasons } from './indexers';
import { choices, named } from './optionChoices';
import { useApi } from './useApi';

type Options = Record<string, unknown>;

// Secrets: typed, never shown.
const secret = /password|apikey|secret/i;

// Sonarr stores the colon replacement as a number, Radarr as a word.
const listed = (name: string, value: unknown) =>
  name === 'colonReplacementFormat' && typeof value === 'number'
    ? named.sonarrColon!.map((label, index) => ({ value: index, label }))
    : choices[name]?.map((choice, index) => ({
        value: choice,
        label: named[name]?.[index] ?? String(choice),
      }));

type Choice = { value: string | number; label: string };

// The settings that take one of the languages of the application.
const languageNames = ['uiLanguage', 'movieInfoLanguage'];

// Prowlarr names its languages by code, the others by number.
type Language = { id?: number; name: string; value?: string };

function Option({ name, value, languages }: { name: string; value: unknown; languages: Choice[] }) {
  const label = translate(`option_${name}` as TranslationKey);
  const list =
    languageNames.includes(name) && languages.length > 0 ? languages : listed(name, value);
  if (typeof value === 'boolean') {
    return (
      <label>
        <input type="checkbox" name={name} defaultChecked={value} />
        {label}
      </label>
    );
  }
  return (
    <label>
      {label}
      {list ? (
        <select name={name} defaultValue={String(value)}>
          {list.map((choice) => (
            <option key={choice.value} value={choice.value}>
              {choice.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          name={name}
          type={secret.test(name) ? 'password' : typeof value === 'number' ? 'number' : 'text'}
          step="any"
          autoComplete="off"
          defaultValue={String(value)}
        />
      )}
    </label>
  );
}

const editable = (name: string, value: unknown) =>
  isKey(`option_${name}`) && ['boolean', 'number', 'string'].includes(typeof value);

// What the form holds, in the kinds the application sent.
function current(held: Options, data: FormData): Options {
  return Object.fromEntries(
    Object.entries(held).map(([name, value]) => {
      if (!editable(name, value)) return [name, value];
      if (typeof value === 'boolean') return [name, data.has(name)];
      const typed = data.get(name) as string;
      return [name, typeof value === 'number' ? Number(typed) : typed];
    }),
  );
}

interface Props {
  base: string;
  path: string;
  title: TranslationKey;
  // Asked before saving what can lock the user out.
  warning?: TranslationKey;
}

export function OptionsForm({ base, path, title, warning }: Props) {
  const options = useApi<Options>(`${base}/${path}`);
  const [result, setResult] = useState<string[]>([]);
  const prowlarr = base.endsWith('/v1');
  const found = useApi<Language[]>(`${base}/${prowlarr ? 'localization/options' : 'language'}`);
  const languages = (found.data ?? [])
    // "Any" and "Original" are not languages to show an interface in.
    .filter((language) => language.value !== undefined || language.id! > 0)
    .map((language) => ({ value: language.value ?? language.id!, label: language.name }));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const held = options.data!;
    const body = current(held, new FormData(event.currentTarget));
    if (warning && !window.confirm(translate(warning))) return;
    setResult([translate('loading')]);
    try {
      await request(`${base}/${path}/${String(held.id)}`, body, 'PUT');
      await options.reload();
      setResult([translate('saved')]);
    } catch (error) {
      const explained = reasons(error);
      setResult(
        explained.length > 0 ? explained.map((line) => `✗ ${line}`) : [translate('actionFailed')],
      );
    }
  }

  return (
    <section className={styles.section} aria-label={translate(title)}>
      <h2>{translate(title)}</h2>
      {options.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!options.data && !options.failed && <p>{translate('loading')}</p>}
      {options.data && (
        // Remounted after saving, to show what the application kept.
        <form
          data-guard
          key={JSON.stringify([options.data, languages])}
          onSubmit={(event) => void save(event)}
        >
          <div className={styles.fields}>
            {Object.entries(options.data)
              .filter(([name, value]) => editable(name, value))
              .map(([name, value]) => (
                <Option key={name} name={name} value={value} languages={languages} />
              ))}
          </div>
          <button type="submit">{translate('save')}</button>
          <div aria-live="polite">
            {result.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </form>
      )}
    </section>
  );
}

// Examples of the names the saved naming gives.
export function NamingExamples({ base, path }: { base: string; path: string }) {
  const examples = useApi<Record<string, string | null>>(`${base}/${path}/examples`);
  return (
    <section className={styles.section} aria-label={translate('namingExamples')}>
      <h2>{translate('namingExamples')}</h2>
      <button type="button" onClick={() => void examples.reload()}>
        {translate('refresh')}
      </button>
      <ul>
        {Object.entries(examples.data ?? {})
          .filter(([, example]) => example)
          .map(([name, example]) => (
            <li key={name}>{example}</li>
          ))}
      </ul>
    </section>
  );
}

// A new key cuts Unifiarr off until its configuration holds it.
export function ResetApiKey({ base }: { base: string }) {
  const { run, message } = useActions();
  return (
    <div className={styles.actions}>
      <button
        type="button"
        onClick={() => {
          if (!window.confirm(translate('confirmResetApiKey'))) return;
          void run(() => command(base, 'ResetApiKey'));
        }}
      >
        {translate('resetApiKey')}
      </button>
      {message}
    </div>
  );
}
