// Shows what an application understands from a release title.
import { useState, type FormEvent } from 'react';

import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { episodeNumbers, type Episode } from './manualImport';
import { useApi } from './useApi';

interface Info {
  quality?: { quality?: { name: string } };
  releaseGroup?: string;
}

interface Parsed {
  parsedEpisodeInfo?: Info;
  parsedMovieInfo?: Info;
  series?: { title: string };
  movie?: { title: string; year: number };
  episodes?: Episode[];
  languages?: { name: string }[];
  customFormats?: { name: string }[];
  customFormatScore?: number;
}

function Result({ base, title }: { base: string; title: string }) {
  const { data, failed } = useApi<Parsed>(`${base}/parse?title=${encodeURIComponent(title)}`);
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  const info = data.parsedEpisodeInfo ?? data.parsedMovieInfo;
  if (!info) return <p>{translate('notParsed')}</p>;
  const facts: [TranslationKey, string | undefined][] = [
    ['columnTitle', data.series?.title ?? data.movie?.title],
    ['episodes', episodeNumbers(data.episodes)],
    ['columnQuality', info.quality?.quality?.name],
    ['columnLanguages', data.languages?.map((language) => language.name).join(', ')],
    ['columnReleaseGroup', info.releaseGroup],
    ['customFormats', data.customFormats?.map((format) => format.name).join(', ')],
    ['columnScore', data.customFormatScore?.toString()],
  ];
  return (
    <dl>
      {facts
        .filter(([, value]) => value)
        .map(([label, value]) => (
          <div key={label} className={styles.actions}>
            <dt>{translate(label)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}

export function ParseTitle({ base }: { base: string }) {
  const [title, setTitle] = useState('');
  function parse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTitle(new FormData(event.currentTarget).get('title') as string);
  }
  return (
    <section className={styles.section}>
      <h2>{translate('parseTest')}</h2>
      <form className={styles.actions} aria-label={translate('parseTest')} onSubmit={parse}>
        <label>
          {translate('columnRelease')}
          <input name="title" required />
        </label>
        <button type="submit">{translate('parse')}</button>
      </form>
      {title && <Result key={title} base={base} title={title} />}
    </section>
  );
}
