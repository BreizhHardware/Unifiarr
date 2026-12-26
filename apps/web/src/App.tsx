import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter } from 'react-router';

import { request, type Session } from './api';
import { translate } from './i18n';
import { Layout } from './Layout';
import { Logo } from './Logo';
import { SignInForm } from './SignInForm';
import styles from './SignInPage.module.css';

export function App() {
  // undefined while loading, null when the server cannot be reached.
  const [session, setSession] = useState<Session | null>();

  const loadSession = useCallback(async () => {
    try {
      setSession(await request<Session>('auth/session'));
    } catch {
      setSession(null);
    }
  }, []);
  const onSignedOut = useCallback(() => void loadSession(), [loadSession]);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  async function signOut() {
    await request('auth/logout', {});
    await loadSession();
  }

  if (session?.user) {
    return (
      <BrowserRouter>
        <Layout
          user={session.user.name}
          onSignOut={() => void signOut()}
          onSignedOut={onSignedOut}
        />
      </BrowserRouter>
    );
  }
  return (
    <main className={styles.main}>
      <h1>
        <Logo size={48} />
        {translate('appName')}
      </h1>
      {!session && (
        <p role="status">{translate(session === null ? 'serverOffline' : 'serverChecking')}</p>
      )}
      {session && (
        <>
          <SignInForm setup={session.setupRequired} demo={session.demo} onSignedIn={setSession} />
          {session.oidc && (
            <p>
              <a href="/api/auth/oidc/login">{translate('signInWithSSO')}</a>
            </p>
          )}
        </>
      )}
    </main>
  );
}
