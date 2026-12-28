import { useState, type ReactNode } from 'react';
import { Link } from 'react-router';

import { command, useActions } from './actions';
import { request } from './api';
import type { SavedFilter } from './customFilters';
import { FilterEditor } from './FilterEditor';
import { translate, type TranslationKey } from './i18n';
import {
  files,
  filter,
  formatSize,
  letter,
  monitoring,
  type Copy,
  type Filters,
  type Library,
  type Title,
} from './library';
import { Icon } from './Icon';
import styles from './LibraryPage.module.css';
import { PageContent } from './PageContent';
import { useApi } from './useApi';
import { holdsTitles, type Health } from './useHealth';

type View = 'posters' | 'overview' | 'table';
type Column = 'type' | 'year' | 'instance' | 'monitoring' | 'files' | 'size';
type Preferences = Omit<Filters, 'search' | 'conditions'> & {
  view: View;
  hidden: Column[];
  // The saved filter in use.
  custom?: number;
};

const storageKey = 'unifiarr.library';
const defaults: Preferences = {
  view: 'posters',
  sort: 'title',
  type: 'all',
  instance: 'all',
  state: 'all',
  hidden: [],
};

const columns: [Column, TranslationKey][] = [
  ['type', 'filterType'],
  ['year', 'sortYear'],
  ['instance', 'columnInstances'],
  ['monitoring', 'columnMonitoring'],
  ['files', 'columnFiles'],
  ['size', 'sortSize'],
];

const views: [View, TranslationKey][] = [
  ['posters', 'viewPosters'],
  ['overview', 'viewOverview'],
  ['table', 'viewTable'],
];

// Messages after which the library may differ.
const changes = ['series', 'movie', 'episodefile', 'moviefile'];

interface SelectProps {
  label: TranslationKey;
  value: string;
  options: [string, string][];
  onChange: (value: string) => void;
}

