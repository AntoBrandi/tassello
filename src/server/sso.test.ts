// Signing in with a directory and an identity provider, through Auth: a fake
// directory, and a fake OpenID provider that signs its ID tokens with a real
// RSA key.

import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign, type JsonWebKey, type KeyObject } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { DASHBOARD_CLIENT_HEADER } from '../shared/protocol.ts';
import { Auth } from './auth.ts';
import type { LdapClient } from './ldap.ts';
import { OidcProvider } from './oidc.ts';
import { HttpError } from './panels.ts';
import type { LdapConfig, OidcConfig } from './providers.ts';
import { TokenStore } from './tokens.ts';
import { UserStore } from './users.ts';

const ISSUER = 'https://idp.example';
const CLIENT = 'tassello-robot';

const OIDC: OidcConfig = {
  id: 'idp',
  type: 'oidc',
  label: 'Company SSO',
  issuer: ISSUER,
  clientId: CLIENT,
  clientSecret: 'client secret',
  redirectUri: 'https://robot.example/api/auth/oidc/idp/callback',
  scopes: ['openid', 'profile'],
  usernameClaim: 'preferred_username',
  displayNameClaim: 'name',
  groupsClaim: 'groups',
  signOutAtProvider: true,
  postLogoutRedirectUri: 'https://robot.example/',
  timeoutMs: 1000,
  roles: { admin: ['robot-admins'], operator: ['robot-operators'] },
  defaultRole: null,
  sessionHours: 8,
};

const LDAP: LdapConfig = {
  id: 'corp',
  type: 'ldap',
  label: 'Corporate',
  flavor: 'ldap',
  url: 'ldaps://ldap.example',
  startTls: false,
  ca: undefined,
  bindDn: undefined,
  bindPassword: undefined,
  userDn: 'uid={username},ou=people,dc=example',
  baseDn: 'dc=example',
  userFilter: '(uid={username})',
  usernameAttribute: 'uid',
  displayNameAttribute: 'cn',
  groupAttribute: 'memberOf',
  nestedGroups: false,
  groupFilter: undefined,
  groupBaseDn: undefined,
  timeoutMs: 1000,
  roles: { operator: ['cn=operators,dc=example'] },
  defaultRole: null,
  sessionHours: 12,
};

// A browser at the robot's own address, the one the provider sends it back to
// (behind a proxy: X-Forwarded-Host)
const AT_ROBOT: RequestInit = { redirect: 'manual', headers: { 'X-Forwarded-Host': 'robot.example' } };

// What the fake provider puts in its next ID token, and how
interface Issue {
  claims: Record<string, unknown>;
  alg?: string;
  key?: KeyObject;
  kid?: string;
}

class FakeProvider {
  readonly keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  readonly kid = 'key-1';
  // By code: the challenge it was asked with, and the nonce
  readonly codes = new Map<string, { challenge: string; nonce: string }>();
  next: (nonce: string) => Issue = (nonce) => ({ claims: this.claims(nonce) });
  tokenRequests: { body: URLSearchParams; authorization: string | null }[] = [];

  claims(nonce: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
    const now = Math.floor(Date.now() / 1000);
    return {
      iss: ISSUER,
      aud: CLIENT,
      sub: 'user-1',
      exp: now + 300,
      iat: now,
      nonce,
      preferred_username: 'Grace@Example.com',
      name: 'Grace Hopper',
      groups: ['robot-operators'],
      ...extra,
    };
  }

  token({ claims, alg = 'RS256', key = this.keys.privateKey, kid = this.kid }: Issue): string {
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const data = `${part({ alg, kid, typ: 'JWT' })}.${part(claims)}`;
    const signature = alg === 'none' ? Buffer.alloc(0) : sign('sha256', Buffer.from(data), key);
    return `${data}.${signature.toString('base64url')}`;
  }

  // Signs the user in, as the browser at its page would: the code it sends back
  authorize(location: string): { state: string; code: string } {
    const url = new URL(location);
    assert.equal(url.origin + url.pathname, `${ISSUER}/authorize`);
    assert.equal(url.searchParams.get('client_id'), CLIENT);
    assert.equal(url.searchParams.get('redirect_uri'), OIDC.redirectUri);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    const code = `code-${this.codes.size}`;
    this.codes.set(code, { challenge: url.searchParams.get('code_challenge')!, nonce: url.searchParams.get('nonce')! });
    return { state: url.searchParams.get('state')!, code };
  }

