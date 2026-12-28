// The title of each quality and, except in Sonarr v5, the sizes it accepts.
import type { FormEvent } from 'react';

import { command, useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { useApi } from './useApi';

interface Definition {
  id: number;
  title: string;
  quality: { name: string };
  minSize?: number;
  preferredSize?: number;
  maxSize?: number;
}

const sizes: ['minSize' | 'preferredSize' | 'maxSize', TranslationKey][] = [
  ['minSize', 'minSize'],
  ['preferredSize', 'preferredSize'],
  ['maxSize', 'maxSize'],
];

export function QualityDefinitions({ base, v5 }: { base: string; v5: boolean }) {
  const definitions = useApi<Definition[]>(`${base}/qualitydefinition`);
  const { run, message } = useActions();

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = definitions.data!.map((definition) => {
      const value = (name: string) => data.get(`${definition.id}.${name}`) as string;
      return {
        ...definition,
        title: value('title'),
        // An empty size means no limit.
        ...(!v5 &&
          Object.fromEntries(
            sizes.map(([name]) => [name, value(name) ? Number(value(name)) : undefined]),
          )),
      };
    });
    void run(async () => {
      // Sonarr v5 writes the list where it reads it.
      // Not read again: the application answers the old values for a few seconds.
      await request(`${base}/qualitydefinition${v5 ? '' : '/update'}`, body, 'PUT');
    });
  }

  return (
    <section className={styles.section} aria-label={translate('qualityDefinitions')}>
      <h2>{translate('qualityDefinitions')}</h2>
      {definitions.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!definitions.data && !definitions.failed && <p>{translate('loading')}</p>}
      {definitions.data && (
        <form data-guard key={JSON.stringify(definitions.data)} onSubmit={save}>
          <ul className={styles.list}>
            {definitions.data.map((definition) => (
              <li key={definition.id}>
                <strong>{definition.quality.name}</strong>{' '}
                <input
                  name={`${definition.id}.title`}
                  aria-label={`${definition.quality.name} ${translate('columnName')}`}
                  defaultValue={definition.title}
                />
                {!v5 &&
                  sizes.map(([name, text]) => (
                    <input
                      key={name}
                      name={`${definition.id}.${name}`}
                      type="number"
                      step="any"
                      aria-label={`${definition.quality.name} ${translate(text)}`}
                      placeholder={translate(text)}
                      defaultValue={definition[name]}
                    />
                  ))}
              </li>
            ))}
          </ul>
          <button type="submit">{translate('save')}</button>
        </form>
      )}
      <button
        type="button"
        onClick={() => {
          if (!window.confirm(translate('confirmResetDefinitions'))) return;
          void run(async () => {
            await command(base, 'ResetQualityDefinitions');
            await definitions.reload();
          });
        }}
      >
        {translate('reset')}
      </button>
      {message}
    </section>
  );
}
