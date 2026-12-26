// Chooses which instance a page shows.
import styles from './InstanceSelect.module.css';
import { translate } from './i18n';
import type { Health } from './useHealth';

interface Props {
  instances: Health[];
  value: string;
  onChange: (id: string) => void;
}

export function InstanceSelect({ instances, value, onChange }: Props) {
  if (instances.length < 2) return null;
  return (
    <label className={styles.instance}>
      {translate('filterInstance')}{' '}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {instances.map((instance) => (
          <option key={instance.id} value={instance.id}>
            {instance.name}
          </option>
        ))}
      </select>
    </label>
  );
}
