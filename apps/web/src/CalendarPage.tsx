import { useState } from 'react';
import { Link } from 'react-router';

import {
  addDays,
  dayKey,
  days,
  entryDay,
  move,
  releases,
  state,
  type Entry,
  type View,
} from './calendar';
import styles from './CalendarPage.module.css';
import { CalendarFeed } from './CalendarFeed';
import { command, useActions } from './actions';
import { translate, type TranslationKey } from './i18n';
import { monitoring, type Library } from './library';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import type { Health } from './useHealth';

const storageKey = 'unifiarr.calendar';

const views: [View, TranslationKey][] = [
  ['agenda', 'viewAgenda'],
  ['day', 'viewDay'],
  ['week', 'viewWeek'],
  ['month', 'viewMonth'],
  ['forecast', 'viewForecast'],
];

interface Preferences {
  view: View;
  instance: string;
  unmonitored: boolean;
}

const changes = ['calendar', 'episode', 'episodefile', 'movie', 'moviefile'];

export function CalendarPage({ instances }: { instances: Health[] }) {
  const [preferences, setPreferences] = useState<Preferences>(() => ({
    view: 'month',
    instance: 'all',
    unmonitored: false,
    ...(JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as Partial<Preferences>),
  }));
  const [anchor, setAnchor] = useState(() => new Date());
  const { view } = preferences;
  const shown = days(view, anchor);
  // A day more on each side covers every time zone.
  const start = addDays(shown[0]!, -1).toISOString();
  const end = addDays(shown.at(-1)!, 2).toISOString();
  const { data, failed } = useApi<{ entries: Entry[]; unavailable: Library['unavailable'] }>(
    `unified/calendar?start=${start}&end=${end}`,
    changes,
  );

  function change(values: Partial<Preferences>) {
    const next = { ...preferences, ...values };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    setPreferences(next);
  }

  const holders = instances.filter((instance) => instance.type !== 'prowlarr');
  const name = (id: string) => holders.find((instance) => instance.id === id)?.name ?? id;
  const entries = (data?.entries ?? [])
    .map((entry) => ({
      ...entry,
      holders: entry.holders.filter(
        (holder) =>
          (preferences.instance === 'all' || holder.instanceId === preferences.instance) &&
          (preferences.unmonitored || holder.monitored),
      ),
    }))
    .filter((entry) => entry.holders.length > 0);
  const listed = shown.map((day) => ({
    day,
    key: dayKey(day),
    entries: entries.filter((entry) => entryDay(entry) === dayKey(day)),
  }));
  // A grid shows every day; a list only those with something.
  const visible =
    view === 'month' || view === 'week' ? listed : listed.filter((day) => day.entries.length > 0);
  const period = view === 'month' ? anchor : shown[0]!;
  const { run, message } = useActions();

  // What is shown, has aired, is monitored and has no file, per instance.
  function searchMissing() {
    const missing = listed
      .flatMap((day) => day.entries)
      .filter((entry) => Date.parse(entry.date) <= Date.now())
      .flatMap((entry) =>
        entry.holders
          .filter((holder) => !holder.hasFile && holder.monitored)
          .map((holder) => ({ ...holder, type: entry.type })),
      );
    return run(() =>
      Promise.all(
        [...Map.groupBy(missing, (holder) => holder.instanceId)].map(([instanceId, list]) => {
          const ids = [...new Set(list.map((holder) => holder.id))];
          const base = `instances/${instanceId}/api/v3`;
          return list[0]!.type === 'series'
            ? command(base, 'EpisodeSearch', { episodeIds: ids })
            : command(base, 'MoviesSearch', { movieIds: ids });
        }),
      ),
    );
  }
  const rssSync = () =>
    run(() =>
      Promise.all(holders.map((instance) => command(`instances/${instance.id}/api/v3`, 'RssSync'))),
    );

  return (
    <PageContent
      title={translate('navCalendar')}
      actions={
        <>
          <button type="button" onClick={() => setAnchor(move(view, anchor, -1))}>
            ‹ {translate('previous')}
          </button>
          <button type="button" onClick={() => setAnchor(new Date())}>
            {translate('today')}
          </button>
          <button type="button" onClick={() => setAnchor(move(view, anchor, 1))}>
            {translate('next')} ›
          </button>
          <button type="button" onClick={() => void searchMissing()}>
            {translate('searchMissing')}
          </button>
          <button type="button" onClick={() => void rssSync()}>
            {translate('rssSync')}
          </button>
          <CalendarFeed />
        </>
      }
    >
      {message}
      <div className={styles.filters}>
        <label>
          {translate('view')}{' '}
          <select value={view} onChange={(event) => change({ view: event.target.value as View })}>
            {views.map(([value, label]) => (
              <option key={value} value={value}>
                {translate(label)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {translate('filterInstance')}{' '}
          <select
            value={preferences.instance}
            onChange={(event) => change({ instance: event.target.value })}
          >
            <option value="all">{translate('filterAll')}</option>
            {holders.map((instance) => (
              <option key={instance.id} value={instance.id}>
                {instance.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={preferences.unmonitored}
            onChange={(event) => change({ unmonitored: event.target.checked })}
          />{' '}
          {translate('showUnmonitored')}
        </label>
      </div>
      <h2>
        {period.toLocaleDateString(undefined, {
          year: 'numeric',
          month: 'long',
          day: view === 'month' ? undefined : 'numeric',
        })}
      </h2>
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && data.unavailable.length > 0 && (
        <p role="alert">
          {translate('unavailableTitles', {
            names: data.unavailable.map((missing) => name(missing.instanceId)).join(', '),
          })}
        </p>
      )}
      {data && listed.every((day) => day.entries.length === 0) && <p>{translate('noEvent')}</p>}
      <ol className={view === 'month' ? styles.month : view === 'week' ? styles.week : styles.list}>
        {visible.map((day) => (
          <li
            key={day.key}
            aria-label={day.key}
            data-empty={day.entries.length === 0}
            data-today={day.key === dayKey(new Date())}
          >
            <h3>
              {day.day.toLocaleDateString(undefined, {
                weekday: 'short',
                day: 'numeric',
                month: 'short',
              })}
              {day.key === dayKey(new Date()) && ` · ${translate('today')}`}
            </h3>
            <ul>
              {day.entries.map((entry) => (
                <li key={entry.key}>
                  <strong>{entry.title}</strong>
                  <p>
                    {entry.type === 'series'
                      ? `${entry.seasonNumber}x${String(entry.episodeNumber).padStart(2, '0')} ${entry.episodeTitle ?? ''}`
                      : translate(releases[entry.release])}
                  </p>
                  {entry.holders.map((holder) => (
                    <p key={holder.instanceId}>
                      <Link to={`/${entry.type}/${holder.instanceId}/${holder.titleId}`}>
                        {name(holder.instanceId)}
                      </Link>
                      : {state(entry, holder.hasFile)}, {monitoring(holder.monitored)}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </PageContent>
  );
}