function Select({ label, value, options, onChange }: SelectProps) {
  return (
    <label className={styles.field}>
      {translate(label)}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map(([option, text]) => (
          <option key={option} value={option}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

const labelled = (options: [string, TranslationKey][]): [string, string][] =>
  options.map(([value, key]) => [value, translate(key)]);

export function LibraryPage({ instances }: { instances: Health[] }) {
  const { data, failed, reload } = useApi<Library>('unified/library', changes);
  const [search, setSearch] = useState('');
  const saved = useApi<SavedFilter[]>('filters');
  const [editing, setEditing] = useState(false);
  const [preferences, setPreferences] = useState<Preferences>(() => ({
    ...defaults,
    ...(JSON.parse(window.localStorage.getItem(storageKey) ?? '{}') as Partial<Preferences>),
  }));

  function change(values: Partial<Preferences>) {
    const next = { ...preferences, ...values };
    window.localStorage.setItem(storageKey, JSON.stringify(next));
    setPreferences(next);
  }

  const holders = instances.filter(holdsTitles);
  const { run, message } = useActions();
  const rssSync = () =>
    run(() =>
      Promise.all(holders.map((instance) => command(`instances/${instance.id}/api/v3`, 'RssSync'))),
    );
  const toggleMonitored = (title: Title, copy: Copy) =>
    run(async () => {
      const [route, ids] =
        title.type === 'series' ? ['series', 'seriesIds'] : ['movie', 'movieIds'];
      await request(
        `instances/${copy.instanceId}/api/${copy.apiVersion}/${route}/editor`,
        { [ids!]: [copy.id], monitored: !copy.monitored },
        'PUT',
      );
      await reload();
    });
  // The state in words, and the button that changes it.
  const monitor = (title: Title, copy: Copy) => (
    <button
      type="button"
      aria-label={translate(copy.monitored ? 'unmonitorTitle' : 'monitorTitle', {
        title: title.title,
        name: name(copy.instanceId),
      })}
      onClick={() => void toggleMonitored(title, copy)}
    >
      {monitoring(copy.monitored)}
    </button>
  );
  const shown = (column: Column) => !preferences.hidden.includes(column);
  const name = (id: string) => holders.find((instance) => instance.id === id)?.name ?? id;
  const filters = saved.data ?? [];
  const conditions = filters.find((entry) => entry.id === preferences.custom)?.conditions;
  const titles = filter(data?.titles ?? [], { ...preferences, search, conditions });
  // The first title of each letter, to jump to it.
  const letters = new Map<string, string>();
  if (preferences.sort === 'title') {
    for (const title of titles) {
      if (!letters.has(letter(title))) letters.set(letter(title), title.key);
    }
  }

  const link = (title: Title, copy: Copy, text: string): ReactNode => (
    <Link to={`/${title.type}/${copy.instanceId}/${copy.id}`}>{text}</Link>
  );
  const heading = (title: Title) => (
    <>
      <h2>{link(title, title.copies[0]!, title.title)}</h2>
      <p>
        <span className={styles.badge}>
          {translate(title.type === 'series' ? 'typeSeries' : 'typeMovie')}
        </span>{' '}
        {title.year}
      </p>
    </>
  );
  const copies = (title: Title): ReactNode => (
    <ul className={styles.copies}>
      {title.copies.map((copy) => (
        <li key={copy.instanceId}>
          {holders.length > 1 && <strong>{link(title, copy, name(copy.instanceId))}: </strong>}
          {monitor(title, copy)} {files(title.type, copy)}
        </li>
      ))}
    </ul>
  );
  const poster = (title: Title) =>
    title.poster ? (
      <img className={styles.poster} src={title.poster} alt="" loading="lazy" />
    ) : (
      <span className={styles.poster} />
    );

  return (
    <PageContent
      title={translate('navLibrary')}
      actions={
        <>
          <label className={styles.field}>
            {translate('search')}
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <Select
            label="view"
            value={preferences.view}
            options={labelled(views)}
            onChange={(view) => change({ view: view as View })}
          />
          <Select
            label="sortBy"
            value={preferences.sort}
            options={labelled([
              ['title', 'sortTitle'],
              ['year', 'sortYear'],
              ['added', 'sortAdded'],
              ['size', 'sortSize'],
            ])}
            onChange={(sort) => change({ sort: sort as Preferences['sort'] })}
          />
          <Select
            label="filterType"
            value={preferences.type}
            options={labelled([
              ['all', 'filterAll'],
              ['series', 'typeSeries'],
              ['movie', 'typeMovie'],
            ])}
            onChange={(type) => change({ type: type as Preferences['type'] })}
          />
          <Select
            label="filterInstance"
            value={preferences.instance}
            options={[
              ['all', translate('filterAll')],
              ...holders.map((instance): [string, string] => [instance.id, instance.name]),
            ]}
            onChange={(instance) => change({ instance })}
          />
          <Select
            label="filterState"
            value={preferences.state}
            options={labelled([
              ['all', 'filterAll'],
              ['monitored', 'stateMonitored'],
              ['unmonitored', 'stateUnmonitored'],
              ['missing', 'stateMissing'],
            ])}
            onChange={(state) => change({ state: state as Preferences['state'] })}
          />
          <Select
            label="customFilter"
            value={String(preferences.custom ?? '')}
            options={[
              ['', translate('filterAll')],
              ...filters.map((entry): [string, string] => [String(entry.id), entry.label]),
            ]}
            onChange={(id) => change({ custom: id ? Number(id) : undefined })}
          />
          <button type="button" onClick={() => setEditing(true)}>
            <Icon name="edit" />
            {translate('customFilters')}
          </button>
          <Link to="/library/edit">
            <Icon name="edit" />
            {translate('bulkEdit')}
          </Link>
          <button type="button" onClick={() => void rssSync()}>
            <Icon name="rss" />
            {translate('rssSync')}
          </button>
        </>
      }
    >
      {editing && (
        <FilterEditor
          titles={data?.titles ?? []}
          filters={filters}
          onSaved={async (entry) => {
            await saved.reload();
            change({ custom: entry.id });
          }}
          onDeleted={async (id) => {
            await saved.reload();
            if (preferences.custom === id) change({ custom: undefined });
          }}
          onClose={() => setEditing(false)}
        />
      )}
      {message}
      {failed && <p role="alert">✗ {translate('errorUnexpected')}</p>}
      {!data && !failed && <p>{translate('loading')}</p>}
      {data && data.unavailable.length > 0 && (
        <p role="alert">
          {translate('unavailableTitles', {
            names: data.unavailable.map((missing) => name(missing.instanceId)).join(', '),
          })}
        </p>
      )}
      {data && titles.length === 0 && <p>{translate('noTitle')}</p>}
      {search.trim() && data && (
        <p>
          <Link to={`/add?term=${encodeURIComponent(search.trim())}`}>
            {translate('searchToAdd', { term: search.trim() })}
          </Link>
        </p>
      )}
      {letters.size > 1 && (
        <nav className={styles.jumpBar} aria-label={translate('jumpBar')}>
          {[...letters].map(([initial, key]) => (
            <button
              key={initial}
              type="button"
              onClick={() => document.getElementById(key)?.scrollIntoView()}
            >
              {initial}
            </button>
          ))}
        </nav>
      )}
      {preferences.view === 'table' && (
        <details>
          <summary>{translate('columns')}</summary>
          {columns.map(([column, label]) => (
            <label key={column}>
              <input
                type="checkbox"
                checked={shown(column)}
                onChange={() =>
                  change({
                    hidden: shown(column)
                      ? [...preferences.hidden, column]
                      : preferences.hidden.filter((other) => other !== column),
                  })
                }
              />{' '}
              {translate(label)}{' '}
            </label>
          ))}
        </details>
      )}
      {preferences.view === 'table' ? (
        <div className={styles.scroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{translate('columnTitle')}</th>
                {columns.map(
                  ([column, label]) => shown(column) && <th key={column}>{translate(label)}</th>,
                )}
              </tr>
            </thead>
            <tbody>
              {titles.flatMap((title) =>
                title.copies.map((copy, index) => {
                  const cells: Record<Column, ReactNode> = {
                    type: translate(title.type === 'series' ? 'typeSeries' : 'typeMovie'),
                    year: title.year,
                    instance: name(copy.instanceId),
                    monitoring: monitor(title, copy),
                    files: files(title.type, copy),
                    size: formatSize(copy.sizeOnDisk),
                  };
                  return (
                    <tr key={title.key + copy.instanceId} id={index === 0 ? title.key : undefined}>
                      <td>{link(title, copy, title.title)}</td>
                      {columns.map(
                        ([column]) => shown(column) && <td key={column}>{cells[column]}</td>,
                      )}
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <ul className={preferences.view === 'posters' ? styles.posters : styles.overviews}>
          {titles.map((title) => (
            <li key={title.key} id={title.key} aria-label={title.title}>
              {poster(title)}
              <div>
                {heading(title)}
                {preferences.view === 'overview' && <p>{title.overview}</p>}
                {copies(title)}
              </div>
            </li>
          ))}
        </ul>
      )}
    </PageContent>
  );
}
