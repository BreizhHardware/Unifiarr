// The saved filters of the library: listed, built, changed and deleted.
import { useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import {
  choices,
  fields,
  operators,
  type Condition,
  type Field,
  type SavedFilter,
} from './customFilters';
import { translate, type TranslationKey } from './i18n';
import type { Title } from './library';
import { Modal } from './Modal';
import styles from './LibraryPage.module.css';

interface Draft {
  id?: number;
  label: string;
  conditions: Condition[];
}

const blank = (): Condition => ({ field: 'title', operator: 'contains', value: '' });

// The first value a field can be compared with.
function start(titles: Title[], field: Field): Condition {
  const { kind } = fields[field];
  const value =
    kind === 'flag' ? 'true' : kind === 'choice' ? (choices(titles, field)[0] ?? '') : '';
  return { field, operator: operators[kind][0]!, value };
}

function Row(props: {
  titles: Title[];
  condition: Condition;
  onChange: (condition: Condition) => void;
  onRemove?: () => void;
}) {
  const { condition, onChange } = props;
  const { kind } = fields[condition.field];
  const set = (value: string) => onChange({ ...condition, value });
  const options: [string, string][] =
    kind === 'flag'
      ? [
          ['true', translate('yes')],
          ['false', translate('no')],
        ]
      : choices(props.titles, condition.field).map((value) => [value, value]);
  return (
    <div className={styles.condition}>
      <select
        aria-label={translate('filterField')}
        value={condition.field}
        onChange={(event) => onChange(start(props.titles, event.target.value as Field))}
      >
        {Object.entries(fields).map(([field, { label }]) => (
          <option key={field} value={field}>
            {translate(label)}
          </option>
        ))}
      </select>
      <select
        aria-label={translate('filterOperator')}
        value={condition.operator}
        onChange={(event) =>
          onChange({ ...condition, operator: event.target.value as Condition['operator'] })
        }
      >
        {operators[kind].map((operator) => (
          <option key={operator} value={operator}>
            {translate(`operator_${operator}` as TranslationKey)}
          </option>
        ))}
      </select>
      {kind === 'choice' || kind === 'flag' ? (
        <select
          aria-label={translate('filterValue')}
          value={condition.value}
          onChange={(event) => set(event.target.value)}
        >
          {options.map(([value, text]) => (
            <option key={value} value={value}>
              {text}
            </option>
          ))}
        </select>
      ) : (
        <input
          aria-label={translate('filterValue')}
          type={kind === 'text' ? 'text' : 'number'}
          step="any"
          required
          value={condition.value}
          onChange={(event) => set(event.target.value)}
        />
      )}
      {props.onRemove && (
        <button type="button" onClick={props.onRemove}>
          {translate('remove')}
        </button>
      )}
    </div>
  );
}

interface Props {
  titles: Title[];
  filters: SavedFilter[];
  onSaved: (filter: SavedFilter) => Promise<void>;
  onDeleted: (id: number) => Promise<void>;
  onClose: () => void;
}

export function FilterEditor({ titles, filters, onSaved, onDeleted, onClose }: Props) {
  const [draft, setDraft] = useState<Draft>();
  const { run, message } = useActions();

  const save = (event: FormEvent) => {
    event.preventDefault();
    const { id, label, conditions } = draft!;
    void run(async () => {
      const saved = await request<SavedFilter>(
        id ? `filters/${id}` : 'filters',
        { label, conditions },
        id ? 'PUT' : 'POST',
      );
      await onSaved(saved);
      setDraft(undefined);
    });
  };
  const remove = (filter: SavedFilter) => {
    if (!window.confirm(translate('filterDeleteConfirm', { name: filter.label }))) return;
    void run(async () => {
      await request(`filters/${filter.id}`, undefined, 'DELETE');
      await onDeleted(filter.id);
    });
  };
  const replace = (conditions: Condition[]) => setDraft({ ...draft!, conditions });

  return (
    <Modal title={translate('customFilters')} onClose={onClose} wide>
      {message}
      {draft ? (
        <form onSubmit={save}>
          <label className={styles.name}>
            {translate('filterLabel')}
            <input
              required
              value={draft.label}
              onChange={(event) => setDraft({ ...draft, label: event.target.value })}
            />
          </label>
          {draft.conditions.map((condition, index) => (
            <Row
              key={index}
              titles={titles}
              condition={condition}
              onChange={(next) =>
                replace(draft.conditions.map((other, at) => (at === index ? next : other)))
              }
              onRemove={
                draft.conditions.length > 1
                  ? () => replace(draft.conditions.filter((_, at) => at !== index))
                  : undefined
              }
            />
          ))}
          <div className={styles.condition}>
            <button type="button" onClick={() => replace([...draft.conditions, blank()])}>
              {translate('filterAddCondition')}
            </button>
            <button type="submit">{translate('save')}</button>
            <button type="button" onClick={() => setDraft(undefined)}>
              {translate('cancel')}
            </button>
          </div>
        </form>
      ) : (
        <>
          {filters.length === 0 && <p>{translate('filterNone')}</p>}
          <ul className={styles.filters}>
            {filters.map((filter) => (
              <li key={filter.id}>
                <span>{filter.label}</span>
                <button
                  type="button"
                  aria-label={`${translate('edit')} · ${filter.label}`}
                  onClick={() => setDraft(filter)}
                >
                  {translate('edit')}
                </button>
                <button
                  type="button"
                  aria-label={`${translate('delete')} · ${filter.label}`}
                  onClick={() => remove(filter)}
                >
                  {translate('delete')}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={() => setDraft({ label: '', conditions: [blank()] })}>
            {translate('filterNew')}
          </button>
        </>
      )}
    </Modal>
  );
}
