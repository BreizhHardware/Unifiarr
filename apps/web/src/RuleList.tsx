// Custom formats and auto tagging rules: a name and conditions, which the
// applications describe in a schema.
import { useRef, useState, type FormEvent } from 'react';

import { useActions } from './actions';
import { request } from './api';
import styles from './DetailsPage.module.css';
import { translate, type TranslationKey } from './i18n';
import { reasons, type Field, type Named } from './indexers';
import { Modal } from './Modal';
import { ProviderField, read } from './ProviderField';
import { useApi } from './useApi';

export interface Condition {
  name: string;
  implementation: string;
  implementationName?: string;
  negate: boolean;
  required: boolean;
  fields: Field[];
}

export interface Rule {
  id?: number;
  name: string;
  includeCustomFormatWhenRenaming?: boolean;
  removeTagsAutomatically?: boolean;
  tags?: number[];
  specifications: Condition[];
}

export interface Kind {
  title: TranslationKey;
  path: string;
  // The yes or no setting of the rule itself.
  option: 'includeCustomFormatWhenRenaming' | 'removeTagsAutomatically';
  optionLabel: TranslationKey;
  tagged?: boolean;
  // Whether several rules can be changed or deleted at once.
  bulk?: boolean;
}

export const kinds: Record<string, Kind> = {
  formats: {
    title: 'customFormats',
    path: 'customformat',
    option: 'includeCustomFormatWhenRenaming',
    optionLabel: 'includeWhenRenaming',
    bulk: true,
  },
  autotagging: {
    title: 'autoTagging',
    path: 'autotagging',
    option: 'removeTagsAutomatically',
    optionLabel: 'removeTagsAutomatically',
    tagged: true,
  },
};

// The shared JSON of a rule, as the TRaSH Guides and the applications write it:
// the values of each condition by name.
export const exported = (rule: Rule) =>
  JSON.stringify(
    {
      ...rule,
      id: undefined,
      specifications: rule.specifications.map((condition) => ({
        name: condition.name,
        implementation: condition.implementation,
        negate: condition.negate,
        required: condition.required,
        fields: Object.fromEntries(condition.fields.map((field) => [field.name, field.value])),
      })),
    },
    null,
    2,
  );

// Reads a shared rule back into the fields of the schema.
export function imported(text: string, schema: Condition[]): Rule {
  const rule = JSON.parse(text) as Rule;
  return {
    ...rule,
    id: undefined,
    specifications: rule.specifications.map((condition) => {
      const known = schema.find((entry) => entry.implementation === condition.implementation)!;
      const given = condition.fields as Field[] | Record<string, unknown>;
      const values = Array.isArray(given)
        ? Object.fromEntries(given.map((field) => [field.name, field.value]))
        : given;
      return {
        ...condition,
        fields: known.fields.map((field) => ({
          ...field,
          value: values[field.name] ?? field.value,
        })),
      };
    }),
  };
}

function ConditionEditor(props: {
  condition: Condition;
  onSave: (condition: Condition) => void;
  onClose: () => void;
}) {
  const { condition } = props;
  const form = useRef<HTMLFormElement>(null);
  function save(event: FormEvent) {
    event.preventDefault();
    const element = form.current!;
    const data = new FormData(element);
    props.onSave({
      ...condition,
      name: data.get('name') as string,
      negate: data.has('negate'),
      required: data.has('required'),
      fields: condition.fields.map((field) => ({
        ...field,
        value: read(field, data, element.elements.namedItem(field.name) as Element | null),
      })),
    });
  }
  return (
    <Modal title={condition.implementationName ?? condition.name} onClose={props.onClose}>
      <form ref={form} onSubmit={save}>
        <div className={styles.fields}>
          <label>
            {translate('columnName')}
            <input name="name" required defaultValue={condition.name} />
          </label>
          <label>
            <input type="checkbox" name="negate" defaultChecked={condition.negate} />
            {translate('negate')}
          </label>
          <label>
            <input type="checkbox" name="required" defaultChecked={condition.required} />
            {translate('required')}
          </label>
          {condition.fields.map((field) => (
            <ProviderField key={field.name} field={field} />
          ))}
        </div>
        <button type="submit">{translate('apply')}</button>
      </form>
    </Modal>
  );
}

