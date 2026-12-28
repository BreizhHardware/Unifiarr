// Corrects what an application guessed about one file.
import { useState, type FormEvent } from 'react';

import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import {
  episodeNumbers,
  fileName,
  releaseTypes,
  type Candidate,
  type Episode,
  type Named,
  type Owner,
} from './manualImport';
import { useApi } from './useApi';

// The qualities of a profile come alone or in groups.
interface QualityItem {
  quality?: Named;
  items: QualityItem[];
}

const flatten = (items: QualityItem[]): Named[] =>
  items.flatMap((item) => (item.quality ? [item.quality] : flatten(item.items)));

interface Props {
  base: string;
  series: boolean;
  file: Candidate;
  onApply: (file: Candidate) => void;
  onCancel: () => void;
}

function Episodes({ base, id, season, chosen }: EpisodesProps) {
  const { data, failed } = useApi<Episode[]>(`${base}/episode?seriesId=${id}`);
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  return (
    <fieldset>
      <legend>{translate('episodes')}</legend>
      {data
        .filter((episode) => episode.seasonNumber === season)
        .sort((a, b) => a.episodeNumber - b.episodeNumber)
        .map((episode) => (
          <label key={episode.id}>
            <input
              type="checkbox"
              name="episodes"
              value={episode.id}
              data-episode={JSON.stringify(episode)}
              defaultChecked={chosen.includes(episode.id)}
            />
            {episodeNumbers([episode])} · {episode.title}
          </label>
        ))}
    </fieldset>
  );
}

interface EpisodesProps {
  base: string;
  id: number;
  season: number;
  chosen: number[];
}

export function CandidateEditor({ base, series, file, onApply, onCancel }: Props) {
  const owners = useApi<Owner[]>(`${base}/${series ? 'series' : 'movie'}`);
  const schema = useApi<{ items: QualityItem[] }>(`${base}/qualityprofile/schema`);
  const languages = useApi<Named[]>(`${base}/language`);
  const flags = useApi<Named[]>(`${base}/indexerflag`);
  const current = series ? file.series : file.movie;
  const [ownerId, setOwnerId] = useState(current?.id);
  const [season, setSeason] = useState(file.seasonNumber);

  const all = [owners, schema, languages, flags];
  if (all.some((read) => read.failed)) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!owners.data || !schema.data || !languages.data || !flags.data) {
    return <p>{translate('loading')}</p>;
  }
  const owner = owners.data.find((candidate) => candidate.id === ownerId);
  const qualities = flatten(schema.data.items);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const quality = qualities.find((entry) => entry.id === Number(form.get('quality') || NaN));
    const spoken = form.getAll('languages').map(Number);
    const episodes = [
      ...event.currentTarget.querySelectorAll<HTMLInputElement>('input[name=episodes]:checked'),
    ].map((input) => JSON.parse(input.dataset.episode!) as Episode);
    onApply({
      ...file,
      ...(series ? { series: owner, seasonNumber: season, episodes } : { movie: owner }),
      ...(quality && { quality: { ...file.quality, quality } }),
      languages: languages.data!.filter((language) => spoken.includes(language.id)),
      releaseGroup: form.get('releaseGroup') as string,
      indexerFlags: form.getAll('flags').reduce((sum: number, flag) => sum | Number(flag), 0),
      ...(series && { releaseType: form.get('releaseType') as string }),
    });
  }

  return (
    <form className={styles.section} aria-label={translate('editFile')} onSubmit={apply}>
      <p className={styles.path}>{fileName(file)}</p>
      <div className={styles.actions}>
        <label>
          {translate(series ? 'typeSeries' : 'typeMovie')}
          <select
            value={ownerId ?? ''}
            onChange={(event) => {
              setOwnerId(Number(event.target.value));
              setSeason(undefined);
            }}
          >
            <option value="" disabled>
              {translate('choose')}
            </option>
            {owners.data.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.title} ({candidate.year})
              </option>
            ))}
          </select>
        </label>
        {series && (
          <label>
            {translate('seasonLabel')}
            <select
              value={season ?? ''}
              onChange={(event) => setSeason(Number(event.target.value))}
            >
              <option value="" disabled>
                {translate('choose')}
              </option>
              {owner?.seasons?.map(({ seasonNumber }) => (
                <option key={seasonNumber} value={seasonNumber}>
                  {seasonNumber}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {translate('columnQuality')}
          <select name="quality" defaultValue={file.quality?.quality.id}>
            <option value="">{translate('choose')}</option>
            {qualities.map((quality) => (
              <option key={quality.id} value={quality.id}>
                {quality.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('columnLanguages')}
          <select
            name="languages"
            multiple
            defaultValue={file.languages?.map((language) => String(language.id))}
          >
            {/* "Any" and "Original" describe a wish, not a file. */}
            {languages.data
              .filter((language) => language.id >= 0)
              .map((language) => (
                <option key={language.id} value={language.id}>
                  {language.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          {translate('columnReleaseGroup')}
          <input name="releaseGroup" defaultValue={file.releaseGroup} />
        </label>
        {flags.data.length > 0 && (
          <label>
            {translate('indexerFlags')}
            <select
              name="flags"
              multiple
              defaultValue={flags.data
                .filter((flag) => (file.indexerFlags ?? 0) & flag.id)
                .map((flag) => String(flag.id))}
            >
              {flags.data.map((flag) => (
                <option key={flag.id} value={flag.id}>
                  {flag.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {series && (
          <label>
            {translate('releaseType')}
            <select name="releaseType" defaultValue={file.releaseType}>
              {Object.entries(releaseTypes).map(([key, label]) => (
                <option key={key} value={key}>
                  {translate(label)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {series && owner && season !== undefined && (
        <Episodes
          key={`${owner.id} ${season}`}
          base={base}
          id={owner.id}
          season={season}
          chosen={file.episodes?.map((episode) => episode.id) ?? []}
        />
      )}
      <p className={styles.actions}>
        <button type="submit">{translate('apply')}</button>
        <button type="button" onClick={onCancel}>
          {translate('cancel')}
        </button>
      </p>
    </form>
  );
}