  // More of the discovery document, more published keys
  metadata: Record<string, unknown> = {};
  extraKeys: JsonWebKey[] = [];
  // Every URL fetched
  readonly fetched: string[] = [];
  down = false;

  readonly fetch: typeof fetch = async (input, init) => {
    const url = String(input);
    this.fetched.push(url);
    if (this.down) {
      throw new TypeError('fetch failed');
    }
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return json({
        issuer: ISSUER,
        authorization_endpoint: `${ISSUER}/authorize`,
        token_endpoint: `${ISSUER}/token`,
        jwks_uri: `${ISSUER}/keys`,
        token_endpoint_auth_methods_supported: ['client_secret_basic'],
        ...this.metadata,
      });
    }
    if (url === `${ISSUER}/keys`) {
      const jwk = this.keys.publicKey.export({ format: 'jwk' }) as JsonWebKey;
      return json({ keys: [{ ...jwk, kid: this.kid, use: 'sig', alg: 'RS256' }, ...this.extraKeys] });
    }
    if (url === `${ISSUER}/token`) {
      const body = new URLSearchParams(String(init?.body));
      this.tokenRequests.push({ body, authorization: new Headers(init?.headers).get('authorization') });
      const issued = this.codes.get(body.get('code') ?? '');
      this.codes.delete(body.get('code') ?? '');
      const verifier = body.get('code_verifier') ?? '';
      if (!issued || createHash('sha256').update(verifier).digest('base64url') !== issued.challenge) {
        return json({ error: 'invalid_grant' }, 400);
      }
      return json({ id_token: this.token(this.next(issued.nonce)), access_token: 'at', token_type: 'Bearer' });
    }
    return json({ error: 'not found' }, 404);
  };
}

// What the directory was asked to bind as
const binds: string[] = [];

// A directory where grace's password is "her password", in cn=operators;
// "down" cannot be reached
const directory = (): LdapClient => ({
  async startTLS() {},
  async bind(dn, password) {
    binds.push(dn);
    if (dn.startsWith('uid=down,')) {
      throw Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:636'), { code: 'ECONNREFUSED' });
    }
    // DNs compare without case, as directories compare them
    if (dn.toLowerCase() !== 'uid=grace,ou=people,dc=example' || password !== 'her password') {
      throw Object.assign(new Error('Invalid credentials'), { code: 49 });
    }
  },
  async search() {
    return {
      searchEntries: [{ dn: 'uid=grace,ou=people,dc=example', uid: 'grace', cn: 'Grace Hopper', memberOf: ['cn=operators,dc=example'] }],
    };
  },
  async unbind() {},
});

interface Setup {
  url: string;
  idp: FakeProvider;
  users: UserStore;
  auth: Auth;
  warnings: string[];
  dir: string;
}

