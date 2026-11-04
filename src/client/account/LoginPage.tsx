// The page before the dashboard: the identity providers' buttons, the
// username and password of a local account or a directory's, then, for one
// whose password was made for them (the default administrator's first one, or
// one an administrator set), their own new password.

import { useState, type FormEvent } from 'react';

import type { AuthStatus, AuthUser, ProviderInfo } from '../../shared/auth.ts';
import { LOCAL_PROVIDER, passwordProblem } from '../../shared/auth.ts';
import { auth } from '../auth.ts';
import { TasselloIcon } from '../icons.tsx';

function errorText(e: unknown): string {
  return e instanceof TypeError ? 'The robot cannot be reached' : e instanceof Error ? e.message : String(e);
}

export function LoginPage({ status }: { status: AuthStatus }) {
  return (
    <div className="login-page">
      <div className="login-card">
        <div className="login-brand">
          <TasselloIcon width={34} height={34} />
          <div>
            <div className="login-title">{status.hostname}</div>
            <div className="login-subtitle">Tassello</div>
          </div>
        </div>
        {status.user && status.mustChangePassword ? (
          <NewPasswordForm user={status.user} minLength={status.minPasswordLength} />
        ) : (
          <SignInForm providers={status.providers} />
        )}
        {status.anonymous && (
          <a className="login-hint login-back" href={location.pathname}>
            Watch without signing in
          </a>
        )}
      </div>
    </div>
  );
}

const PROVIDER_KEY = 'tassello.signInWith';

// Why the identity provider's sign-in failed: the server sends the page back
// with ?signin-error=, taken off the address at once
function takeSignInError(): string | null {
  const url = new URL(location.href);
  const error = url.searchParams.get('signin-error');
  if (error !== null) {
    url.searchParams.delete('signin-error');
    history.replaceState(null, '', url);
  }
  return error;
}

function remembered(providers: ProviderInfo[]): string {
  let last: string | null = null;
  try {
    last = localStorage.getItem(PROVIDER_KEY);
  } catch {
    // Storage blocked
  }
  // The one used last, else a directory's (most people's), else the robot's
  const choices = providers.filter((p) => p.kind === 'password');
  return (
    choices.find((p) => p.id === last)?.id ?? choices.find((p) => p.id !== LOCAL_PROVIDER)?.id ?? LOCAL_PROVIDER
  );
}

function SignInForm({ providers }: { providers: ProviderInfo[] }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(takeSignInError);
  const [busy, setBusy] = useState(false);
  const [provider, setProvider] = useState(() => remembered(providers));
  const directories = providers.filter((p) => p.kind === 'password');
  const redirects = providers.filter((p) => p.kind === 'redirect');
  const chosen = directories.find((p) => p.id === provider);

  const remember = (id: string) => {
    try {
      localStorage.setItem(PROVIDER_KEY, id);
    } catch {
      // Storage blocked: chosen again next time
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    remember(provider);
    try {
      await auth.login(username, password, provider);
    } catch (e) {
      setError(errorText(e));
      setPassword('');
      setBusy(false);
    }
  };

  return (
    <form className="login-form" onSubmit={submit}>
      <h1>Sign in</h1>
      {redirects.length > 0 && (
        <>
          <div className="login-providers">
            {redirects.map((p) => (
              <a
                key={p.id}
                className="button login-provider"
                href={`/api/auth/oidc/${encodeURIComponent(p.id)}/start`}
                onClick={() => remember(p.id)}
              >
                Continue with {p.label}
              </a>
            ))}
          </div>
          <div className="login-divider">
            <span>or</span>
          </div>
        </>
      )}
      {directories.length > 1 && (
        <label className="field">
          <span className="field-label">Account</span>
          <select name="provider" value={provider} onChange={(e) => setProvider(e.target.value)}>
            {directories.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span className="field-label">Username</span>
        <input
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          autoFocus
          required
        />
      </label>
      <label className="field">
        <span className="field-label">Password</span>
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </label>
      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="button primary login-submit" disabled={busy || !username || !password}>
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
      <p className="login-hint">
        {provider === LOCAL_PROVIDER || !chosen
          ? 'Forgot it? An administrator sets a new one, or on the robot: tassello users passwd <username>'
          : `Your ${chosen.label} username and password: changed, or forgotten, there.`}
      </p>
    </form>
  );
}

// Signed in with a password made for them: they choose their own, the
// current one typed again so that a page left open cannot be taken over
function NewPasswordForm({ user, minLength }: { user: AuthUser; minLength: number }) {
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const problem = password ? passwordProblem(password, user.username) : null;
  const mismatch = again !== '' && again !== password;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await auth.changePassword(current, password);
      location.reload();
    } catch (e) {
      setError(errorText(e));
      setBusy(false);
    }
  };

  return (
    <form className="login-form" onSubmit={submit}>
      <h1>Choose your password</h1>
      <p className="login-hint">
        Signed in as <strong>{user.username}</strong> with a password made for you: choose your own to go on.
      </p>
      <input type="hidden" name="username" autoComplete="username" value={user.username} readOnly />
      <label className="field">
        <span className="field-label">Current password</span>
        <input
          name="current-password"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          autoFocus
          required
        />
      </label>
      <label className="field">
        <span className="field-label">New password</span>
        <input
          name="new-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          aria-invalid={problem !== null}
          required
        />
        <span className={`field-help${problem ? ' error' : ''}`}>{problem ?? `At least ${minLength} characters: a few words are easiest`}</span>
      </label>
      <label className="field">
        <span className="field-label">New password again</span>
        <input
          name="new-password-again"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
          aria-invalid={mismatch}
          required
        />
        {mismatch && <span className="field-help error">The passwords differ</span>}
      </label>
      {error && (
        <div className="login-error" role="alert">
          {error}
        </div>
      )}
      <button
        type="submit"
        className="button primary login-submit"
        disabled={busy || !current || problem !== null || !password || again !== password}
      >
        {busy ? 'Saving…' : 'Save and go on'}
      </button>
      <button type="button" className="link-button" onClick={() => void auth.logout()}>
        Sign out
      </button>
    </form>
  );
}
