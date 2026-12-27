// Lists, adds, changes and deletes the entries of a plain list.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate } from './i18n';
import { reasons, type Named } from './indexers';
import { Modal } from './Modal';
import type { Entry, FieldSpec, Resource } from './resources';
import { useApi } from './useApi';

const words = (value: unknown) => (Array.isArray(value) ? value.join(', ') : String(value ?? ''));

function Input({ spec, value, tags }: { spec: FieldSpec; value: unknown; tags: Named[] }) {
  const label = translate(spec.label);
  if (spec.type === 'boolean') {
    return (
      <label>
        <input type="checkbox" name={spec.name} defaultChecked={value === true} />
        {label}
      </label>
    );
  }
  let input;
  if (spec.type === 'tags') {
    input = (
      <select name={spec.name} multiple defaultValue={(value as number[]).map(String)}>
        {tags.map((tag) => (
          <option key={tag.id} value={tag.id}>
            {tag.label}
          </option>
        ))}
      </select>
    );
  } else if (spec.type === 'choice') {
    input = (
      <select name={spec.name} defaultValue={String(value)}>
        {spec.choices!.map((choice) => (
          <option key={choice}>{choice}</option>
        ))}
      </select>
    );
  } else {
    input = (
      <input
        name={spec.name}
        type={spec.type === 'number' ? 'number' : 'text'}
        defaultValue={words(value)}
      />
    );
  }
  return (
    <label>
      {label}
      {input}
    </label>
  );
}

function read(spec: FieldSpec, data: FormData): unknown {
  if (spec.type === 'boolean') return data.has(spec.name);
  if (spec.type === 'tags') return data.getAll(spec.name).map(Number);
  const value = data.get(spec.name) as string;
  if (spec.type === 'number') return Number(value);
  if (spec.type !== 'list') return value;
  return value
    .split(',')
    .map((word) => word.trim())
    .filter(Boolean);
}

export function ResourceList({ base, resource }: { base: string; resource: Resource }) {
  const url = `${base}/${resource.path}`;
  const entries = useApi<Entry[] | { records: Entry[] }>(
    `${base}/${resource.list ?? resource.path}`,
  );
  const tags = useApi<Named[]>(`${base}/tag`);
  const schema = useApi<Entry>(resource.schema ? `${url}/schema` : `${base}/tag`);
  const [chosen, setChosen] = useState<number[]>([]);
  const { run, message } = useActions();
  const [editing, setEditing] = useState<Entry>();
  const [errors, setErrors] = useState<string[]>([]);

  const data = entries.data;
  const list = data && (Array.isArray(data) ? data : data.records);
  const sorted = resource.ordered
    ? list?.toSorted((a, b) => Number(a.order) - Number(b.order))
    : list;
  const name = (entry: Entry) => words(entry[resource.fields[0]!.name]) || String(entry.id);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = {
      ...editing,
      ...Object.fromEntries(resource.fields.map((spec) => [spec.name, read(spec, form)])),
    };
    try {
      await request(
        editing!.id ? `${url}/${editing!.id}` : url,
        body,
        editing!.id ? 'PUT' : 'POST',
      );
      setEditing(undefined);
      await entries.reload();
    } catch (error) {
      setErrors([translate('actionFailed'), ...reasons(error)]);
    }
  }

  const act = (action: () => Promise<unknown>) =>
    void run(async () => {
      await action();
      await entries.reload();
    });
  const open = (entry: Entry) => {
    setErrors([]);
    setEditing(entry);
  };

  return (
    <section className={styles.section} aria-label={translate(resource.title)}>
      <h2>{translate(resource.title)}</h2>
      <button
        type="button"
        onClick={() =>
          open({ ...((resource.schema && schema.data) || resource.template), id: undefined })
        }
      >
        {translate('add')}
      </button>
      {resource.bulk && chosen.length > 0 && (
        <button
          type="button"
          onClick={() => {
            const count = String(chosen.length);
            if (!window.confirm(translate('confirmDeleteSelected', { count }))) return;
            act(async () => {
              await request(`${url}/bulk`, { ids: chosen }, 'DELETE');
              setChosen([]);
            });
          }}
        >
          {translate('deleteSelected')}
        </button>
      )}
      {message}
      {entries.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!list && !entries.failed && <p>{translate('loading')}</p>}
      {list?.length === 0 && <p>{translate('nothingConfigured')}</p>}
      <ul className={styles.list}>
        {sorted?.map((entry, index) => (
          <li key={entry.id}>
            {resource.bulk && (
              <input
                type="checkbox"
                aria-label={translate('selectName', { name: name(entry) })}
                checked={chosen.includes(entry.id!)}
                onChange={(event) =>
                  setChosen(
                    event.target.checked
                      ? [...chosen, entry.id!]
                      : chosen.filter((id) => id !== entry.id),
                  )
                }
              />
            )}
            <strong>{name(entry)}</strong>{' '}
            {resource.fields
              .slice(1)
              .filter((spec) => spec.type !== 'tags' && words(entry[spec.name]))
              .map((spec) =>
                spec.type === 'boolean'
                  ? entry[spec.name]
                    ? translate(spec.label)
                    : ''
                  : `${translate(spec.label)}: ${words(entry[spec.name])}`,
              )
              .filter(Boolean)
              .join(' · ')}{' '}
            {resource.ordered && index > 0 && (
              <button
                type="button"
                aria-label={translate('moveUpName', { name: name(entry) })}
                onClick={() => {
                  // It goes after the one two places above, or first.
                  const after = sorted[index - 2]?.id;
                  const query = after ? `?after=${after}` : '';
                  act(() => request(`${url}/reorder/${entry.id}${query}`, undefined, 'PUT'));
                }}
              >
                ↑
              </button>
            )}
            <button
              type="button"
              aria-label={translate('editName', { name: name(entry) })}
              onClick={() => open(entry)}
            >
              {translate('edit')}
            </button>
            {!resource.bulk && (
              <button
                type="button"
                aria-label={translate('cloneName', { name: name(entry) })}
                onClick={() => open({ ...entry, id: undefined })}
              >
                {translate('clone')}
              </button>
            )}
            <button
              type="button"
              aria-label={translate('deleteName', { name: name(entry) })}
              onClick={() => {
                if (!window.confirm(translate('confirmDeleteNamed', { name: name(entry) }))) return;
                act(() => request(`${url}/${entry.id}`, undefined, 'DELETE'));
              }}
            >
              {translate('delete')}
            </button>
          </li>
        ))}
      </ul>
      {editing && (
        <Modal title={translate(resource.title)} onClose={() => setEditing(undefined)}>
          <form onSubmit={(event) => void save(event)}>
            <div className={styles.fields}>
              {resource.fields.map((spec) => (
                <Input
                  key={spec.name}
                  spec={spec}
                  value={editing[spec.name]}
                  tags={tags.data ?? []}
                />
              ))}
            </div>
            <button type="submit">{translate('save')}</button>
            {errors.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </form>
        </Modal>
      )}
    </section>
  );
}