function RuleEditor(props: {
  base: string;
  kind: Kind;
  rule: Rule;
  schema: Condition[];
  onSaved: () => void;
  onClose: () => void;
}) {
  const { kind, schema } = props;
  const tags = useApi<Named[]>(`${props.base}/tag`);
  const [rule, setRule] = useState(props.rule);
  // The index of the condition being changed: one past the end for a new one.
  const [editing, setEditing] = useState<[number, Condition]>();
  const [errors, setErrors] = useState<string[]>([]);
  const url = `${props.base}/${kind.path}`;

  async function save(event: FormEvent) {
    event.preventDefault();
    try {
      await request(rule.id ? `${url}/${rule.id}` : url, rule, rule.id ? 'PUT' : 'POST');
      props.onSaved();
    } catch (error) {
      setErrors([translate('actionFailed'), ...reasons(error)]);
    }
  }

  return (
    <Modal wide title={rule.name || translate(kind.title)} onClose={props.onClose}>
      <form onSubmit={(event) => void save(event)}>
        <div className={styles.fields}>
          <label>
            {translate('columnName')}
            <input
              required
              value={rule.name}
              onChange={(event) => setRule({ ...rule, name: event.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={rule[kind.option] === true}
              onChange={(event) => setRule({ ...rule, [kind.option]: event.target.checked })}
            />
            {translate(kind.optionLabel)}
          </label>
          {kind.tagged && (
            <label>
              {translate('tags')}
              <select
                multiple
                value={rule.tags?.map(String)}
                onChange={(event) =>
                  setRule({
                    ...rule,
                    tags: [...event.target.selectedOptions].map((option) => Number(option.value)),
                  })
                }
              >
                {tags.data?.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <ul className={styles.list}>
          {rule.specifications.map((condition, index) => (
            <li key={index}>
              {condition.name} ({condition.implementationName ?? condition.implementation}){' '}
              <button
                type="button"
                aria-label={translate('editName', { name: condition.name })}
                onClick={() => setEditing([index, condition])}
              >
                {translate('edit')}
              </button>
              <button
                type="button"
                aria-label={translate('cloneName', { name: condition.name })}
                onClick={() =>
                  setEditing([
                    rule.specifications.length,
                    { ...condition, name: translate('copyName', { name: condition.name }) },
                  ])
                }
              >
                {translate('clone')}
              </button>
              <button
                type="button"
                aria-label={translate('removeName', { name: condition.name })}
                onClick={() =>
                  setRule({
                    ...rule,
                    specifications: rule.specifications.filter((_, at) => at !== index),
                  })
                }
              >
                {translate('remove')}
              </button>
            </li>
          ))}
        </ul>
        <label>
          {translate('addCondition')}
          <select
            value=""
            onChange={(event) => {
              const chosen = schema[Number(event.target.value)]!;
              setEditing([rule.specifications.length, { ...chosen, name: '' }]);
            }}
          >
            <option value="" />
            {schema.map((entry, index) => (
              <option key={entry.implementation} value={index}>
                {entry.implementationName}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">{translate('save')}</button>
        {errors.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </form>
      {editing && (
        <ConditionEditor
          condition={editing[1]}
          onClose={() => setEditing(undefined)}
          onSave={(condition) => {
            const specifications = [...rule.specifications];
            specifications[editing[0]] = condition;
            setRule({ ...rule, specifications });
            setEditing(undefined);
          }}
        />
      )}
    </Modal>
  );
}

export function RuleList({ base, kind }: { base: string; kind: Kind }) {
  const url = `${base}/${kind.path}`;
  const rules = useApi<Rule[]>(url);
  const schema = useApi<Condition[]>(`${url}/schema`);
  const { run, message } = useActions();
  const [editing, setEditing] = useState<Rule>();
  const [shared, setShared] = useState<string>();
  const [chosen, setChosen] = useState<number[]>([]);

  const bulk = (body: object, method: 'PUT' | 'DELETE') =>
    void run(async () => {
      await request(`${url}/bulk`, { ids: chosen, ...body }, method);
      setChosen([]);
      await rules.reload();
    });

  const act = (name: string, action: () => Promise<unknown>) => {
    if (!window.confirm(translate('confirmDeleteNamed', { name }))) return;
    void run(async () => {
      await action();
      await rules.reload();
    });
  };

  return (
    <section className={styles.section} aria-label={translate(kind.title)}>
      <h2>{translate(kind.title)}</h2>
      <div className={styles.actions}>
        <button type="button" onClick={() => setEditing({ name: '', specifications: [] })}>
          {translate('add')}
        </button>
        <button type="button" onClick={() => setShared('')}>
          {translate('import')}
        </button>
        {chosen.length > 0 && (
          <>
            {[true, false].map((include) => (
              <button
                key={String(include)}
                type="button"
                onClick={() => bulk({ includeCustomFormatWhenRenaming: include }, 'PUT')}
              >
                {translate(include ? 'includeSelected' : 'leaveOutSelected')}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                const count = String(chosen.length);
                if (window.confirm(translate('confirmDeleteSelected', { count }))) {
                  bulk({}, 'DELETE');
                }
              }}
            >
              {translate('deleteSelected')}
            </button>
          </>
        )}
      </div>
      {message}
      {rules.failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!rules.data && !rules.failed && <p>{translate('loading')}</p>}
      {rules.data?.length === 0 && <p>{translate('nothingConfigured')}</p>}
      <ul className={styles.list}>
        {rules.data?.map((rule) => (
          <li key={rule.id}>
            {kind.bulk && (
              <input
                type="checkbox"
                aria-label={translate('selectName', { name: rule.name })}
                checked={chosen.includes(rule.id!)}
                onChange={(event) =>
                  setChosen(
                    event.target.checked
                      ? [...chosen, rule.id!]
                      : chosen.filter((id) => id !== rule.id),
                  )
                }
              />
            )}
            <strong>{rule.name}</strong>{' '}
            {rule.specifications.map((condition) => condition.name).join(', ')}{' '}
            <button
              type="button"
              aria-label={translate('editName', { name: rule.name })}
              onClick={() => setEditing(rule)}
            >
              {translate('edit')}
            </button>
            <button
              type="button"
              aria-label={translate('cloneName', { name: rule.name })}
              onClick={() =>
                setEditing({
                  ...rule,
                  id: undefined,
                  name: translate('copyName', { name: rule.name }),
                })
              }
            >
              {translate('clone')}
            </button>
            <button
              type="button"
              aria-label={translate('exportName', { name: rule.name })}
              onClick={() => setShared(exported(rule))}
            >
              {translate('export')}
            </button>
            <button
              type="button"
              aria-label={translate('deleteName', { name: rule.name })}
              onClick={() =>
                act(rule.name, () => request(`${url}/${rule.id}`, undefined, 'DELETE'))
              }
            >
              {translate('delete')}
            </button>
          </li>
        ))}
      </ul>
      {shared !== undefined && (
        <Modal wide title={translate('sharedJson')} onClose={() => setShared(undefined)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const text = new FormData(event.currentTarget).get('json') as string;
              void run(async () => {
                setEditing(imported(text, schema.data!));
                setShared(undefined);
              });
            }}
          >
            <label>
              {translate('sharedJson')}
              <textarea name="json" rows={15} defaultValue={shared} />
            </label>
            <button type="submit">{translate('import')}</button>
          </form>
        </Modal>
      )}
      {editing && schema.data && (
        <RuleEditor
          base={base}
          kind={kind}
          rule={editing}
          schema={schema.data}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void rules.reload();
          }}
        />
      )}
    </section>
  );
}
