// What the indexers offer for an episode, a season or a movie, to choose from.
import { useState } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { formatSize } from './library';
import { Modal } from './Modal';
import { useApi } from './useApi';

export type Target =
  | { episodeId: number }
  | { seriesId: number; seasonNumber: number }
  | { movieId: number };

interface Quality {
  quality?: { name?: string };
}

// Sonarr v4 and Radarr describe a release flat; Sonarr v5 splits it.
interface Release {
  guid: string;
  indexerId: number;
  indexer?: string;
  title: string;
  size: number;
  age: number;
  protocol: string;
  seeders?: number;
  leechers?: number;
}

interface Found extends Partial<Release> {
  release?: Release;
  parsedInfo?: { quality?: Quality };
  quality?: Quality;
  languages?: { name: string }[];
  customFormatScore?: number;
  downloadAllowed?: boolean;
  decision?: { rejections: { message: string }[] };
  rejections?: string[];
}

function normalize(found: Found) {
  return {
    ...((found.release ?? found) as Release),
    quality: (found.parsedInfo ?? found).quality?.quality?.name,
    languages: found.languages?.map((language) => language.name).join(', '),
    score: found.customFormatScore,
    allowed: found.downloadAllowed !== false,
    rejections:
      found.decision?.rejections.map((rejection) => rejection.message) ?? found.rejections ?? [],
  };
}

interface Props {
  base: string;
  version: string;
  target: Target;
}

function Row({
  base,
  version,
  target,
  release,
}: Props & { release: ReturnType<typeof normalize> }) {
  const { run, message } = useActions();

  const grab = () => {
    if (!release.allowed && !window.confirm(translate('confirmGrab', { title: release.title }))) {
      return;
    }
    const { guid, indexerId } = release;
    // Sonarr v5 names what was searched apart from the release.
    const body =
      version === 'v5' ? { guid, indexerId, searchInfo: target } : { guid, indexerId, ...target };
    void run(() => request(`${base}/release`, body));
  };

  return (
    <tr>
      <td>{translate('days', { count: String(release.age) })}</td>
      <td>
        {release.title}
        <br />
        <small>{[release.protocol, release.indexer].filter(Boolean).join(' · ')}</small>
      </td>
      <td>{formatSize(release.size)}</td>
      <td>{release.seeders !== undefined && `↑ ${release.seeders} ↓ ${release.leechers ?? 0}`}</td>
      <td>{release.languages}</td>
      <td>{release.quality}</td>
      <td>{release.score}</td>
      <td>
        {release.rejections.length > 0 && (
          <ul className={styles.list}>
            {release.rejections.map((rejection) => (
              <li key={rejection}>⚠ {rejection}</li>
            ))}
          </ul>
        )}
      </td>
      <td>
        <button
          type="button"
          aria-label={translate('grabRelease', { title: release.title })}
          onClick={grab}
        >
          {translate('grab')}
        </button>
        {message}
      </td>
    </tr>
  );
}

function Releases(props: Props) {
  const query = new URLSearchParams(
    Object.entries(props.target).map(([name, value]) => [name, String(value)]),
  );
  const { data, failed } = useApi<Found[]>(`${props.base}/release?${query}`);

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('searchingIndexers')}</p>;
  if (data.length === 0) return <p>{translate('noRelease')}</p>;

  const columns = [
    'columnAge',
    'columnTitle',
    'columnSize',
    'columnPeers',
    'columnLanguages',
    'columnQuality',
    'columnScore',
    'columnRejections',
    'columnActions',
  ] as const;
  return (
    <div className={styles.scroll}>
      <table className={`${styles.table} ${styles.pinned}`}>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column}>{translate(column)}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.map(normalize).map((release) => (
            <Row key={`${release.indexerId}-${release.guid}`} {...props} release={release} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function InteractiveSearch({ label, ...props }: Props & { label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={label} onClick={() => setOpen(true)}>
        {translate('interactiveSearch')}
      </button>
      {open && (
        <Modal wide title={label} onClose={() => setOpen(false)}>
          <Releases {...props} />
        </Modal>
      )}
    </>
  );
}
