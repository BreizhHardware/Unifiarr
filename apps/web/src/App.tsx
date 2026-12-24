import { useEffect, useState } from 'react';

import { request, type Session } from './api';
import styles from './App.module.css';
import { translate } from './i18n';
import { SignInForm } from './SignInForm';

export function App() {
  // undefined while loading, null when the server cannot be reached.
  const [session, setSession] = useState<Session | null>();

  useEffect(() => {
    request<Session>('auth/session')
      .then(setSession)
      .catch(() => setSession(null));
  }, []);

  async function signOut() {
    await request('auth/logout', {});
    setSession(await request<Session>('auth/session'));
  }

  return (
    <main className={styles.main}>
      <h1>{translate('appName')}</h1>
      {!session && (
        <p role="status">{translate(session === null ? 'serverOffline' : 'serverChecking')}</p>
      )}
      {session && !session.user && (
        <>
          <SignInForm setup={session.setupRequired} demo={session.demo} onSignedIn={setSession} />
          {session.oidc && (
            <p>
              <a href="/api/auth/oidc/login">{translate('signInWithSSO')}</a>
            </p>
          )}
        </>
      )}
      {session?.user && (
        <>
          <p role="status">{translate('signedInAs', { name: session.user.name })}</p>
          <button type="button" onClick={() => void signOut()}>
            {translate('signOut')}
          </button>
        </>
      )}
    </main>
  );
}
