// Signs in to a running Tassello (dev/sso/README.md) as a browser would:
// with the directories through its form, with Keycloak through Keycloak's own
// login page, then opens the dashboard's WebSocket with the session. Prints a
// line per check and exits 1 if one failed.
//
//   node dev/sso/try.mjs [scenario] [args...]
//     all                                the sign-ins of the test accounts
//     refused <provider> <user> <pass>   a sign-in that must be refused
//     signed-in <provider> <user> <pass> <role>
//     down                               Keycloak stopped: said so, local still works

import WebSocket from 'ws';

const BASE = process.env.TASSELLO_URL ?? 'http://localhost:8080';
const HEADERS = { 'X-Dashboard-Client': '', 'Content-Type': 'application/json' };
let failed = 0;

function check(name, ok, detail = '') {
  if (!ok) {
    failed++;
  }
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

// Cookies by host, as a browser keeps them
class Jar {
  cookies = new Map();

  header(url) {
    const jar = this.cookies.get(new URL(url).host) ?? new Map();
    return [...jar].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  take(url, response) {
    const host = new URL(url).host;
    const jar = this.cookies.get(host) ?? new Map();
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(';');
      const at = pair.indexOf('=');
      const name = pair.slice(0, at).trim();
      if (/max-age=0\b/i.test(cookie)) {
        jar.delete(name);
      } else {
        jar.set(name, pair.slice(at + 1));
      }
    }
    this.cookies.set(host, jar);
  }

  async fetch(url, init = {}) {
    const cookie = this.header(url);
    const response = await fetch(url, {
      redirect: 'manual',
      ...init,
      headers: { ...init.headers, ...(cookie ? { Cookie: cookie } : {}) },
    });
    this.take(url, response);
    return response;
  }
}

async function session(jar) {
  return (await (await jar.fetch(`${BASE}/api/auth/session`)).json());
}

// Through the form: { status, error, jar }
async function directory(provider, username, password) {
  const jar = new Jar();
  const response = await jar.fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ provider, username, password }),
  });
  const body = await response.json().catch(() => ({}));
  return { status: response.status, error: body.error ?? null, jar };
}

// Through Keycloak's login page: { error, jar }. from: the address the
// dashboard was opened at; jar: a browser that may be signed in at Keycloak
async function keycloak(username, password, { from = BASE, jar = new Jar() } = {}) {
  let start = await jar.fetch(`${from}/api/auth/oidc/keycloak/start`);
  // Opened at another address: moved to the one Keycloak comes back to
  if (start.status === 302 && start.headers.get('location')?.startsWith(`${BASE}/api/auth/oidc/keycloak/start`)) {
    start = await jar.fetch(start.headers.get('location'));
  }
  const authorize = start.headers.get('location');
  if (start.status !== 302 || !authorize?.startsWith('http://localhost:8180/')) {
    return { error: `start: ${start.status} ${decodeURIComponent(authorize ?? '')}`, jar };
  }
  let page;
  try {
    page = await jar.fetch(authorize);
  } catch {
    // What a browser shows itself: Tassello sent it on, Keycloak is not there
    return { error: 'the browser cannot reach Keycloak', jar };
  }
  // Still signed in at Keycloak: straight back, no password asked
  if (page.status === 302 && page.headers.get('location')?.startsWith(`${BASE}/api/auth/oidc/keycloak/callback`)) {
    const done = await jar.fetch(page.headers.get('location'));
    const error = new URL(done.headers.get('location') ?? '', BASE).searchParams.get('signin-error');
    return { error, jar, asked: false };
  }
  const html = await page.text();
  const action = html.match(/action="([^"]*login-actions\/authenticate[^"]*)"/)?.[1]?.replaceAll('&amp;', '&');
  if (!action) {
    return { error: `Keycloak's login page has no form (${page.status})`, jar };
  }
  const posted = await jar.fetch(action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ username, password, credentialId: '' }),
  });
  const back = posted.headers.get('location');
  if (posted.status !== 302 || !back?.startsWith(`${BASE}/api/auth/oidc/keycloak/callback`)) {
    const text = await posted.text();
    const said = text.match(/id="input-error"[^>]*>\s*([^<]+)/)?.[1] ?? text.match(/kc-feedback-text">\s*([^<]+)/)?.[1];
    return { error: `Keycloak: ${(said ?? String(posted.status)).trim()}`, jar };
  }
  const done = await jar.fetch(back);
  const to = done.headers.get('location') ?? '';
  const error = new URL(to, BASE).searchParams.get('signin-error');
  return { error, jar, to, asked: true };
}