async function withSso(run: (setup: Setup) => Promise<void>, oidc: Partial<OidcConfig> = {}): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-sso-'));
  const idp = new FakeProvider();
  const warnings: string[] = [];
  const logger = { debug() {}, info() {}, warn: (text: string) => warnings.push(text), error: (text: string) => warnings.push(text) };
  const users = new UserStore(path.join(dir, 'users.json'));
  process.env.TASSELLO_ADMIN_PASSWORD = 'a long enough passphrase';
  const auth = new Auth({
    enabled: true,
    users,
    dir,
    port: 8080,
    tls: false,
    idleHours: 12,
    hostname: 'robot',
    logger,
    tokens: new TokenStore(path.join(dir, 'tokens.json')),
    providers: [LDAP, { ...OIDC, ...oidc }],
    ldapConnect: directory,
    fetch: idp.fetch,
  });
  try {
    await auth.init();
  } finally {
    delete process.env.TASSELLO_ADMIN_PASSWORD;
  }
  const server: Server = createServer((req, res) => {
    const route = new URL(req.url ?? '/', 'http://x').pathname.split('/').slice(1);
    const answer =
      route[1] === 'auth'
        ? auth.handle(req, res, route.slice(2))
        : auth.require(req, 'viewer').then((identity) => res.writeHead(200).end(JSON.stringify(identity.user)));
    answer.catch((e: unknown) => {
      res.writeHead(e instanceof HttpError ? e.status : 500).end(JSON.stringify({ error: String((e as Error).message) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await run({ url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, idp, users, auth, warnings, dir });
  } finally {
    server.close();
    await auth.stop();
    // A save of the sessions may still be landing: retried
    await rm(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

// The cookies a response sets, by name
function setCookies(response: Response): Map<string, string> {
  return new Map(
    response.headers.getSetCookie().map((cookie) => {
      const [pair] = cookie.split(';');
      const at = pair.indexOf('=');
      return [pair.slice(0, at), cookie];
    }),
  );
}

function cookieValue(cookie: string | undefined): string {
  return cookie ? cookie.split(';')[0].split('=').slice(1).join('=') : '';
}

// The state cookie of a sign-in (one per sign-in under way), as a Cookie header
function stateCookieOf(response: Response): { header: string; setCookie: string } {
  const entry = [...setCookies(response)].find(([name]) => name.startsWith('tassello_oidc_8080_'));
  assert.ok(entry, 'a state cookie');
  return { header: `${entry[0]}=${cookieValue(entry[1])}`, setCookie: entry[1] };
}

// Through the provider's sign-in: the callback's response
async function signIn(url: string, idp: FakeProvider, tamper?: { state?: string; cookie?: string | null }): Promise<Response> {
  const start = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
  assert.equal(start.status, 302);
  const stateCookie = stateCookieOf(start);
  assert.match(stateCookie.setCookie, /HttpOnly; SameSite=Lax; Max-Age=600/);
  assert.match(stateCookie.setCookie, /Path=\/api\/auth\/oidc/);
  const { state, code } = idp.authorize(start.headers.get('location')!);
  const cookie = tamper?.cookie === undefined ? stateCookie.header : tamper.cookie;
  return fetch(`${url}/api/auth/oidc/idp/callback?code=${code}&state=${tamper?.state ?? state}`, {
    redirect: 'manual',
    headers: cookie ? { Cookie: cookie } : {},
  });
}

function session(response: Response): string {
  const cookie = setCookies(response).get('tassello_session_8080');
  assert.ok(cookie, 'a session cookie');
  return `tassello_session_8080=${cookieValue(cookie)}`;
}

async function whoAmI(url: string, cookie: string) {
  return (await (await fetch(`${url}/api/auth/session`, { headers: { Cookie: cookie } })).json()) as {
    user: { username: string; role: string; provider: string; displayName: string } | null;
    providers: { id: string; kind: string; label: string }[];
  };
}

test('the sign-in page lists the ways to sign in', async () => {
  await withSso(async ({ url }) => {
    const status = await whoAmI(url, '');
    assert.equal(status.user, null);
    assert.deepEqual(status.providers, [
      { id: 'local', kind: 'password', label: 'Local account' },
      { id: 'corp', kind: 'password', label: 'Corporate' },
      { id: 'idp', kind: 'redirect', label: 'Company SSO' },
    ]);
  });
});

test('OIDC: signed in with the provider, the role from the groups, kept with the users', async () => {
  await withSso(async ({ url, idp, users }) => {
    const back = await signIn(url, idp);
    assert.equal(back.status, 302);
    assert.equal(back.headers.get('location'), '/');
    // The state cookie is cleared, the session's is set: Strict, 8 hours
    const cookies = setCookies(back);
    assert.match(stateCookieOf(back).setCookie, /Max-Age=0/);
    assert.match(cookies.get('tassello_session_8080')!, /HttpOnly; SameSite=Strict; Max-Age=28800/);
    const me = await whoAmI(url, session(back));
    assert.deepEqual(me.user, { username: 'grace@example.com', displayName: 'Grace Hopper', role: 'operator', provider: 'idp' });
    // The client authenticated with Basic, and PKCE's verifier
    const [request] = idp.tokenRequests;
    assert.equal(request.authorization, `Basic ${Buffer.from(`${CLIENT}:client%20secret`).toString('base64')}`);
    assert.ok(request.body.get('code_verifier'));
    const stored = users.get('grace@example.com')!;
    assert.equal(stored.provider, 'idp');
    assert.equal(stored.password, '');
    assert.ok(stored.lastLogin);
  });
});

test('OIDC: the role follows the groups at the next sign-in', async () => {
  await withSso(async ({ url, idp }) => {
    await signIn(url, idp);
    idp.next = (nonce) => ({ claims: idp.claims(nonce, { groups: ['robot-operators', 'robot-admins'] }) });
    const me = await whoAmI(url, session(await signIn(url, idp)));
    assert.equal(me.user?.role, 'admin');
  });
});

test('OIDC: refused, and back at the sign-in saying why', async () => {
  await withSso(async ({ url, idp, warnings }) => {
    const refusals: [string, (nonce: string) => Issue, RegExp][] = [
      ['in no group', (nonce) => ({ claims: idp.claims(nonce, { groups: ['everyone'] }) }), /in no group allowed/],
      ['another nonce', () => ({ claims: idp.claims('another') }), /another sign-in/],
      ['another audience', (nonce) => ({ claims: idp.claims(nonce, { aud: 'someone-else' }) }), /another client/],
      ['another issuer', (nonce) => ({ claims: idp.claims(nonce, { iss: 'https://evil.example' }) }), /another issuer/],
      ['expired', (nonce) => ({ claims: idp.claims(nonce, { exp: Math.floor(Date.now() / 1000) - 600 }) }), /expired/],
      ['unsigned', (nonce) => ({ claims: idp.claims(nonce), alg: 'none' }), /not an algorithm accepted/],
      ['HMAC', (nonce) => ({ claims: idp.claims(nonce), alg: 'HS256' }), /not an algorithm accepted/],
      [
        'another key',
        (nonce) => ({ claims: idp.claims(nonce), key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }),
        /signature is wrong/,
      ],
      ['an unknown key id', (nonce) => ({ claims: idp.claims(nonce), kid: 'key-2' }), /does not publish/],
      ['no username', (nonce) => ({ claims: idp.claims(nonce, { preferred_username: undefined }) }), /no "preferred_username"/],
      ['a username not allowed', (nonce) => ({ claims: idp.claims(nonce, { preferred_username: 'Grace Hopper' }) }), /cannot be used on this robot/],
    ];
    for (const [what, issue, message] of refusals) {
      idp.next = issue;
      const back = await signIn(url, idp);
      assert.equal(back.status, 302, what);
      const location = new URL(back.headers.get('location')!, 'http://robot');
      assert.equal(location.pathname, '/', what);
      assert.match(location.searchParams.get('signin-error') ?? '', message, what);
      assert.ok(!setCookies(back).has('tassello_session_8080'), `${what}: no session`);
    }
    assert.ok(warnings.some((w) => w.includes('none of them listed')));
  });
});

test('OIDC: a state not started in this browser, or used twice, signs no one in', async () => {
  await withSso(async ({ url, idp }) => {
    // Someone else's code and state, slipped into this browser (login CSRF)
    const noCookie = await signIn(url, idp, { cookie: null });
    assert.match(noCookie.headers.get('location')!, /signin-error=This%20sign-in%20expired/);
    assert.ok(!setCookies(noCookie).has('tassello_session_8080'));
    const otherState = await signIn(url, idp, { state: 'made-up' });
    assert.match(otherState.headers.get('location')!, /signin-error/);

    const start = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
    const cookie = stateCookieOf(start).header;
    const { state, code } = idp.authorize(start.headers.get('location')!);
    const callback = `${url}/api/auth/oidc/idp/callback?code=${code}&state=${state}`;
    assert.equal((await fetch(callback, { redirect: 'manual', headers: { Cookie: cookie } })).headers.get('location'), '/');
    const again = await fetch(callback, { redirect: 'manual', headers: { Cookie: cookie } });
    assert.match(again.headers.get('location')!, /signin-error/);
  });
});

test('OIDC: the provider refusing, or an unknown provider', async () => {
  await withSso(async ({ url }) => {
    const start = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
    const state = new URL(start.headers.get('location')!).searchParams.get('state');
    const cookie = stateCookieOf(start).header;
    const denied = await fetch(`${url}/api/auth/oidc/idp/callback?error=access_denied&error_description=Not+assigned&state=${state}`, {
      redirect: 'manual',
      headers: { Cookie: cookie },
    });
    assert.match(decodeURIComponent(denied.headers.get('location')!), /Company SSO refused: Not assigned/);
    const unknown = await fetch(`${url}/api/auth/oidc/nope/start`, { redirect: 'manual' });
    assert.match(unknown.headers.get('location')!, /signin-error=No%20identity%20provider/);
  });
});

test('a provider cannot take a local username, nor its users sign in locally', async () => {
  await withSso(async ({ url, idp }) => {
    idp.next = (nonce) => ({ claims: idp.claims(nonce, { preferred_username: 'admin', groups: ['robot-admins'] }) });
    const back = await signIn(url, idp);
    assert.match(decodeURIComponent(back.headers.get('location')!), /admin is of a local user/);

    idp.next = (nonce) => ({ claims: idp.claims(nonce) });
    await signIn(url, idp);
    const local = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { [DASHBOARD_CLIENT_HEADER]: '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'grace@example.com', password: '' }),
    });
    assert.equal(local.status, 401);
  });
});

test('LDAP: the same form, choosing the directory', async () => {
  await withSso(async ({ url }) => {
    const login = (password: string, provider = 'corp') =>
      fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { [DASHBOARD_CLIENT_HEADER]: '', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'Grace', password, provider }),
      });
    assert.equal((await login('wrong')).status, 401);
    assert.equal((await login('her password', 'nope')).status, 400);
    const ok = await login('her password');
    assert.equal(ok.status, 200);
    const me = await whoAmI(url, session(ok));
    assert.deepEqual(me.user, { username: 'grace', displayName: 'Grace Hopper', role: 'operator', provider: 'corp' });
    // 12 hours, the directory's sessionHours
    assert.match(setCookies(ok).get('tassello_session_8080')!, /Max-Age=43200/);
    // Their password is the directory's
    const change = await fetch(`${url}/api/auth/password`, {
      method: 'POST',
      headers: { [DASHBOARD_CLIENT_HEADER]: '', 'Content-Type': 'application/json', Cookie: session(ok) },
      body: JSON.stringify({ current: 'her password', password: 'another long passphrase' }),
    });
    assert.equal(change.status, 409);
  });
});

test('a provider user disabled here is out, and stays out', async () => {
  await withSso(async ({ url, idp, users }) => {
    const cookie = session(await signIn(url, idp));
    await users.update('grace@example.com', { disabled: true });
    assert.equal((await whoAmI(url, cookie)).user, null);
    const again = await signIn(url, idp);
    assert.match(decodeURIComponent(again.headers.get('location')!), /disabled on this robot/);
  });
});

test('their role is the groups\', and a local administrator must stay', async () => {
  await withSso(async ({ url, idp, users }) => {
    idp.next = (nonce) => ({ claims: idp.claims(nonce, { groups: ['robot-admins'] }) });
    await signIn(url, idp);
    await assert.rejects(users.update('grace@example.com', { role: 'viewer' }), /comes from their groups/);
    await assert.rejects(users.update('grace@example.com', { password: 'a new long passphrase' }), /idp's to change/);
    // grace is an administrator, but not one who can sign in without the provider
    await assert.rejects(users.update('admin', { disabled: true }), /administrator left/);
  });
});

test('the ID token check, alone', async () => {
  const idp = new FakeProvider();
  const provider = new OidcProvider(OIDC, idp.fetch);
  const token = idp.token({ claims: idp.claims('n') });
  assert.equal((await provider.verifyIdToken(token, 'n')).sub, 'user-1');
  await assert.rejects(provider.verifyIdToken(token.slice(0, -4) + 'AAAA', 'n'), /signature is wrong/);
  await assert.rejects(provider.verifyIdToken('a.b', 'n'), /not a signed JWT/);
});

test('OIDC: a username taken over by another account at the provider is refused', async () => {
  await withSso(async ({ url, idp, users }) => {
    await signIn(url, idp);
    assert.equal(users.get('grace@example.com')?.subject, 'user-1');
    // Renamed or reassigned at the provider: another sub, the same username
    idp.next = (nonce) => ({ claims: idp.claims(nonce, { sub: 'user-2' }) });
    const back = await signIn(url, idp);
    assert.match(decodeURIComponent(back.headers.get('location')!), /belonged to another idp account/);
    assert.ok(!setCookies(back).has('tassello_session_8080'));
    // Removed by an administrator: theirs from now on
    await users.remove('grace@example.com');
    assert.equal((await whoAmI(url, session(await signIn(url, idp)))).user?.username, 'grace@example.com');
    assert.equal(users.get('grace@example.com')?.subject, 'user-2');
  });
});

test('OIDC: signing in by email needs an email the provider verified', async () => {
  await withSso(
    async ({ url, idp }) => {
      idp.next = (nonce) => ({ claims: idp.claims(nonce, { email: 'grace@example.com' }) });
      assert.match(decodeURIComponent((await signIn(url, idp)).headers.get('location')!), /has not verified this email/);
      idp.next = (nonce) => ({ claims: idp.claims(nonce, { email: 'grace@example.com', email_verified: true }) });
      assert.equal((await signIn(url, idp)).headers.get('location'), '/');
    },
    { usernameClaim: 'email' },
  );
});

test('OIDC: two sign-ins under way, in two tabs, do not undo each other', async () => {
  await withSso(async ({ url, idp }) => {
    const first = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
    const second = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
    const cookies = `${stateCookieOf(first).header}; ${stateCookieOf(second).header}`;
    for (const start of [first, second]) {
      const { state, code } = idp.authorize(start.headers.get('location')!);
      const back = await fetch(`${url}/api/auth/oidc/idp/callback?code=${code}&state=${state}`, {
        redirect: 'manual',
        headers: { Cookie: cookies },
      });
      assert.equal(back.headers.get('location'), '/');
    }
  });
});

test('OIDC: sign-ins started too often from one address are refused', async () => {
  await withSso(async ({ url, warnings }) => {
    const starts = [];
    for (let i = 0; i < 121; i++) {
      starts.push((await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT)).headers.get('location')!);
    }
    assert.ok(starts.slice(0, 120).every((location) => location.startsWith(ISSUER)));
    assert.match(decodeURIComponent(starts[120]), /Too many sign-ins started/);
    assert.ok(warnings.some((w) => w.includes('too many started')));
  });
});

test('OIDC: a provider that cannot be reached is said so, without its details', async () => {
  await withSso(async ({ url, idp }) => {
    const start = await fetch(`${url}/api/auth/oidc/idp/start`, AT_ROBOT);
    const { state, code } = idp.authorize(start.headers.get('location')!);
    idp.down = true;
    const back = await fetch(`${url}/api/auth/oidc/idp/callback?code=${code}&state=${state}`, {
      redirect: 'manual',
      headers: { Cookie: stateCookieOf(start).header },
    });
    const message = decodeURIComponent(back.headers.get('location')!);
    assert.match(message, /Company SSO cannot be reached/);
    assert.doesNotMatch(message, /fetch failed/);
  });
});

test('OIDC: userinfo only over https, and keys only of their algorithm\'s curve', async () => {
  const idp = new FakeProvider();
  idp.metadata = { userinfo_endpoint: 'http://internal.example/userinfo' };
  const provider = new OidcProvider(OIDC, idp.fetch);
  const { pending, url } = await provider.start();
  const { code } = idp.authorize(url);
  // No groups in the ID token: userinfo would be asked, but not over http
  idp.next = (nonce) => ({ claims: idp.claims(nonce, { groups: undefined }) });
  const profile = await provider.finish(new URLSearchParams({ code, state: pending.state }), pending);
  assert.deepEqual(profile.groups, []);
  assert.equal(profile.subject, 'user-1');
  assert.ok(!idp.fetched.some((fetched) => fetched.startsWith('http://internal')));

  // An ES256 token, verified with a P-384 key: refused
  const p384 = generateKeyPairSync('ec', { namedCurve: 'P-384' });
  idp.extraKeys = [{ ...(p384.publicKey.export({ format: 'jwk' }) as JsonWebKey), kid: 'ec', use: 'sig' }];
  const fresh = new OidcProvider(OIDC, idp.fetch);
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: 'ec' })).toString('base64url');
  const payload = Buffer.from(JSON.stringify(idp.claims('n'))).toString('base64url');
  const signature = sign('sha384', Buffer.from(`${header}.${payload}`), { key: p384.privateKey, dsaEncoding: 'ieee-p1363' });
  await assert.rejects(fresh.verifyIdToken(`${header}.${payload}.${signature.toString('base64url')}`, 'n'), /does not publish/);
});

test('LDAP: usernames as the directory has them, its answers told apart', async () => {
  await withSso(async ({ url }) => {
    const login = (username: string, password: string) =>
      fetch(`${url}/api/auth/login`, {
        method: 'POST',
        headers: { [DASHBOARD_CLIENT_HEADER]: '', 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, provider: 'corp' }),
      });
    // Not one of Tassello's usernames, but the directory's to check
    binds.length = 0;
    assert.equal((await login("o'brien", 'whatever')).status, 401);
    assert.deepEqual(binds, ["uid=o'brien,ou=people,dc=example"]);
    // Cannot be reached: 503, and not counted as a wrong password
    for (let i = 0; i < 8; i++) {
      assert.equal((await login('down', 'whatever')).status, 503);
    }
    // Wrong passwords: 401, then slowed down
    const statuses = [];
    for (let i = 0; i < 7; i++) {
      statuses.push((await login('grace', 'wrong')).status);
    }
    assert.deepEqual(statuses.slice(0, 5), [401, 401, 401, 401, 401]);
    assert.equal(statuses.at(-1), 429);
  });
});

