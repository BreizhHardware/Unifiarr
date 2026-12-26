// The indexers of one Prowlarr, and what can be done to them.
import { useState } from 'react';

import { command, useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { AddIndexer } from './AddIndexer';
import { BulkIndexers } from './BulkIndexers';
import { IndexerForm } from './IndexerForm';
import { IndexerInfo } from './IndexerInfo';
import { clone, type Indexer, type Named } from './indexers';
import { SelectBox } from './SelectBox';
import { TableFrame } from './TableFrame';
import { useApi } from './useApi';

interface Status {
  indexerId: number;
  disabledTill?: string;
}

type Dialog = { kind: 'add' } | { kind: 'bulk' } | { kind: 'edit' | 'info'; indexer: Indexer };

export function IndexerList({ base }: { base: string }) {
  const indexers = useApi<Indexer[]>(`${base}/indexer`, ['indexer']);
  const statuses = useApi<Status[]>(`${base}/indexerstatus`, ['indexerstatus']);
  const profiles = useApi<Named[]>(`${base}/appprofile`);
  const tags = useApi<Named[]>(`${base}/tag`, ['tag']);
  const { run, message } = useActions();
  const [selected, setSelected] = useState<number[]>([]);
  const [dialog, setDialog] = useState<Dialog>();
  const [outcome, setOutcome] = useState('');

  const list = indexers.data ?? [];
  const chosen = list
    .filter((indexer) => selected.includes(indexer.id))
    .map((indexer) => indexer.id);
  const nameOf = (id: number) => list.find((indexer) => indexer.id === id)?.name ?? String(id);

  const changed = async () => {
    setDialog(undefined);
    setSelected([]);
    await indexers.reload();
  };

  const remove = (question: string, path: string, body?: object) => {
    if (!window.confirm(question)) return;
    void run(async () => {
      await request(`${base}/${path}`, body, 'DELETE');
      await changed();
    });
  };

  async function testAll() {
    setOutcome(translate('loading'));
    let results: { id: number; validationFailures: unknown[] }[];
    try {
      results = await request(`${base}/indexer/testall`, undefined, 'POST');
    } catch (error) {
      // Prowlarr refuses the whole request when one test fails.
      results = (error as { body?: typeof results }).body ?? [];
      if (!Array.isArray(results)) results = [];
    }
    const failed = results.filter((result) => result.validationFailures.length > 0);
    if (failed.length > 0) {
      setOutcome(
        `✗ ${translate('testsFailed', { names: failed.map((result) => nameOf(result.id)).join(', ') })}`,
      );
    } else {
      setOutcome(results.length > 0 ? translate('testPassed') : translate('actionFailed'));
    }
  }

  return (
    <>
      <div className={styles.actions}>
        <button type="button" onClick={() => setDialog({ kind: 'add' })}>
          {translate('addIndexer')}
        </button>
        <button type="button" onClick={() => void testAll()}>
          {translate('testAll')}
        </button>
        <button
          type="button"
          onClick={() =>
            void run(() => command(base, 'ApplicationIndexerSync', { forceSync: true }))
          }
        >
          {translate('syncApplications')}
        </button>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() => setDialog({ kind: 'bulk' })}
        >
          {translate('indexerEditSelected', { count: String(chosen.length) })}
        </button>
        <button
          type="button"
          disabled={chosen.length === 0}
          onClick={() =>
            remove(
              translate('confirmDeleteIndexers', { count: String(chosen.length) }),
              'indexer/bulk',
              { ids: chosen },
            )
          }
        >
          {translate('deleteSelectedCount', { count: String(chosen.length) })}
        </button>
      </div>
      {message}
      <p aria-live="polite">{outcome}</p>
      {indexers.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!indexers.data && !indexers.failed && <p>{translate('loading')}</p>}
      {indexers.data && list.length === 0 && <p>{translate('noIndexer')}</p>}
      {list.length > 0 && (
        <TableFrame
          columns={[
            'columnName',
            'columnStatus',
            'columnProtocol',
            'columnPrivacy',
            'columnPriority',
            'columnSyncProfile',
            'columnTags',
            'columnActions',
          ]}
        >
          {list.map((indexer) => {
            const till = statuses.data?.find(
              (entry) => entry.indexerId === indexer.id,
            )?.disabledTill;
            const name = indexer.name;
            return (
              <tr key={indexer.id}>
                <td>
                  <SelectBox
                    id={indexer.id}
                    name={name}
                    selected={selected}
                    onChange={setSelected}
                  />
                </td>
                <td>{name}</td>
                <td>
                  {till ? (
                    <>✗ {translate('indexerFailing', { date: new Date(till).toLocaleString() })}</>
                  ) : indexer.enable ? (
                    <>✓ {translate('indexerEnabled')}</>
                  ) : (
                    <>○ {translate('indexerDisabled')}</>
                  )}
                </td>
                <td>{indexer.protocol}</td>
                <td>{indexer.privacy}</td>
                <td>{indexer.priority}</td>
                <td>
                  {profiles.data?.find((profile) => profile.id === indexer.appProfileId)?.name}
                </td>
                <td>
                  {indexer.tags
                    .map((id) => tags.data?.find((tag) => tag.id === id)?.label)
                    .join(', ')}
                </td>
                <td>
                  <button
                    type="button"
                    aria-label={translate('infoName', { name })}
                    onClick={() => setDialog({ kind: 'info', indexer })}
                  >
                    {translate('info')}
                  </button>
                  <button
                    type="button"
                    aria-label={translate('editName', { name })}
                    onClick={() => setDialog({ kind: 'edit', indexer })}
                  >
                    {translate('edit')}
                  </button>
                  <button
                    type="button"
                    aria-label={translate('cloneName', { name })}
                    onClick={() =>
                      setDialog({
                        kind: 'edit',
                        indexer: clone(indexer, translate('copyName', { name })),
                      })
                    }
                  >
                    {translate('clone')}
                  </button>
                  <button
                    type="button"
                    aria-label={translate('deleteName', { name })}
                    onClick={() =>
                      remove(translate('confirmDeleteIndexer', { name }), `indexer/${indexer.id}`)
                    }
                  >
                    {translate('delete')}
                  </button>
                </td>
              </tr>
            );
          })}
        </TableFrame>
      )}
      {dialog?.kind === 'add' && (
        <AddIndexer
          base={base}
          onClose={() => setDialog(undefined)}
          onChoose={(indexer) => setDialog({ kind: 'edit', indexer })}
        />
      )}
      {dialog?.kind === 'edit' && (
        <IndexerForm
          base={base}
          indexer={dialog.indexer}
          onClose={() => setDialog(undefined)}
          onSaved={() => void changed()}
        />
      )}
      {dialog?.kind === 'info' && (
        <IndexerInfo base={base} indexer={dialog.indexer} onClose={() => setDialog(undefined)} />
      )}
      {dialog?.kind === 'bulk' && (
        <BulkIndexers
          base={base}
          ids={chosen}
          onClose={() => setDialog(undefined)}
          onSaved={() => void changed()}
        />
      )}
    </>
  );
}
