// The files found in a folder or a download, to correct and import.
import { useState } from 'react';

import { command } from './actions';
import { request } from './api';
import { CandidateEditor } from './CandidateEditor';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { formatSize } from './library';
import {
  episodeNumbers,
  fileName,
  problem,
  reprocessing,
  split,
  type Candidate,
  type ImportMode,
} from './manualImport';
import { useApi } from './useApi';

interface Props {
  base: string;
  version: string;
  series: boolean;
  source: { folder: string } | { downloadId: string };
}

function address(version: string, source: Props['source']): string {
  const parameters = new URLSearchParams({ filterExistingFiles: 'true' });
  if ('folder' in source) parameters.set('folder', source.folder);
  else parameters.set(version === 'v5' ? 'downloadIds' : 'downloadId', source.downloadId);
  return `manualimport?${parameters}`;
}

export function ImportCandidates({ base, version, series, source }: Props) {
  const { data, failed } = useApi<Candidate[]>(`${base}/${address(version, source)}`);
  // What the user corrected, kept apart from what was found.
  const [edited, setEdited] = useState<Record<number, Candidate>>({});
  const [selected, setSelected] = useState<number[]>([]);
  const [editing, setEditing] = useState<number>();
  const [mode, setMode] = useState<ImportMode | ''>('downloadId' in source ? 'auto' : '');
  const [message, setMessage] = useState('');

  if (failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  if (!data) return <p>{translate('loading')}</p>;
  if (data.length === 0) return <p>{translate('noFileFound')}</p>;

  const files = data.map((file) => edited[file.id] ?? file);
  const chosen = files.filter((file) => selected.includes(file.id));
  const current = files.find((file) => file.id === editing);

  async function apply(file: Candidate) {
    setEditing(undefined);
    setEdited((values) => ({ ...values, [file.id]: file }));
    try {
      const [answer] = await request<Partial<Candidate>[]>(`${base}/manualimport`, [
        reprocessing(file, series),
      ]);
      // The application judges the file again; the choices of the user stay.
      setEdited((values) => ({
        ...values,
        [file.id]: {
          ...file,
          rejections: answer?.rejections ?? [],
          ...(answer?.episodes?.length && { episodes: answer.episodes }),
        },
      }));
    } catch {
      setMessage(translate('actionFailed'));
    }
  }

  async function importFiles() {
    const found = mode ? problem(chosen, series) : translate('noImportMode');
    if (found) {
      setMessage(`✗ ${found}`);
      return;
    }
    const { imports, changes } = split(chosen, data!, series);
    try {
      if (changes.length > 0) {
        await request(`${base}/${series ? 'episodefile' : 'moviefile'}/bulk`, changes, 'PUT');
      }
      if (imports.length > 0) {
        await command(base, 'ManualImport', { files: imports, importMode: mode });
      }
      setSelected([]);
      setMessage(translate('actionDone'));
    } catch {
      setMessage(translate('actionFailed'));
    }
  }

  return (
    <>
      <div className={styles.scroll}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th>
                <input
                  type="checkbox"
                  aria-label={translate('selectAll')}
                  checked={chosen.length === files.length}
                  onChange={(event) =>
                    setSelected(event.target.checked ? files.map((file) => file.id) : [])
                  }
                />
              </th>
              <th>{translate('columnPath')}</th>
              <th>{translate(series ? 'typeSeries' : 'typeMovie')}</th>
              {series && <th>{translate('episodes')}</th>}
              <th>{translate('columnQuality')}</th>
              <th>{translate('columnLanguages')}</th>
              <th>{translate('columnReleaseGroup')}</th>
              <th>{translate('columnSize')}</th>
              <th>{translate('columnRejections')}</th>
              <th>{translate('columnActions')}</th>
            </tr>
          </thead>
          <tbody>
            {files.map((file) => (
              <tr key={file.id}>
                <td>
                  <input
                    type="checkbox"
                    aria-label={translate('select', { name: fileName(file) })}
                    checked={selected.includes(file.id)}
                    onChange={(event) =>
                      setSelected(
                        event.target.checked
                          ? [...selected, file.id]
                          : selected.filter((id) => id !== file.id),
                      )
                    }
                  />
                </td>
                <td className={styles.path}>{fileName(file)}</td>
                <td>{(series ? file.series : file.movie)?.title}</td>
                {series && <td>{episodeNumbers(file.episodes)}</td>}
                <td>{file.quality?.quality.name}</td>
                <td>{file.languages?.map((language) => language.name).join(', ')}</td>
                <td>{file.releaseGroup}</td>
                <td>{formatSize(file.size)}</td>
                <td>
                  {file.rejections?.map((rejection) => (
                    <div key={rejection.message ?? rejection.reason}>
                      ⚠ {rejection.message ?? rejection.reason}
                    </div>
                  ))}
                </td>
                <td>
                  <button
                    type="button"
                    aria-label={translate('editName', { name: fileName(file) })}
                    onClick={() => setEditing(file.id)}
                  >
                    {translate('edit')}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {current && (
        <CandidateEditor
          key={current.id}
          base={base}
          series={series}
          file={current}
          onApply={(file) => void apply(file)}
          onCancel={() => setEditing(undefined)}
        />
      )}
      <div className={styles.actions}>
        {'folder' in source && (
          <label>
            {translate('importMode')}
            <select value={mode} onChange={(event) => setMode(event.target.value as ImportMode)}>
              <option value="" disabled>
                {translate('choose')}
              </option>
              <option value="move">{translate('importMove')}</option>
              <option value="copy">{translate('importCopy')}</option>
            </select>
          </label>
        )}
        <button type="button" disabled={chosen.length === 0} onClick={() => void importFiles()}>
          {translate('importSelected')}
        </button>
      </div>
      <p aria-live="polite">{message}</p>
    </>
  );
}
