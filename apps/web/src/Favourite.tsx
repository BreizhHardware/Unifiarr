// The heart that keeps a movie or series out of the cleanup.
import { useActions } from './actions';
import { request } from './api';
import { translate } from './i18n';
import { useApi } from './useApi';

export interface Hearted {
  type: 'movie' | 'series';
  externalId: number;
}

export function Favourite({ type, externalId }: Hearted) {
  const hearted = useApi<Hearted[]>('favourites');
  const { run, message } = useActions();
  if (!externalId || !hearted.data) return null;
  const on = hearted.data.some((entry) => entry.type === type && entry.externalId === externalId);
  return (
    <>
      <button
        type="button"
        aria-pressed={on}
        onClick={() =>
          void run(async () => {
            await request(`favourites/${type}/${externalId}`, undefined, on ? 'DELETE' : 'PUT');
            await hearted.reload();
          })
        }
      >
        {on ? '♥' : '♡'} {translate(on ? 'favourite' : 'addFavourite')}
      </button>
      {message}
    </>
  );
}