test('a session of a provider removed from providers.json ends', async () => {
  await withSso(async ({ url, idp, dir, users, auth }) => {
    const cookie = session(await signIn(url, idp));
    // Its sessions saved, as at a restart
    await auth.stop();
    const key = createHash('sha256').update(cookie.split('=')[1]).digest('hex');
    const logger = { debug() {}, info() {}, warn() {}, error() {} };
    const without = new Auth({
      enabled: true,
      users,
      dir,
      port: 8080,
      tls: false,
      idleHours: 12,
      hostname: 'robot',
      logger,
      tokens: new TokenStore(path.join(dir, 'tokens.json')),
      providers: [LDAP],
    });
    await without.init();
    try {
      assert.equal(await without.lookup(key), null);
    } finally {
      await without.stop();
    }
  });
});

test('OIDC: started at another address, the sign-in moves to the one the provider comes back to', async () => {
  await withSso(async ({ url, idp }) => {
    // Opened as 127.0.0.1: the state cookie would not reach robot.example
    const elsewhere = await fetch(`${url}/api/auth/oidc/idp/start`, { redirect: 'manual' });
    assert.equal(elsewhere.status, 302);
    assert.equal(elsewhere.headers.get('location'), 'https://robot.example/api/auth/oidc/idp/start?moved=1');
    assert.equal(elsewhere.headers.getSetCookie().length, 0);
    // Moved once already (a proxy hiding the host): not again
    const moved = await fetch(`${url}/api/auth/oidc/idp/start?moved=1`, { redirect: 'manual' });
    assert.ok(moved.headers.get('location')!.startsWith(`${ISSUER}/authorize`));
    idp.authorize(moved.headers.get('location')!);
  });
});

