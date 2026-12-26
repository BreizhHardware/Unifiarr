// The box that selects one row of a list.
import { translate } from './i18n';

interface Props<T> {
  id: T;
  name: string;
  selected: T[];
  onChange: (selected: T[]) => void;
}

export function SelectBox<T>({ id, name, selected, onChange }: Props<T>) {
  return (
    <input
      type="checkbox"
      aria-label={translate('select', { name })}
      checked={selected.includes(id)}
      onChange={(event) =>
        onChange(
          event.target.checked ? [...selected, id] : selected.filter((other) => other !== id),
        )
      }
    />
  );
}
