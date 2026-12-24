import { useState, type FormEvent } from 'react';

import { ApiError, request, type Session } from './api';
import styles from './App.module.css';
import { translate, type TranslationKey } from './i18n';

const errors: Record<string, TranslationKey> = {
  invalid_credentials: 'errorInvalidCredentials',
  invalid_setup_code: 'errorInvalidSetupCode',
  invalid_username: 'errorInvalidUsername',
  invalid_password: 'errorInvalidPassword',
  too_many_attempts: 'errorTooManyAttempts',
  already_set_up: 'errorAlreadySetUp',
};

interface Props {
  // Creates the first account instead of signing in.
  setup: boolean;
  onSignedIn: (session: Session) => void;
}

export function SignInForm({ setup, onSignedIn }: Props) {
  const [error, setError] = useState<TranslationKey>();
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
      {setup && (
        <label>
          {translate('setupCode')}
          <input name="code" required autoComplete="off" />
          <small>{translate('setupCodeHelp')}</small>
        </label>
      )}
      <label>
        {translate('username')}
        <input name="username" required maxLength={64} autoComplete="username" />
      </label>
      <label>
        {translate('password')}
        <input
          name="password"
          type="password"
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
