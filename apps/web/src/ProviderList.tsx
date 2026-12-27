// The providers of one kind on one instance, and what can be done to them.
import { useState } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { masked, type Named } from './indexers';
import { ProviderEditor } from './ProviderEditor';
import { AddProvider, BulkProviders } from './ProviderDialogs';
import { applies, type Provider, type Section } from './providers';
import { SelectBox } from './SelectBox';
import { TableFrame } from './TableFrame';
import { useApi } from './useApi';

type Dialog = { kind: 'add' } | { kind: 'bulk' } | { kind: 'edit'; provider: Provider };

// A copy starts without the secrets: they belong to the original.
const copy = (provider: Provider): Provider => ({
  ...provider,
  id: 0,
  name: translate('copyName', { name: provider.name }),
  fields: provider.fields.map((field) =>
    String(field.value).includes(masked) ? { ...field, value: '' } : field,
  ),
});

export function ProviderList(props: { base: string; path: string; section: Section }) {
  const { base, path, section } = props;
  const url = `${base}/${path}`;
  const providers = useApi<Provider[]>(url);
  const tags = useApi<Named[]>(`${base}/tag`, ['tag']);
  const { run, message } = useActions();
  const [selected, setSelected] = useState<number[]>([]);
  const [dialog, setDialog] = useState<Dialog>();
  const [outcome, setOutcome] = useState('');

  const list = providers.data ?? [];
  const chosen = list.filter((provider) => selected.includes(provider.id));
  const ids = chosen.map((provider) => provider.id);
  const count = { count: String(ids.length) };

  const changed = async () => {
    setDialog(undefined);
    setSelected([]);
    await providers.reload();
  };

  const remove = (question: string, target: string, body?: object) => {
    if (!window.confirm(question)) return;
    void run(async () => {
      await request(target, body, 'DELETE');
      await changed();
    });
  };

  async function testAll() {
    setOutcome(translate('loading'));
    let results: { id: number; validationFailures: unknown[] }[];
    try {
      results = await request(`${url}/testall`, undefined, 'POST');
    } catch (error) {
      // The applications refuse the whole request when one test fails.
      results = (error as { body?: typeof results }).body ?? [];
      if (!Array.isArray(results)) results = [];
    }
    const failed = results.filter((result) => result.validationFailures.length > 0);
    const names = failed.map((result) => list.find((p) => p.id === result.id)?.name ?? result.id);
    if (failed.length > 0) setOutcome(`✗ ${translate('testsFailed', { names: names.join(', ') })}`);
    else setOutcome(translate(results.length > 0 ? 'testPassed' : 'actionFailed'));
  }

  // What is turned on, in words.
  const summary = (provider: Provider) =>
    section.settings
      .filter((setting) => applies(setting, provider))
      .flatMap((setting) => {
        const value = provider[setting.name];
        if (setting.type === 'boolean') return value ? [translate(setting.label)] : [];
        return setting.type === 'choice' ? [`${translate(setting.label)}: ${String(value)}`] : [];
      })
      .join(', ');

  return (
    <>
      <div className={styles.actions}>
        {!section.fixed && (
          <>
            <button type="button" onClick={() => setDialog({ kind: 'add' })}>
              {translate('add')}
            </button>
            <button type="button" onClick={() => void testAll()}>
              {translate('testAll')}
            </button>
          </>
        )}
        {section.bulk && (
          <>
            <button
              type="button"
              disabled={ids.length === 0}
              onClick={() => setDialog({ kind: 'bulk' })}
            >
              {translate('indexerEditSelected', count)}
            </button>
            <button
              type="button"
              disabled={ids.length === 0}
              onClick={() =>
                remove(translate('confirmDeleteSelected', count), `${url}/bulk`, { ids })
              }
            >
              {translate('deleteSelectedCount', count)}
            </button>
          </>
        )}
      </div>
      {message}
      <p aria-live="polite">{outcome}</p>
      {providers.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!providers.data && !providers.failed && <p>{translate('loading')}</p>}
      {providers.data && list.length === 0 && <p>{translate('nothingConfigured')}</p>}
      {list.length > 0 && (
        <TableFrame
          columns={['columnName', 'columnType', 'columnOptions', 'columnTags', 'columnActions']}
        >
          {list.map((provider) => {
            const name = provider.name;
            return (
              <tr key={provider.id}>
                <td>
                  <SelectBox
                    id={provider.id}
                    name={name}
                    selected={selected}
                    onChange={setSelected}
                  />
                </td>
                <td>
                  {name}
                  {section.path === 'indexer' && name.endsWith(' (Prowlarr)') && (
                    <small> {translate('syncedByProwlarr')}</small>
                  )}
                </td>
                <td>{provider.implementationName}</td>
                <td>{summary(provider)}</td>
                <td>
                  {provider.tags
                    ?.map((id) => tags.data?.find((tag) => tag.id === id)?.label)
                    .join(', ')}
                </td>
                <td>
                  <button
                    type="button"
                    aria-label={translate('editName', { name })}
                    onClick={() => setDialog({ kind: 'edit', provider })}
                  >
                    {translate('edit')}
                  </button>
                  {!section.fixed && (
                    <>
                      <button
                        type="button"
                        aria-label={translate('cloneName', { name })}
                        onClick={() => setDialog({ kind: 'edit', provider: copy(provider) })}
                      >
                        {translate('clone')}
                      </button>
                      <button
                        type="button"
                        aria-label={translate('deleteName', { name })}
                        onClick={() =>
                          remove(translate('confirmDeleteNamed', { name }), `${url}/${provider.id}`)
                        }
                      >
                        {translate('delete')}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </TableFrame>
      )}
      {dialog?.kind === 'add' && (
        <AddProvider
          url={url}
          onClose={() => setDialog(undefined)}
          onChoose={(provider) => setDialog({ kind: 'edit', provider })}
        />
      )}
      {dialog?.kind === 'edit' && (
        <ProviderEditor
          base={base}
          path={path}
          section={section}
          provider={dialog.provider}
          onClose={() => setDialog(undefined)}
          onSaved={() => void changed()}
        />
      )}
      {dialog?.kind === 'bulk' && (
        <BulkProviders
          base={base}
          path={path}
          section={section}
          sample={chosen[0]!}
          ids={ids}
          onClose={() => setDialog(undefined)}
          onSaved={() => void changed()}
        />
      )}
    </>
  );
}