test('OIDC: signing out signs out at the provider too, when it can', async () => {
  await withSso(async ({ url, idp }) => {
    idp.metadata = { end_session_endpoint: `${ISSUER}/logout` };
    const cookie = session(await signIn(url, idp));
    const out = await fetch(`${url}/api/auth/logout`, { method: 'POST', headers: { [DASHBOARD_CLIENT_HEADER]: '', Cookie: cookie } });
    assert.equal(out.status, 200);
    const redirect = new URL(((await out.json()) as { redirect: string }).redirect);
    assert.equal(redirect.origin + redirect.pathname, `${ISSUER}/logout`);
    assert.equal(redirect.searchParams.get('client_id'), CLIENT);
    assert.equal(redirect.searchParams.get('post_logout_redirect_uri'), 'https://robot.example/');
    // The ID token of that sign-in, signed by the provider
    assert.equal(redirect.searchParams.get('id_token_hint')!.split('.').length, 3);
    assert.equal((await whoAmI(url, cookie)).user, null);
    // A directory's user, or a provider without end_session_endpoint: only here
    const ldap = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { [DASHBOARD_CLIENT_HEADER]: '', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'grace', password: 'her password', provider: 'corp' }),
    });
    const ldapOut = await fetch(`${url}/api/auth/logout`, {
      method: 'POST',
      headers: { [DASHBOARD_CLIENT_HEADER]: '', Cookie: session(ldap) },
    });
    assert.equal(ldapOut.status, 204);
  });
});