// The dashboard's WebSocket, with the session: who the server says it is
function webSocketUser(jar) {
  return new Promise((resolve) => {
    const ws = new WebSocket(`${BASE.replace(/^http/, 'ws')}/ws`, {
      headers: { Cookie: jar.header(BASE), Origin: BASE },
    });
    const timer = setTimeout(() => {
      ws.terminate();
      resolve(null);
    }, 5000);
    ws.on('message', (data) => {
      const message = JSON.parse(String(data));
      if (message.type === 'hello') {
        clearTimeout(timer);
        ws.close();
        resolve(message.user);
      }
    });
    ws.on('unexpected-response', (_req, res) => {
      clearTimeout(timer);
      resolve({ refused: res.statusCode });
    });
    ws.on('error', () => {});
  });
}

async function expectSignedIn(provider, username, password, role) {
  const result = provider === 'keycloak' ? await keycloak(username, password) : await directory(provider, username, password);
  const me = await session(result.jar);
  const ok = !result.error && me.user?.role === role && me.user?.provider === provider;
  check(`${provider}: ${username} signs in as ${role}`, ok, result.error ?? `${me.user?.username} ${me.user?.role}`);
  if (ok) {
    const user = await webSocketUser(result.jar);
    check(`${provider}: ${username}'s WebSocket opens as ${role}`, user?.role === role, JSON.stringify(user));
  }
  return result.jar;
}

async function expectRefused(provider, username, password, pattern) {
  const result = provider === 'keycloak' ? await keycloak(username, password) : await directory(provider, username, password);
  const me = await session(result.jar);
  const said = result.error ?? '';
  check(`${provider}: ${username} refused`, !me.user && (!pattern || new RegExp(pattern).test(said)), said);
}

const [scenario = 'all', ...args] = process.argv.slice(2);

