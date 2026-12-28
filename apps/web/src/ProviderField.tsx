// One setting of an indexer, shown as its type asks.
import type { Field } from './indexers';

export function ProviderField({ field }: { field: Field }) {
  const label = field.label ?? field.name;
  // Definitions explain things in HTML: only their text is shown.
  const text = (value: unknown) =>
    new DOMParser().parseFromString(String(value ?? ''), 'text/html').body.textContent;
  if (field.type === 'info') {
    return (
      <p>
        {label}: {text(field.value)}
      </p>
    );
  }
  let input;
  if (field.type === 'checkbox') {
    input = <input type="checkbox" name={field.name} defaultChecked={field.value === true} />;
  } else if (field.selectOptions) {
    input = (
      <select name={field.name} defaultValue={String(field.value ?? '')}>
        {field.selectOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.name}
          </option>
        ))}
      </select>
    );
  } else {
    input = (
      <input
        name={field.name}
        type={field.type === 'password' || field.type === 'number' ? field.type : 'text'}
        step="any"
        autoComplete="off"
        defaultValue={String(field.value ?? '')}
      />
    );
  }
  return (
    <label>
      {label}
      {input}
      {field.helpText && <small>{text(field.helpText)}</small>}
    </label>
  );
}

// The value of a field as the form holds it, in the type it came with.
export function read(field: Field, form: FormData, element: Element | null): unknown {
  // A hidden or explanatory field keeps its value.
  if (!element || field.type === 'info') return field.value;
  if (field.type === 'checkbox') return form.has(field.name);
  const value = form.get(field.name) as string;
  const option = field.selectOptions?.find((candidate) => String(candidate.value) === value);
  if (option) return option.value;
  if (field.type === 'number') return value === '' ? undefined : Number(value);
  return value;
}
