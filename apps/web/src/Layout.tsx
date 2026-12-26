import { useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';

import { ActivityPage } from './ActivityPage';
import { AddPage } from './AddPage';
import { BulkEditPage } from './BulkEditPage';
import { CalendarPage } from './CalendarPage';
import { CollectionsPage } from './CollectionsPage';
import { DetailsRoute } from './DetailsPage';
import { DiscoverPage } from './DiscoverPage';
import { ImportPage } from './ImportPage';
import { translate, type TranslationKey } from './i18n';
import { LibraryPage } from './LibraryPage';
import styles from './Layout.module.css';
import { MoviePage } from './MoviePage';
import { PageContent } from './PageContent';
import { RootFoldersPage } from './RootFoldersPage';
import { SeriesPage } from './SeriesPage';
import { StatusPage } from './StatusPage';
import { applyTheme, savedTheme, themes, type Theme } from './theme';
import { SignedOut } from './useApi';
import { useHealth } from './useHealth';
import { useQueueStatus } from './useQueueStatus';
import { WantedPage } from './WantedPage';

// Sections still to be built, in the order of the upstream sidebars.
const upcoming: [string, TranslationKey][] = [['indexers', 'navIndexers']];

const themeLabels: Record<Theme, TranslationKey> = {
  auto: 'themeAuto',
  light: 'themeLight',
  dark: 'themeDark',
};

interface Props {
  user: string;
  onSignOut: () => void;
  // Called when the server no longer accepts the session.
  onSignedOut: () => void;
}

export function Layout({ user, onSignOut, onSignedOut }: Props) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [theme, setTheme] = useState(savedTheme);
  const { instances, failed, refresh } = useHealth(onSignedOut);
  const queue = useQueueStatus(instances);
  const unreachable = instances?.filter((instance) => !instance.reachable) ?? [];

  function changeTheme(value: Theme) {
    applyTheme(value);
    setTheme(value);
  }

  return (
    <SignedOut value={onSignedOut}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles.toggle}
          aria-expanded={menuOpen}
          aria-label={translate('menu')}
          onClick={() => setMenuOpen(!menuOpen)}
        >
          ☰
        </button>
        <span className={styles.brand}>{translate('appName')}</span>
        <span role="status" className={styles.user}>
          {translate('signedInAs', { name: user })}
        </span>
        <select
          aria-label={translate('theme')}
          value={theme}
          onChange={(event) => changeTheme(event.target.value as Theme)}
        >
          {themes.map((value) => (
            <option key={value} value={value}>
              {translate(themeLabels[value])}
            </option>
          ))}
        </select>
        <button type="button" onClick={onSignOut}>
          {translate('signOut')}
        </button>
      </header>
      <div className={styles.body}>
        <nav className={styles.sidebar} data-open={menuOpen} onClick={() => setMenuOpen(false)}>
          <NavLink to="/library">{translate('navLibrary')}</NavLink>
          <NavLink to="/add">{translate('navAdd')}</NavLink>
          <NavLink to="/discover">{translate('navDiscover')}</NavLink>
          <NavLink to="/collections">{translate('navCollections')}</NavLink>
          <NavLink to="/calendar">{translate('navCalendar')}</NavLink>
          <NavLink to="/wanted">{translate('navWanted')}</NavLink>
          <NavLink to="/activity">
            {translate('navActivity')}
            {queue.totalCount > 0 && ` (${queue.totalCount})`}
            {queue.errors ? (
              <span role="img" aria-label={translate('queueHasErrors')}>
                {' ✗'}
              </span>
            ) : (
              queue.warnings && (
                <span role="img" aria-label={translate('queueHasWarnings')}>
                  {' ⚠'}
                </span>
              )
            )}
          </NavLink>
          {upcoming.map(([path, label]) => (
            <NavLink key={path} to={`/${path}`}>
              {translate(label)}
            </NavLink>
          ))}
          <NavLink to="/settings">{translate('navSettings')}</NavLink>
          <NavLink to="/system/status">{translate('navSystem')}</NavLink>
        </nav>
        <main className={styles.content}>
          {unreachable.length > 0 && (
            <p className={styles.banner} role="alert">
              {translate('unreachableBanner', {
                names: unreachable.map((instance) => instance.name).join(', '),
              })}
            </p>
          )}
          <Routes>
            <Route path="/library" element={<LibraryPage instances={instances ?? []} />} />
            <Route path="/add" element={<AddPage instances={instances ?? []} />} />
            <Route
              path="/import/:instanceId/:folderId"
              element={<ImportPage instances={instances} />}
            />
            <Route path="/discover" element={<DiscoverPage instances={instances} />} />
            <Route path="/library/edit" element={<BulkEditPage instances={instances ?? []} />} />
            <Route path="/wanted" element={<WantedPage instances={instances} />} />
            <Route path="/activity/:tab?" element={<ActivityPage instances={instances} />} />
            <Route path="/settings" element={<RootFoldersPage instances={instances} />} />
            <Route path="/collections" element={<CollectionsPage instances={instances} />} />
            <Route path="/calendar" element={<CalendarPage instances={instances ?? []} />} />
            <Route
              path="/series/:instanceId/:id"
              element={
                <DetailsRoute instances={instances}>
                  {(base, instance, id) => <SeriesPage base={base} instance={instance} id={id} />}
                </DetailsRoute>
              }
            />
            <Route
              path="/movie/:instanceId/:id"
              element={
                <DetailsRoute instances={instances}>
                  {(base, instance, id) => <MoviePage base={base} instance={instance} id={id} />}
                </DetailsRoute>
              }
            />
            <Route
              path="/system/status"
              element={
                <StatusPage
                  instances={instances}
                  failed={failed}
                  onRefresh={() => void refresh()}
                />
              }
            />
            {upcoming.map(([path, label]) => (
              <Route
                key={path}
                path={`/${path}`}
                element={
                  <PageContent title={translate(label)}>
                    <p>{translate('notAvailableYet')}</p>
                  </PageContent>
                }
              />
            ))}
            <Route path="*" element={<Navigate to="/library" replace />} />
          </Routes>
        </main>
      </div>
    </SignedOut>
  );
}
