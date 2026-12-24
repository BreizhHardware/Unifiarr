import { useState } from 'react';
import { Navigate, NavLink, Route, Routes } from 'react-router';

import { translate, type TranslationKey } from './i18n';
import styles from './Layout.module.css';
import { PageContent } from './PageContent';
import { StatusPage } from './StatusPage';
import { applyTheme, savedTheme, themes, type Theme } from './theme';
import { useHealth } from './useHealth';

// Sections still to be built, in the order of the upstream sidebars.
const upcoming: [string, TranslationKey][] = [
  ['library', 'navLibrary'],
  ['calendar', 'navCalendar'],
  ['activity', 'navActivity'],
  ['wanted', 'navWanted'],
  ['indexers', 'navIndexers'],
  ['settings', 'navSettings'],
];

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
  const unreachable = instances?.filter((instance) => !instance.reachable) ?? [];

  function changeTheme(value: Theme) {
    applyTheme(value);
    setTheme(value);
  }

  return (
    <>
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
          {upcoming.map(([path, label]) => (
            <NavLink key={path} to={`/${path}`}>
              {translate(label)}
            </NavLink>
          ))}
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
            <Route path="*" element={<Navigate to="/system/status" replace />} />
          </Routes>
        </main>
      </div>
    </>
  );
}
