import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { LoginPage } from './account/LoginPage.tsx';
import { App } from './App.tsx';
import { checkSession, loadAuth, takeSignInError } from './auth.ts';
import { home } from './connections.ts';
import { DialogProvider } from './dialogs.tsx';
import { notify } from './notifications.tsx';
import { loadPlugins } from './plugins.ts';
import { startRobots } from './robots.ts';
import './styles.css';

// A guest (--anonymous-role viewer) chose to sign in: ?signin
function wantsSignIn(): boolean {
  return new URLSearchParams(location.search).has('signin');
}

const root = createRoot(document.getElementById('root')!);
const status = await loadAuth().catch(() => null);
// Once, before anything renders: back from an identity provider that refused
const signInError = takeSignInError();

if (!status) {
  root.render(
    <div className="login-page">
      <div className="login-card">The robot cannot be reached: reload the page when it is.</div>
    </div>,
  );
} else if (
  status.enabled &&
  (!status.user || status.mustChangePassword || (status.anonymous && (wantsSignIn() || signInError !== null)))
) {
  root.render(
    <StrictMode>
      <LoginPage status={status} error={signInError} />
    </StrictMode>,
  );
} else {
  const connection = home();
  // Signed out meanwhile (expired, elsewhere), or another role now
  connection.onStatusChange(() => connection.status === 'closed' && void checkSession());
  // A hub's robots
  startRobots();
  // Before rendering: the panels show the plugins' widgets
  const problems = await loadPlugins();

  root.render(
    <StrictMode>
      <DialogProvider>
        <App />
      </DialogProvider>
    </StrictMode>,
  );

  for (const problem of problems) {
    console.error(problem);
    notify(problem, 'error');
  }
}
