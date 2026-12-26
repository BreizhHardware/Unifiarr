// Searches the indexers by hand and downloads what was found.
import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';

import { useActions } from './actions';
import { ApiError, request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import type { Category, Indexer } from './indexers';
import { formatSize } from './library';
import { SelectBox } from './SelectBox';
import { TableFrame } from './TableFrame';
import { useApi } from './useApi';

interface Release {
  guid: string;
  indexerId: number;
  indexer: string;
  title: string;
  size: number;
  age: number;
  protocol: string;
  seeders?: number;
  leechers?: number;
  categories?: Category[];
  // Addresses of this server, which fetches the file.
  downloadUrl?: string;
  magnetUrl?: string;
}

const types: [string, TranslationKey][] = [
  ['search', 'typeSearch'],
  ['tvsearch', 'typeTv'],
  ['movie', 'typeFilm'],
  ['music', 'typeMusic'],
  ['book', 'typeBook'],
];

function Results({ base, path }: { base: string; path: string }) {
  const { data, failed } = useApi<Release[]>(path);
  const [selected, setSelected] = useState<string[]>([]);
  const { run, message } = useActions();
  const [reason, setReason] = useState('');
  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  if (data.length === 0) return <p>{translate('noRelease')}</p>;
  // Only these two identify what Prowlarr found.
  const identify = ({ guid, indexerId }: Release) => ({ guid, indexerId });
  const chosen = data.filter((release) => selected.includes(release.guid));
  // Prowlarr says why it could not send a release, a missing client for instance.
  const send = (path: string, body: object, done: () => void = () => {}) => {
    setReason('');
    void run(async () => {
      try {
        await request(`${base}/${path}`, body);
      } catch (error) {
        const answer = error instanceof ApiError ? (error.body as { message?: string }) : undefined;
        setReason(answer?.message ?? '');
        throw error;
      }
      done();
    });
  };
  return (
    <>
      <div className={styles.actions}>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() => send('search/bulk', chosen.map(identify), () => setSelected([]))}
        >
          {translate('grabSelected', { count: String(chosen.length) })}
        </button>
      </div>
      {message}
      {reason && <p>{reason}</p>}
      <TableFrame
        columns={[
          'columnProtocol',
          'columnAge',
          'columnTitle',
          'columnIndexer',
          'columnSize',
          'columnSeedLeech',
          'columnCategories',
          'columnActions',
        ]}
      >
        {data.map((release) => (
          <tr key={`${release.indexerId} ${release.guid}`}>
            <td>
              <SelectBox
                id={release.guid}
                name={release.title}
                selected={selected}
                onChange={setSelected}
              />
            </td>
            <td>{release.protocol}</td>
            <td>{translate('ageDays', { count: String(release.age) })}</td>
            <td className={styles.path}>{release.title}</td>
            <td>{release.indexer}</td>
            <td>{formatSize(release.size)}</td>
            <td>
              {release.protocol === 'torrent' &&
                `${release.seeders ?? 0} / ${release.leechers ?? 0}`}
            </td>
            <td>
              {release.categories
                ?.map((category) => category.name)
                .filter(Boolean)
                .join(', ')}
            </td>
            <td>
              <button
                type="button"
                aria-label={translate('grabName', { name: release.title })}
                onClick={() => send('search', identify(release))}
              >
                {translate('grab')}
              </button>
              {release.downloadUrl && (
                <a
                  href={release.downloadUrl}
                  download={`${release.title}.${release.protocol === 'torrent' ? 'torrent' : 'nzb'}`}
                  aria-label={translate('saveName', { name: release.title })}
                >
                  {translate('saveFile')}
                </a>
              )}
              {release.magnetUrl && (
                <a
                  href={release.magnetUrl}
                  aria-label={translate('magnetName', { name: release.title })}
                >
                  {translate('magnet')}
                </a>
              )}
            </td>
          </tr>
        ))}
      </TableFrame>
    </>
  );
}

export function ProwlarrSearch({ base }: { base: string }) {
  const indexers = useApi<Indexer[]>(`${base}/indexer`);
  const categories = useApi<Category[]>(`${base}/indexer/categories`);
  const [address] = useSearchParams();
  const [search, setSearch] = useState(() => (address.has('query') ? address.toString() : ''));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parameters = new URLSearchParams();
    for (const [name, value] of data) parameters.append(name, value as string);
    // A new number searches again, even for the same words.
    parameters.set('limit', '100');
    setSearch(parameters.toString());
  }

  return (
    <>
      <form className={styles.actions} onSubmit={submit}>
        <label>
          {translate('searchQuery')}
          <input name="query" defaultValue={address.get('query') ?? ''} />
        </label>
        <label>
          {translate('searchType')}
          <select name="type" defaultValue={address.get('type') ?? 'search'}>
            {types.map(([value, label]) => (
              <option key={value} value={value}>
                {translate(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('searchIndexers')}
          <select name="indexerIds" multiple>
            <option value="-2">{translate('allTorrents')}</option>
            <option value="-1">{translate('allUsenet')}</option>
            {indexers.data?.map((indexer) => (
              <option key={indexer.id} value={indexer.id}>
                {indexer.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('categories')}
          <select name="categories" multiple>
            {categories.data
              ?.flatMap((category) => [category, ...(category.subCategories ?? [])])
              .map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
          </select>
        </label>
        <button type="submit">{translate('tabSearch')}</button>
      </form>
      {search && <Results key={search} base={base} path={`${base}/search?${search}`} />}
    </>
  );
}
