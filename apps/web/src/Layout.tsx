import { useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';

import { ActivityPage } from './ActivityPage';
import { AddPage } from './AddPage';
import { BulkEditPage } from './BulkEditPage';
import { CalendarPage } from './CalendarPage';
import { CleanupPage } from './CleanupPage';
import { CollectionsPage } from './CollectionsPage';
import { DetailsRoute } from './DetailsPage';
import { DiscoverPage } from './DiscoverPage';
import { HeaderSearch } from './HeaderSearch';
import { Icon } from './Icon';
import { ImportPage } from './ImportPage';
import { chooseLanguage, languages, savedLanguage, translate, type TranslationKey } from './i18n';
import { IndexersPage } from './IndexersPage';
import { LibraryPage } from './LibraryPage';
import { Logo } from './Logo';
import styles from './Layout.module.css';
import { MoviePage } from './MoviePage';
import { Onboarding, onboardingDone } from './Onboarding';
import { useShortcuts, useUnsavedGuard } from './keyboard';
import { SettingsPage } from './SettingsPage';
import { SeriesPage } from './SeriesPage';
import { StatusPage } from './StatusPage';
import { applyTheme, savedTheme, themes, type Theme } from './theme';
import { SignedOut } from './useApi';
import { useHealth } from './useHealth';
import { useQueueStatus } from './useQueueStatus';
import { WantedPage } from './WantedPage';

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
  const [language, setLanguage] = useState(savedLanguage);
  const { instances, failed, refresh } = useHealth(onSignedOut);
  const queue = useQueueStatus(instances);
  const unreachable = instances?.filter((instance) => !instance.reachable) ?? [];

  const issues = instances?.flatMap((instance) => instance.issues) ?? [];
  const shortcuts = useShortcuts();
  useUnsavedGuard();

  function changeTheme(value: Theme) {
    applyTheme(value);
    setTheme(value);
  }

  // Rendering the layout again translates everything under it.
  function changeLanguage(value: string) {
    chooseLanguage(value);
    setLanguage(value);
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
        <span className={styles.brand}>
          <Logo size={24} />
          <span>{translate('appName')}</span>
        </span>
        <HeaderSearch instances={instances ?? []} />
        <span role="status" className={styles.user}>
          {translate('signedInAs', { name: user })}
        </span>
        <select
          aria-label={translate('language')}
          value={language}
          onChange={(event) => changeLanguage(event.target.value)}
        >
          <option value="auto">{translate('languageAuto')}</option>
          {languages.map((code) => (
            <option key={code} value={code}>
              {new Intl.DisplayNames([code], { type: 'language' }).of(code)}
            </option>
          ))}
        </select>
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
      {shortcuts}
      <div className={styles.body}>
        <nav className={styles.sidebar} data-open={menuOpen} onClick={() => setMenuOpen(false)}>
          <NavLink to="/library">
            <Icon name="library" />
            {translate('navLibrary')}
          </NavLink>
          <NavLink to="/add">
            <Icon name="add" />
            {translate('navAdd')}
          </NavLink>
          <NavLink to="/discover">
            <Icon name="discover" />
            {translate('navDiscover')}
          </NavLink>
          <NavLink to="/collections">
            <Icon name="collections" />
            {translate('navCollections')}
          </NavLink>
          <NavLink to="/cleanup">
            <Icon name="cleanup" />
            {translate('navCleanup')}
          </NavLink>
          <NavLink to="/calendar">
            <Icon name="calendar" />
            {translate('navCalendar')}
          </NavLink>
          <NavLink to="/wanted">
            <Icon name="wanted" />
            {translate('navWanted')}
          </NavLink>
          <NavLink to="/activity">
            <Icon name="activity" />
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
          <NavLink to="/indexers">
            <Icon name="indexers" />
            {translate('navIndexers')}
          </NavLink>
          <NavLink to="/settings">
            <Icon name="settings" />
            {translate('navSettings')}
          </NavLink>
          <NavLink to="/system/status">
            <Icon name="system" />
            {translate('navSystem')}
            {issues.length > 0 && (
              <span role="img" aria-label={translate('healthHasIssues')}>
                {issues.some((issue) => issue.type === 'error') ? '✗' : '⚠'}
                {issues.length}
              </span>
            )}
          </NavLink>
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
            <Route
              path="/library"
              element={
                // A new installation has nothing to show yet.
                instances?.length === 0 && !onboardingDone() ? (
                  <Navigate to="/welcome" replace />
                ) : (
                  <LibraryPage instances={instances ?? []} />
                )
              }
            />
            <Route path="/welcome" element={<Onboarding onChange={() => void refresh()} />} />
            <Route path="/add" element={<AddPage instances={instances ?? []} />} />
            <Route
              path="/import/:instanceId/:folderId"
              element={<ImportPage instances={instances} />}
            />
            <Route path="/discover" element={<DiscoverPage instances={instances} />} />
            <Route path="/library/edit" element={<BulkEditPage instances={instances ?? []} />} />
            <Route path="/wanted" element={<WantedPage instances={instances} />} />
            <Route path="/activity/:tab?" element={<ActivityPage instances={instances} />} />
            <Route
              path="/settings/:section?"
              element={
                <SettingsPage instances={instances} onServersChange={() => void refresh()} />
              }
            />
            <Route path="/collections" element={<CollectionsPage instances={instances} />} />
            <Route path="/cleanup" element={<CleanupPage instances={instances} />} />
            <Route path="/calendar" element={<CalendarPage instances={instances ?? []} />} />
            <Route
              path="/series/:instanceId/:id"
              element={
                <DetailsRoute instances={instances}>
                  {(base, instance, id) => (
                    <SeriesPage
                      base={base}
                      instance={instance}
                      id={id}
                      bazarr={instances?.find((other) => other.sonarr === instance.id)?.id}
                    />
                  )}
                </DetailsRoute>
              }
            />
            <Route
              path="/movie/:instanceId/:id"
              element={
                <DetailsRoute instances={instances}>
                  {(base, instance, id) => (
                    <MoviePage
                      base={base}
                      instance={instance}
                      id={id}
                      bazarr={instances?.find((other) => other.radarr === instance.id)?.id}
                    />
                  )}
                </DetailsRoute>
              }
            />
            <Route
              path="/system/:tab"
              element={
                <StatusPage
                  instances={instances}
                  failed={failed}
                  onRefresh={() => void refresh()}
                />
              }
            />
            <Route path="/indexers/:tab?" element={<IndexersPage instances={instances} />} />
            <Route path="*" element={<Navigate to="/library" replace />} />
          </Routes>
        </main>
      </div>
    </SignedOut>
  );
}