if (scenario === 'all') {
  const status = await session(new Jar());
  check(
    'the sign-in page lists the providers',
    ['local', 'ldap', 'corp', 'corp-direct', 'keycloak'].every((id) => status.providers?.some((p) => p.id === id)),
    status.providers?.map((p) => `${p.id}:${p.kind}`).join(' '),
  );

  await expectSignedIn('ldap', 'lea', 'lea-password-1', 'admin');
  await expectSignedIn('ldap', 'olaf', 'olaf-password-1', 'operator');
  await expectRefused('ldap', 'nils', 'nils-password-1', 'no group');
  await expectRefused('ldap', 'lea', 'not-her-password', 'Wrong username or password');

  await expectSignedIn('corp', 'ada', 'Ada-password-1', 'admin');
  // An operator through a group in a group
  await expectSignedIn('corp', 'bob', 'Bob-password-1', 'operator');
  // Typed in capitals, as people do
  await expectSignedIn('corp', 'ADA', 'Ada-password-1', 'admin');
  await expectRefused('corp', 'cid', 'Cid-password-1', 'no group');
  await expectRefused('corp', 'dan', 'Dan-password-1', 'Wrong username or password');
  await expectRefused('corp', 'ada', 'not-her-password', 'Wrong username or password');
  // The same directory under another id: its users are corp's already
  await expectRefused('corp-direct', 'bob', 'Bob-password-1', 'of another provider');

  await expectSignedIn('keycloak', 'kate', 'kate-password-1', 'admin');
  await expectSignedIn('keycloak', 'otto', 'otto-password-1', 'operator');
  await expectRefused('keycloak', 'nora', 'nora-password-1', 'no group');
  await expectRefused('keycloak', 'dina', 'dina-password-1', 'Keycloak');
  await expectRefused('keycloak', 'kate', 'not-her-password', 'Keycloak');

  // A company user cannot change their password here, nor sign in locally
  const kate = (await keycloak('kate', 'kate-password-1')).jar;
  const change = await kate.fetch(`${BASE}/api/auth/password`, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ current: 'x', password: 'a new long passphrase' }),
  });
  check('keycloak: kate cannot change her password here', change.status === 409, String(change.status));
  const local = await directory('local', 'kate', 'kate-password-1');
  check('keycloak: kate cannot sign in as a local user', local.status === 401, String(local.status));

  // The administrators see them, and can shut them out
  const admin = (await directory('local', 'admin', 'Local-sign-in-pass-1')).jar;
  const users = await (await admin.fetch(`${BASE}/api/auth/users`)).json();
  const byName = Object.fromEntries(users.map((u) => [u.username, u]));
  check(
    'the users list shows each with their provider',
    byName.lea?.provider === 'ldap' && byName.ada?.provider === 'corp' && byName.kate?.provider === 'keycloak' && byName.admin?.provider === 'local',
    users.map((u) => `${u.username}:${u.provider}:${u.role}`).join(' '),
  );
  check('the users list does not show OIDC subjects', users.every((u) => !('subject' in u)));
  await admin.fetch(`${BASE}/api/auth/users/kate`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ disabled: true }) });
  check('kate disabled here: her session ends', !(await session(kate)).user);
  await expectRefused('keycloak', 'kate', 'kate-password-1', 'disabled on this robot');
  await admin.fetch(`${BASE}/api/auth/users/kate`, { method: 'PATCH', headers: HEADERS, body: JSON.stringify({ disabled: false }) });
  await expectSignedIn('keycloak', 'kate', 'kate-password-1', 'admin');

  // The dashboard opened as 127.0.0.1: the sign-in still works, first time
  const other = BASE.replace('localhost', '127.0.0.1');
  const fromOther = await keycloak('otto', 'otto-password-1', { from: other });
  const otto = await session(fromOther.jar);
  check('keycloak: started at 127.0.0.1, otto signs in at the first try', !fromOther.error && otto.user?.role === 'operator', fromOther.error ?? otto.user?.username);

  // Signing out signs out at Keycloak: the next sign-in asks the password
  const browser = new Jar();
  const first = await keycloak('kate', 'kate-password-1', { jar: browser });
  const again = await keycloak('kate', 'kate-password-1', { jar: browser });
  check('keycloak: still signed in there, kate is let in without a password', !again.error && again.asked === false, again.error);
  const out = await browser.fetch(`${BASE}/api/auth/logout`, { method: 'POST', headers: HEADERS });
  const redirect = out.status === 200 ? (await out.json()).redirect : null;
  check('signing out sends the browser to Keycloak\'s logout', redirect?.startsWith('http://localhost:8180/realms/robots/protocol/openid-connect/logout'), `${out.status} ${redirect ?? ''}`);
  if (redirect) {
    const back = await browser.fetch(redirect);
    check('Keycloak signs out and sends the browser back to the dashboard', back.status === 302 && back.headers.get('location') === `${BASE}/`, `${back.status} ${back.headers.get('location')}`);
  }
  const afterOut = await keycloak('kate', 'kate-password-1', { jar: browser });
  check('signed out: Keycloak asks the password again', !afterOut.error && afterOut.asked === true && first.asked === true, afterOut.error ?? `asked: ${afterOut.asked}`);
} else if (scenario === 'refused') {
  const [provider, username, password, pattern] = args;
  await expectRefused(provider, username, password, pattern);
} else if (scenario === 'signed-in') {
  const [provider, username, password, role] = args;
  await expectSignedIn(provider, username, password, role);
} else if (scenario === 'down') {
  const result = await keycloak('kate', 'kate-password-1');
  check('Keycloak stopped: the sign-in says it cannot be reached', /cannot be reached/.test(result.error ?? ''), result.error);
  check('Keycloak stopped: no internal error shown', !/fetch failed|ECONNREFUSED/.test(result.error ?? ''));
  await expectSignedIn('local', 'admin', 'Local-sign-in-pass-1', 'admin');
} else {
  console.error(`Unknown scenario ${scenario}`);
  process.exit(2);
}

process.exit(failed ? 1 : 0);
