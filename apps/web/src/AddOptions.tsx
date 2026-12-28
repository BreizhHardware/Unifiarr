// The choices made when a title is added or imported.
import { translate, type TranslationKey } from './i18n';
import type { Health } from './useHealth';
import { useApi } from './useApi';

export interface Lookup extends Record<string, unknown> {
  id?: number;
  title: string;
  year?: number;
  seasonTypes?: { type: string; name: string }[];
}

export interface Named {
  id: number;
  name?: string;
  label?: string;
}

const seriesMonitor: [string, TranslationKey][] = [
  ['all', 'monitorAll'],
  ['future', 'monitorFuture'],
  ['missing', 'monitorMissing'],
  ['existing', 'monitorExisting'],
  ['firstSeason', 'monitorFirstSeason'],
  ['lastSeason', 'monitorLastSeason'],
  ['pilot', 'monitorPilot'],
  ['none', 'monitorNone'],
];
const movieMonitor: [string, TranslationKey][] = [
  ['movieOnly', 'monitorMovieOnly'],
  ['movieAndCollection', 'monitorMovieAndCollection'],
  ['none', 'monitorNone'],
];
export const availability: [string, TranslationKey][] = [
  ['announced', 'availabilityAnnounced'],
  ['inCinemas', 'availabilityInCinemas'],
  ['released', 'availabilityReleased'],
];
export const seriesTypes: [string, TranslationKey][] = [
  ['standard', 'typeStandard'],
  ['daily', 'typeDaily'],
  ['anime', 'typeAnime'],
];

export function options(list: [string, TranslationKey][]) {
  return list.map(([value, label]) => (
    <option key={value} value={value}>
      {translate(label)}
    </option>
  ));
}

interface Props {
  base: string;
  series: boolean;
  // The orders of the seasons of the chosen series, with Sonarr v5.
  orders?: NonNullable<Lookup['seasonTypes']>;
}

export function AddOptions({ base, series, orders = [] }: Props) {
  const profiles = useApi<Named[]>(`${base}/qualityprofile`);
  if (profiles.failed) return <p role="alert">✗ {translate('errorUnexpected')}</p>;
  return (
    <>
      <label>
        {translate('qualityProfile')}
        <select name="profile" required>
          {profiles.data?.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {translate('monitor')}
        <select name="monitor">{options(series ? seriesMonitor : movieMonitor)}</select>
      </label>
      {series ? (
        <>
          <label>
            {translate('seriesType')}
            <select name="seriesType">{options(seriesTypes)}</select>
          </label>
          {orders.length > 0 && (
            <label>
              {translate('seasonOrder')}
              <select name="seasonType" defaultValue={officialOrder(orders)}>
                {orders.map((order) => (
                  <option key={order.type} value={order.type}>
                    {order.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <input type="checkbox" name="seasonFolder" defaultChecked />
            {translate('seasonFolder')}
          </label>
        </>
      ) : (
        <label>
          {translate('minimumAvailability')}
          <select name="availability" defaultValue="released">
            {options(availability)}
          </select>
        </label>
      )}
    </>
  );
}

function officialOrder(orders: NonNullable<Lookup['seasonTypes']>): string | undefined {
  return (orders.find((order) => order.type === 'official') ?? orders[0])?.type;
}

// What the applications expect when a title is added: what they answered to the
// search, with the choices of the form.
export function newTitle(
  result: Lookup,
  form: FormData,
  series: boolean,
  search: boolean,
  instance: Health,
) {
  const text = (name: string) => form.get(name) as string;
  const orders = result.seasonTypes ?? [];
  const monitor = text('monitor');
  return {
    ...result,
    qualityProfileId: Number(text('profile')),
    monitored: monitor !== 'none',
    ...(series
      ? {
          seriesType: text('seriesType'),
          seasonFolder: form.has('seasonFolder'),
          ...(instance.apiVersion === 'v5' &&
            orders.length > 0 && {
              seasonType: form.get('seasonType') ?? officialOrder(orders),
            }),
          addOptions: { monitor, searchForMissingEpisodes: search },
        }
      : {
          minimumAvailability: text('availability'),
          addOptions: { monitor, searchForMovie: search },
        }),
  };
}
