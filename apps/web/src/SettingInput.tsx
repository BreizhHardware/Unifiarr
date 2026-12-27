// The control of one setting that every provider of a kind has.
import { translate } from './i18n';
import type { Setting } from './providers';
import { useApi } from './useApi';

interface Props {
  base: string;
  setting: Setting;
  value?: unknown;
  // Offers to leave the setting as it is, for several providers at once.
  optional?: boolean;
}

interface Choice {
  value: string;
  name: string;
}

function Select({ setting, value, optional, choices }: Props & { choices: Choice[] }) {
  return (
    <label>
      {translate(setting.label)}
      <select name={setting.name} defaultValue={String(value ?? '')}>
        {optional && <option value="">{translate('unchanged')}</option>}
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.name}
          </option>
        ))}
      </select>
    </label>
  );
}

// The profiles and folders are those of the instance.
function Listed(props: Props) {
  const folder = props.setting.type === 'folder';
  const { data } = useApi<{ id: number; name?: string; path?: string }[]>(
    `${props.base}/${folder ? 'rootfolder' : 'qualityprofile'}`,
  );
  if (!data) return <p>{translate('loading')}</p>;
  const choices = data.map((entry) =>
    folder
      ? { value: entry.path!, name: entry.path! }
      : { value: String(entry.id), name: entry.name! },
  );
  return <Select {...props} choices={choices} />;
}

export function SettingInput(props: Props) {
  const { setting, value, optional } = props;
  if (setting.type === 'profile' || setting.type === 'folder') return <Listed {...props} />;
  if (setting.type === 'choice') {
    return <Select {...props} choices={setting.values!.map((v) => ({ value: v, name: v }))} />;
  }
  if (setting.type === 'boolean' && optional) {
    const choices = [
      { value: 'true', name: translate('yes') },
      { value: 'false', name: translate('no') },
    ];
    return <Select {...props} choices={choices} />;
  }
  return (
    <label>
      {setting.type === 'boolean' ? (
        <>
          <input type="checkbox" name={setting.name} defaultChecked={value === true} />
          {translate(setting.label)}
        </>
      ) : (
        <>
          {translate(setting.label)}
          <input name={setting.name} type="number" defaultValue={value as number} />
        </>
      )}
    </label>
  );
}

// The value of a setting as the form holds it, or nothing when left as it is.
export function chosen(setting: Setting, data: FormData, optional?: boolean): unknown {
  const value = data.get(setting.name) as string | null;
  if (setting.type === 'boolean') {
    if (!optional) return data.has(setting.name);
    return value ? value === 'true' : undefined;
  }
  if (!value) return undefined;
  return setting.type === 'number' || setting.type === 'profile' ? Number(value) : value;
}
