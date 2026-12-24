import { useState, type FormEvent } from 'react';

import { ApiError, request, type Session } from './api';
import styles from './SignInPage.module.css';
import { translate, type TranslationKey } from './i18n';

const errors: Record<string, TranslationKey> = {
  invalid_credentials: 'errorInvalidCredentials',
  invalid_setup_code: 'errorInvalidSetupCode',
  invalid_username: 'errorInvalidUsername',
  invalid_password: 'errorInvalidPassword',
  too_many_attempts: 'errorTooManyAttempts',
  already_set_up: 'errorAlreadySetUp',
  oidc_denied: 'errorSSODenied',
  oidc_failed: 'errorSSOFailed',
};

// Single sign-on reports its failure in the address.
function redirectError() {
  const code = new URLSearchParams(window.location.search).get('error');
  return code ? errors[code] : undefined;
}

interface Props {
  // Creates the first account instead of signing in.
  setup: boolean;
  demo?: Session['demo'];
  onSignedIn: (session: Session) => void;
}

export function SignInForm({ setup, demo, onSignedIn }: Props) {
  const [error, setError] = useState(redirectError);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError(undefined);
    try {
      onSignedIn(await request<Session>(setup ? 'auth/setup' : 'auth/login', fields));
    } catch (cause) {
      setError((cause instanceof ApiError && errors[cause.code]) || 'errorUnexpected');
      setBusy(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={(event) => void submit(event)}>
      <h2>{translate(setup ? 'createAccount' : 'signIn')}</h2>
      {demo && <p>{translate('demoAccount', demo)}</p>}
      {setup && (
        <label>
          {translate('setupCode')}
          <input name="code" required autoComplete="off" />
          <small>{translate('setupCodeHelp')}</small>
        </label>
      )}
      <label>
        {translate('username')}
        <input
          name="username"
          required
          maxLength={64}
          autoComplete="username"
          defaultValue={demo?.username}
        />
      </label>
      <label>
        {translate('password')}
        <input
          name="password"
          type="password"
          defaultValue={demo?.password}
          required
          minLength={setup ? 12 : undefined}
          autoComplete={setup ? 'new-password' : 'current-password'}
        />
      </label>
      {error && <p role="alert">✗ {translate(error)}</p>}
      <button type="submit" disabled={busy}>
        {translate(setup ? 'createAccount' : 'signIn')}
      </button>
    </form>
  );
}
