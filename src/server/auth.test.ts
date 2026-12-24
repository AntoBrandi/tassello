import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import type { DeviceInfo, NewDevice, PairingInvite } from '../shared/auth.ts';
import { parseRobotLink, proofText } from '../shared/mobile.ts';
import { DASHBOARD_CLIENT_HEADER } from '../shared/protocol.ts';
import { Auth, parseCookies, Throttle, type PhoneRobot } from './auth.ts';
import { DeviceStore } from './devices.ts';
import { HttpError } from './panels.ts';
import { TokenStore } from './tokens.ts';
import { UserStore } from './users.ts';

const PASSWORD = 'a long enough passphrase';
const PHONE_ROBOT: PhoneRobot = {
  identity: { id: 'AAAAAAAAAAAAAAAAAAAAAA', name: 'Warehouse 1', contract: 1, auth: true, hub: false },
  fingerprint: 'f'.repeat(43),
  addresses: () => ['https://192.168.1.40:8080'],
};

interface Setup {
  auth: Auth;
  users: UserStore;
  url: string;
  warnings: string[];
  dir: string;
}

// An Auth behind a server: /api/auth/... and /api/watch (a viewer's),
// /api/drive (an operator's)
async function withAuth(
  run: (setup: Setup) => Promise<void>,
  options: { enabled?: boolean; idleHours?: number; dir?: string; anonymousRole?: 'viewer' | null } = {},
): Promise<void> {
  const dir = options.dir ?? (await mkdtemp(path.join(tmpdir(), 'tassello-auth-')));
  const warnings: string[] = [];
  const logger = { debug() {}, info() {}, warn: (text: string) => warnings.push(text), error() {} };
  const users = new UserStore(path.join(dir, 'users.json'));
  const auth = new Auth({
    enabled: options.enabled ?? true,
    users,
    dir,
    port: 8080,
    tls: false,
    idleHours: options.idleHours ?? 12,
    hostname: 'robot',
    logger,
    anonymousRole: options.anonymousRole,
    tokens: new TokenStore(path.join(dir, 'tokens.json')),
    devices: new DeviceStore(path.join(dir, 'devices.json')),
    robot: PHONE_ROBOT,
  });
  await auth.init();
  const server: Server = createServer((req, res) => {
    const route = new URL(req.url ?? '/', 'http://x').pathname.split('/').slice(1);
    const answer =
      route[1] === 'auth'
        ? auth.handle(req, res, route.slice(2))
        : auth.require(req, route[1] === 'drive' ? 'operator' : 'viewer').then((identity) => {
            res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(identity.user));
          });
    answer.catch((e: unknown) => {
      const status = e instanceof HttpError ? e.status : e instanceof SyntaxError ? 400 : 500;
      res.writeHead(status, { 'Content-Type': 'application/json', ...(e instanceof HttpError ? e.headers : {}) });
      res.end(JSON.stringify({ error: String((e as Error).message) }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    await run({ auth, users, url, warnings, dir });
  } finally {
    server.close();
    await auth.stop();
    if (!options.dir) {
      // Again if a last save lands meanwhile
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
    }
  }
}

// A browser of the dashboard: its cookie, and the header of its pages
class Browser {
  cookie = '';
  readonly base: string;

  constructor(base: string) {
    this.base = base;
  }

  async call(method: string, route: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(`${this.base}${route}`, {
      method,
      headers: {
        ...(method === 'GET' ? {} : { [DASHBOARD_CLIENT_HEADER]: '' }),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = response.headers.get('set-cookie');
    if (set) {
      this.cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    }
    const text = await response.text();
    return { status: response.status, headers: response.headers, body: text ? JSON.parse(text) : null };
  }

  login(username: string, password = PASSWORD) {
    return this.call('POST', '/api/auth/login', { username, password });
  }
}

test('Throttle lets a few failures go, then doubles the wait', () => {
  const throttle = new Throttle(3);
  for (let i = 0; i < 3; i++) {
    assert.equal(throttle.waitMs('ada', 1000), 0);
    throttle.fail('ada', 1000);
  }
  assert.equal(throttle.waitMs('ada', 1000), 1000);
  throttle.fail('ada', 1000);
  assert.equal(throttle.waitMs('ada', 1000), 2000);
  assert.equal(throttle.waitMs('ada', 3500), 0);
  assert.equal(throttle.waitMs('bob', 1000), 0);
  throttle.succeed('ada');
  assert.equal(throttle.waitMs('ada', 1000), 0);
});

test('parseCookies keeps the first of a name', () => {
  const cookies = parseCookies('a=1; b = 2 ;a=3; junk; c=x=y');
  assert.deepEqual([...cookies], [['a', '1'], ['b', '2'], ['c', 'x=y']]);
  assert.equal(parseCookies(undefined).size, 0);
});

test('without sign-in, everyone is an administrator', async () => {
  await withAuth(
    async ({ url }) => {
      const browser = new Browser(url);
      const { body } = await browser.call('GET', '/api/auth/session');
      assert.equal(body.enabled, false);
      assert.equal(body.user.role, 'admin');
      assert.equal((await browser.call('GET', '/api/drive')).status, 200);
      assert.equal((await browser.login('ada')).status, 404);
    },
    { enabled: false },
  );
});

test('a robot without users gets admin, whose made password is changed first', async () => {
  await withAuth(async ({ auth, url, warnings, dir }) => {
    const file = path.join(dir, 'initial-admin-password');
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    const password = (await readFile(file, 'utf8')).trim();
    assert.match(password, /^[A-Za-z0-9_-]{16}$/);
    // The log says where, never what
    assert.match(warnings.join('\n'), /initial-admin-password/);
    assert.equal(warnings.join('\n').includes(password), false);

    const browser = new Browser(url);
    const signedIn = await browser.login('admin', password);
    assert.equal(signedIn.status, 200);
    assert.equal(signedIn.body.mustChangePassword, true);
    assert.equal((await browser.call('GET', '/api/auth/session')).body.mustChangePassword, true);
    // Nothing else until then
    assert.equal((await browser.call('GET', '/api/watch')).status, 403);
    const upgrade = await auth.verifyUpgrade({
      headers: { host: 'robot', origin: 'http://robot', cookie: browser.cookie },
      socket: { remoteAddress: '10.0.0.2' },
    } as never);
    assert.deepEqual(upgrade, { status: 403, reason: 'Choose a new password first' });

    const same = await browser.call('POST', '/api/auth/password', { current: password, password });
    assert.equal(same.status, 400);
    const changed = await browser.call('POST', '/api/auth/password', { current: password, password: PASSWORD });
    assert.equal(changed.status, 204);
    assert.equal((await browser.call('GET', '/api/drive')).status, 200);
    assert.equal((await browser.call('GET', '/api/auth/session')).body.mustChangePassword, false);
    await assert.rejects(stat(file), { code: 'ENOENT' });
  });
});

test('TASSELLO_ADMIN_PASSWORD gives admin its first password, not to be changed', async () => {
  process.env.TASSELLO_ADMIN_PASSWORD = 'fleet provisioning secret';
  try {
    await withAuth(async ({ url, dir }) => {
      await assert.rejects(stat(path.join(dir, 'initial-admin-password')), { code: 'ENOENT' });
      const browser = new Browser(url);
      const signedIn = await browser.login('admin', 'fleet provisioning secret');
      assert.equal(signedIn.body.mustChangePassword, false);
      assert.equal((await browser.call('GET', '/api/drive')).status, 200);
    });
    process.env.TASSELLO_ADMIN_PASSWORD = 'short';
    await assert.rejects(withAuth(async () => {}), /TASSELLO_ADMIN_PASSWORD: At least 12/);
  } finally {
    delete process.env.TASSELLO_ADMIN_PASSWORD;
  }
});

test('signing in gives a session cookie only the server reads', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'operator', password: PASSWORD });
    const browser = new Browser(url);
    assert.equal((await browser.call('GET', '/api/watch')).status, 401);
    const { status, headers, body } = await browser.login('ADA');
    assert.equal(status, 200);
    assert.deepEqual(body.user, { username: 'ada', displayName: 'ada', role: 'operator', provider: 'local' });
    const cookie = headers.get('set-cookie') ?? '';
    assert.match(cookie, /^tassello_session_8080=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=604800$/);
    assert.equal((await browser.call('GET', '/api/drive')).status, 200);
    assert.equal((await browser.call('GET', '/api/auth/session')).body.user.username, 'ada');

    const proxied = await new Browser(url).call('POST', '/api/auth/login', { username: 'ada', password: PASSWORD }, { 'X-Forwarded-Proto': 'https' });
    assert.match(proxied.headers.get('set-cookie') ?? '', /; Secure$/);
  });
});

test('wrong usernames and passwords get the same answer, and slow down', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const browser = new Browser(url);
    const unknown = await browser.login('nobody');
    const wrong = await browser.login('ada', 'not the password');
    assert.equal(unknown.status, 401);
    assert.deepEqual(unknown.body, wrong.body);
    // Five for a username: the one above, then four
    for (let i = 0; i < 4; i++) {
      assert.equal((await browser.login('ada', 'not the password')).status, 401);
    }
    const throttled = await browser.login('ada');
    assert.equal(throttled.status, 429);
    assert.ok(Number(throttled.headers.get('retry-after')) >= 1);
    assert.equal(browser.cookie, '');
  });
});

test('a disabled user cannot sign in, and their sessions end', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    await users.add({ username: 'bob', role: 'viewer', password: PASSWORD });
    const bob = new Browser(url);
    await bob.login('bob');
    const ada = new Browser(url);
    await ada.login('ada');
    assert.equal((await ada.call('PATCH', '/api/auth/users/bob', { disabled: true })).status, 200);
    assert.equal((await bob.call('GET', '/api/watch')).status, 401);
    assert.equal((await bob.login('bob')).status, 401);
  });
});

test('changes come from the dashboard’s pages only', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const response = await fetch(`${url}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'ada', password: PASSWORD }),
    });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get('set-cookie'), null);
  });
});

test('--anonymous-role viewer: watching without signing in, operating signed in', async () => {
  await withAuth(
    async ({ url, users }) => {
      await users.add({ username: 'ada', role: 'operator', password: PASSWORD });
      const guest = new Browser(url);
      const { body } = await guest.call('GET', '/api/auth/session');
      assert.equal(body.anonymous, true);
      assert.equal(body.user.role, 'viewer');
      assert.equal((await guest.call('GET', '/api/watch')).status, 200);
      const refused = await guest.call('GET', '/api/drive');
      assert.equal(refused.status, 403);
      // A guest has no password to change
      assert.equal((await guest.call('POST', '/api/auth/password', { current: 'x', password: 'y' })).status, 401);

      const ada = new Browser(url);
      await ada.login('ada');
      const signedIn = (await ada.call('GET', '/api/auth/session')).body;
      assert.equal(signedIn.anonymous, false);
      assert.equal(signedIn.user.username, 'ada');
      assert.equal((await ada.call('GET', '/api/drive')).status, 200);
      // Signed out: a guest again
      await ada.call('POST', '/api/auth/logout');
      assert.equal((await ada.call('GET', '/api/auth/session')).body.anonymous, true);
    },
    { anonymousRole: 'viewer' },
  );
});

test('signing out ends the session', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const browser = new Browser(url);
    await browser.login('ada');
    const cookie = browser.cookie;
    assert.equal((await browser.call('POST', '/api/auth/logout')).status, 204);
    assert.equal(browser.cookie, '');
    browser.cookie = cookie;
    assert.equal((await browser.call('GET', '/api/watch')).status, 401);
  });
});

test('a new password ends the other sessions, not this one', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const phone = new Browser(url);
    await phone.login('ada');
    const laptop = new Browser(url);
    await laptop.login('ada');
    const wrong = await laptop.call('POST', '/api/auth/password', { current: 'nope', password: 'brand new passphrase' });
    assert.equal(wrong.status, 403);
    const changed = await laptop.call('POST', '/api/auth/password', { current: PASSWORD, password: 'brand new passphrase' });
    assert.equal(changed.status, 204);
    assert.equal((await laptop.call('GET', '/api/watch')).status, 200);
    assert.equal((await phone.call('GET', '/api/watch')).status, 401);
    assert.equal((await new Browser(url).login('ada', 'brand new passphrase')).status, 200);
  });
});

test('roles: users are managed by administrators, operators drive', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const admin = new Browser(url);
    await admin.login('ada');
    const added = await admin.call('POST', '/api/auth/users', { username: 'vic', role: 'viewer', password: PASSWORD, displayName: 'Vic' });
    assert.equal(added.status, 201);
    assert.equal(added.body.password, undefined);
    const listed = await admin.call('GET', '/api/auth/users');
    assert.deepEqual(listed.body.map((u: { username: string }) => u.username), ['ada', 'admin', 'vic']);
    assert.equal(JSON.stringify(listed.body).includes('scrypt'), false);

    // A password an administrator made: theirs to choose first
    const viewer = new Browser(url);
    assert.equal((await viewer.login('vic')).body.mustChangePassword, true);
    assert.equal((await viewer.call('GET', '/api/watch')).status, 403);
    await viewer.call('POST', '/api/auth/password', { current: PASSWORD, password: 'their own passphrase' });
    assert.equal((await viewer.call('GET', '/api/watch')).status, 200);
    assert.equal((await viewer.call('GET', '/api/drive')).status, 403);
    assert.equal((await viewer.call('GET', '/api/auth/users')).status, 403);
    assert.equal((await viewer.call('POST', '/api/auth/users', { username: 'eve', role: 'admin', password: PASSWORD })).status, 403);

    // Their next requests are an operator's
    await admin.call('PATCH', '/api/auth/users/vic', { role: 'operator' });
    assert.equal((await viewer.call('GET', '/api/drive')).status, 200);
    assert.equal((await admin.call('DELETE', '/api/auth/users/admin')).status, 204);
    assert.equal((await admin.call('PATCH', '/api/auth/users/ada', { role: 'viewer' })).status, 409);
    assert.equal((await admin.call('DELETE', '/api/auth/users/vic')).status, 204);
    assert.equal((await viewer.call('GET', '/api/watch')).status, 401);
  });
});

test('sessions outlive a restart of the server', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-auth-'));
  try {
    let cookie = '';
    await withAuth(
      async ({ url, users }) => {
        await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
        const browser = new Browser(url);
        await browser.login('ada');
        cookie = browser.cookie;
      },
      { dir },
    );
    await withAuth(
      async ({ url }) => {
        const browser = new Browser(url);
        browser.cookie = cookie;
        assert.equal((await browser.call('GET', '/api/watch')).status, 200);
      },
      { dir },
    );
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
});

test('an idle session ends', async () => {
  await withAuth(
    async ({ url, users }) => {
      await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
      const browser = new Browser(url);
      await browser.login('ada');
      await new Promise((resolve) => setTimeout(resolve, 60));
      assert.equal((await browser.call('GET', '/api/watch')).status, 401);
    },
    // 36 ms
    { idleHours: 0.00001 },
  );
});

test('tampered cookies are refused', async () => {
  await withAuth(async ({ url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const browser = new Browser(url);
    await browser.login('ada');
    browser.cookie = `${browser.cookie.slice(0, -2)}xx`;
    assert.equal((await browser.call('GET', '/api/watch')).status, 401);
    browser.cookie = `tassello_session_8080=${'a'.repeat(500)}`;
    assert.equal((await browser.call('GET', '/api/watch')).status, 401);
  });
});

test('WebSockets open for signed-in users of the dashboard’s own pages', async () => {
  await withAuth(async ({ auth, url, users }) => {
    await users.add({ username: 'ada', role: 'viewer', password: PASSWORD });
    const browser = new Browser(url);
    await browser.login('ada');
    const upgrade = (headers: Record<string, string>) =>
      auth.verifyUpgrade({ headers: { host: 'robot:8080', ...headers }, socket: { remoteAddress: '10.0.0.2' } } as never);

    const ok = await upgrade({ origin: 'http://robot:8080', cookie: browser.cookie });
    assert.ok('user' in ok && ok.user.username === 'ada');
    assert.deepEqual(await upgrade({ origin: 'http://robot:8080' }), { status: 401, reason: 'Sign in first' });
    // Another site's page, even with the cookie a browser would not send
    assert.equal(((await upgrade({ origin: 'http://evil.example', cookie: browser.cookie })) as { status: number }).status, 403);
    assert.equal(((await upgrade({ origin: 'null', cookie: browser.cookie })) as { status: number }).status, 403);
    // Behind a proxy, the host it was reached at
    const proxied = await upgrade({ origin: 'https://robots.example', 'x-forwarded-host': 'robots.example', cookie: browser.cookie });
    assert.ok('user' in proxied);
  });
});

test('a hub reaches the robot with a token, for its users, never above the token’s role', async () => {
  await withAuth(async ({ auth, url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    const made = await auth.tokens.add('hub-ops', 'operator');
    const hub = new Browser(url);
    const as = (role: string, user = 'bob', name?: string) => ({
      Authorization: `Bearer ${made.token}`,
      'X-Tassello-Acting-User': user,
      'X-Tassello-Acting-Role': role,
      ...(name !== undefined && { 'X-Tassello-Acting-Name': encodeURIComponent(name) }),
    });
    // An operator of the hub drives
    const driving = await hub.call('GET', '/api/drive', undefined, as('operator', 'bob', 'Bob Ross'));
    assert.equal(driving.status, 200);
    assert.deepEqual(driving.body, { username: 'bob@hub-ops', displayName: 'Bob Ross', role: 'operator', provider: 'hub' });
    // An administrator of the hub: an operator here, as the token
    assert.equal((await hub.call('GET', '/api/drive', undefined, as('admin', 'ada', 'José 李'))).body.role, 'operator');
    assert.equal((await hub.call('GET', '/api/drive', undefined, as('admin', 'ada', 'José 李'))).body.displayName, 'José 李');
    // A viewer of the hub only watches
    assert.equal((await hub.call('GET', '/api/drive', undefined, as('viewer'))).status, 403);
    assert.equal((await hub.call('GET', '/api/watch', undefined, as('viewer'))).status, 200);
    // Without acting headers: the hub itself, with the token's role
    const self = await hub.call('GET', '/api/drive', undefined, { Authorization: `Bearer ${made.token}` });
    assert.deepEqual([self.body.username, self.body.role], ['hub-ops', 'operator']);
    // Not anonymous
    assert.equal((await hub.call('GET', '/api/auth/session', undefined, as('viewer'))).body.anonymous, false);
    // A wrong token is refused
    assert.equal((await hub.call('GET', '/api/watch', undefined, { Authorization: 'Bearer tsl_wrong' })).status, 401);
    assert.equal((await hub.call('GET', '/api/watch', undefined, { Authorization: 'Basic abc' })).status, 401);
    assert.equal(auth.tokenRole(made.info.id), 'operator');
  });
});

test('a wrong token is refused even where anyone watches, and with sign-in off the hub says who', async () => {
  await withAuth(
    async ({ url }) => {
      const hub = new Browser(url);
      assert.equal((await hub.call('GET', '/api/watch')).status, 200);
      assert.equal((await hub.call('GET', '/api/watch', undefined, { Authorization: 'Bearer tsl_nope' })).status, 401);
    },
    { anonymousRole: 'viewer' },
  );
  await withAuth(
    async ({ auth, url }) => {
      const made = await auth.tokens.add('hub', 'admin');
      const hub = new Browser(url);
      const viewer = await hub.call('GET', '/api/drive', undefined, {
        Authorization: `Bearer ${made.token}`,
        'X-Tassello-Acting-User': 'vic',
        'X-Tassello-Acting-Role': 'viewer',
      });
      // Not everyone's admin: the hub's viewer
      assert.equal(viewer.status, 403);
    },
    { enabled: false },
  );
});

test('administrators signed in make and remove tokens; a token makes none, and removes itself', async () => {
  await withAuth(async ({ auth, url, users }) => {
    await users.add({ username: 'ada', role: 'admin', password: PASSWORD });
    await users.add({ username: 'otto', role: 'operator', password: PASSWORD });
    const admin = new Browser(url);
    await admin.login('ada');
    const made = await admin.call('POST', '/api/auth/tokens', { name: 'hub-lab', role: 'admin' });
    assert.equal(made.status, 201);
    assert.match(made.body.token, /^tsl_[A-Za-z0-9_-]{43}$/);
    assert.deepEqual((await admin.call('GET', '/api/auth/tokens')).body.map((t: { name: string }) => t.name), ['hub-lab']);
    assert.equal((await admin.call('POST', '/api/auth/tokens', { name: 'hub-lab', role: 'admin' })).status, 409);
    // Not an operator
    const operator = new Browser(url);
    await operator.login('otto');
    assert.equal((await operator.call('GET', '/api/auth/tokens')).status, 403);
    // Not with a token
    const bearer = { Authorization: `Bearer ${made.body.token}` };
    const hub = new Browser(url);
    assert.equal((await hub.call('POST', '/api/auth/tokens', { name: 'more', role: 'admin' }, bearer)).status, 403);
    // A hub forgetting the robot removes its own token
    const tokenEvents: string[] = [];
    auth.on('token', (id) => tokenEvents.push(id));
    assert.equal((await hub.call('DELETE', '/api/auth/tokens/self', undefined, bearer)).status, 204);
    assert.equal((await hub.call('GET', '/api/watch', undefined, bearer)).status, 401);
    assert.deepEqual(tokenEvents, [made.body.info.id]);
    assert.equal(auth.tokenRole(made.body.info.id), null);
    assert.equal((await admin.call('DELETE', '/api/auth/tokens/nope')).status, 404);
  });
});

// A phone: its requests with its key, no cookie
function phone(url: string, key: string) {
  const browser = new Browser(url);
  return (method: string, route: string, body?: unknown, headers: Record<string, string> = {}) =>
    browser.call(method, route, body, { Authorization: `Bearer ${key}`, ...headers });
}

const signInPhone = (url: string, username: string, name = 'Phone') =>
  new Browser(url).call('POST', '/api/auth/devices', { name, username, password: PASSWORD });

test('a phone signs in once, and acts as its user with a key of its own', async () => {
  await withAuth(async ({ auth, users, url, dir }) => {
    await users.add({ username: 'otto', role: 'operator', password: PASSWORD });
    const added = await signInPhone(url, 'Otto', "  Otto's\n phone ");
    assert.equal(added.status, 201);
    const { info, key, user, robot } = added.body as NewDevice;
    assert.deepEqual([info.name, info.username, user.role, robot.name], ["Otto's phone", 'otto', 'operator', 'Warehouse 1']);
    // No session besides: the key is all it has
    assert.equal(added.headers.get('set-cookie'), null);
    const file = path.join(dir, 'devices.json');
    assert.ok(!(await readFile(file, 'utf8')).includes(key));
    assert.equal((await stat(file)).mode & 0o777, 0o600);

    const call = phone(url, key);
    assert.equal((await call('GET', '/api/drive')).body.username, 'otto');
    const status = (await call('GET', '/api/auth/session')).body;
    assert.deepEqual([status.user.username, status.anonymous], ['otto', false]);
    // Whom it says it acts for is a hub's to say
    assert.equal((await call('GET', '/api/watch', undefined, { 'X-Tassello-Acting-User': 'ada' })).body.username, 'otto');
    // Its role is its user's now
    await users.update('otto', { role: 'viewer' });
    assert.equal((await call('GET', '/api/drive')).status, 403);
    assert.equal((await call('GET', '/api/watch')).status, 200);
    // Its WebSocket opens, from no page
    const upgrade = (origin?: string) =>
      auth.verifyUpgrade({ headers: { authorization: `Bearer ${key}`, host: 'robot', origin }, socket: {} } as never);
    assert.ok('user' in (await upgrade()));
    assert.equal(((await upgrade('https://evil.example')) as { status: number }).status, 403);
  });
});

test('a phone’s wrong password slows down as a sign-in’s, and a made password is chosen first', async () => {
  await withAuth(async ({ users, url }) => {
    await users.add({ username: 'bob', role: 'admin', password: PASSWORD });
    await users.add({ username: 'new', role: 'viewer', password: PASSWORD, mustChangePassword: true });
    const wrong = () => new Browser(url).call('POST', '/api/auth/devices', { name: 'x', username: 'bob', password: 'wrong' });
    for (let i = 0; i < 5; i++) {
      assert.equal((await wrong()).status, 401);
    }
    assert.equal((await wrong()).status, 429);
    assert.match((await signInPhone(url, 'new')).body.error, /Choose a new password first/);
    assert.equal((await new Browser(url).call('POST', '/api/auth/devices', { name: '', username: 'new', password: PASSWORD })).status, 403);
  });
});

test('a phone’s key ends with its user’s password, and with its user, for good', async () => {
  await withAuth(async ({ auth, users, url }) => {
    await users.add({ username: 'root', role: 'admin', password: PASSWORD });
    await users.add({ username: 'otto', role: 'operator', password: PASSWORD });
    const otto = new Browser(url);
    await otto.login('otto');
    const ended: string[] = [];
    auth.on('device', (id) => ended.push(id));

    const first = (await signInPhone(url, 'otto')).body as NewDevice;
    assert.equal((await auth.deviceUser(first.info.id))?.username, 'otto');
    await otto.call('POST', '/api/auth/password', { current: PASSWORD, password: `${PASSWORD} two` });
    assert.equal((await phone(url, first.key)('GET', '/api/watch')).status, 401);
    assert.equal(await auth.deviceUser(first.info.id), null);
    // The page it was changed on goes on
    assert.equal((await otto.call('GET', '/api/watch')).status, 200);

    const again = await new Browser(url).call('POST', '/api/auth/devices', { name: 'x', username: 'otto', password: `${PASSWORD} two` });
    const second = again.body as NewDevice;
    await users.update('otto', { disabled: true });
    await users.update('otto', { disabled: false });
    assert.equal((await phone(url, second.key)('GET', '/api/watch')).status, 401);
    // Told once the key is gone from the disk, a little after it is refused
    for (let i = 0; i < 200 && ended.length < 2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.deepEqual(ended.sort(), [first.info.id, second.info.id].sort());
  });
});

test('a phone manages no accounts, but removes itself', async () => {
  await withAuth(async ({ users, url }) => {
    await users.add({ username: 'root', role: 'admin', password: PASSWORD });
    const { key, info } = (await signInPhone(url, 'root')).body as NewDevice;
    const call = phone(url, key);
    for (const [method, route] of [
      ['GET', '/api/auth/users'],
      ['POST', '/api/auth/users'],
      ['GET', '/api/auth/tokens'],
      ['POST', '/api/auth/tokens'],
      ['GET', '/api/auth/devices'],
      ['DELETE', `/api/auth/devices/${info.id}`],
    ]) {
      assert.equal((await call(method, route, method === 'POST' ? {} : undefined)).status, 403, `${method} ${route}`);
    }
    assert.equal((await call('POST', '/api/auth/pairing', {})).status, 403);
    assert.equal((await call('POST', '/api/auth/password', { current: PASSWORD, password: 'another passphrase' })).status, 401);
    assert.equal((await call('DELETE', '/api/auth/devices/self')).status, 204);
    assert.equal((await call('GET', '/api/watch')).status, 401);
  });
});

test('users see and remove their own phones, administrators everyone’s', async () => {
  await withAuth(async ({ users, url }) => {
    await users.add({ username: 'root', role: 'admin', password: PASSWORD });
    await users.add({ username: 'otto', role: 'operator', password: PASSWORD });
    const ofRoot = (await signInPhone(url, 'root', 'R')).body as NewDevice;
    const ofOtto = (await signInPhone(url, 'otto', 'O')).body as NewDevice;
    const [root, otto] = [new Browser(url), new Browser(url)];
    await root.login('root');
    await otto.login('otto');
    const listed = (await otto.call('GET', '/api/auth/devices')).body as DeviceInfo[];
    assert.deepEqual(listed.map((device) => device.name), ['O']);
    // Nothing the server keeps for itself
    assert.deepEqual(Object.keys(listed[0]).sort(), ['created', 'id', 'lastUsed', 'name', 'username']);
    assert.equal(((await root.call('GET', '/api/auth/devices')).body as DeviceInfo[]).length, 2);
    assert.equal((await otto.call('DELETE', `/api/auth/devices/${ofRoot.info.id}`)).status, 404);
    assert.equal((await phone(url, ofRoot.key)('GET', '/api/watch')).status, 200);
    assert.equal((await root.call('DELETE', `/api/auth/devices/${ofOtto.info.id}`)).status, 204);
    assert.equal((await phone(url, ofOtto.key)('GET', '/api/watch')).status, 401);
    // Not signed in
    assert.equal((await new Browser(url).call('GET', '/api/auth/devices')).status, 401);
  });
});

test('a code shown on the page adds one phone of its user', async () => {
  await withAuth(async ({ users, url }) => {
    await users.add({ username: 'root', role: 'admin', password: PASSWORD });
    await users.add({ username: 'otto', role: 'operator', password: PASSWORD });
    const [root, otto] = [new Browser(url), new Browser(url)];
    await root.login('root');
    await otto.login('otto');
    const invite = async (browser: Browser, body = {}) => (await browser.call('POST', '/api/auth/pairing', body)).body as PairingInvite;
    const codeOf = (made: PairingInvite) => parseRobotLink(made.link)?.code ?? '';
    const redeem = (code: string) => new Browser(url).call('POST', '/api/auth/devices', { name: 'Scanned', code });

    const shown = await invite(otto);
    const link = parseRobotLink(shown.link);
    assert.equal(link?.id, PHONE_ROBOT.identity.id);
    assert.equal(link?.fingerprint, PHONE_ROBOT.fingerprint);
    assert.deepEqual(link?.addresses, ['https://192.168.1.40:8080']);
    const added = await redeem(codeOf(shown));
    assert.equal((added.body as NewDevice).user.username, 'otto');
    // Once
    assert.equal((await redeem(codeOf(shown))).status, 401);
    // The next one shown replaces the one before
    const before = await invite(otto);
    const after = await invite(otto);
    assert.equal((await redeem(codeOf(before))).status, 401);
    assert.equal((await redeem(codeOf(after))).status, 201);
    // Another's, for administrators only
    assert.equal((await otto.call('POST', '/api/auth/pairing', { username: 'root' })).status, 403);
    const forOtto = await invite(root, { username: 'Otto' });
    assert.equal(forOtto.username, 'otto');
    // Not once the password it was shown under changed
    await users.update('otto', { password: `${PASSWORD} two` });
    assert.equal((await redeem(codeOf(forOtto))).status, 401);
    assert.equal((await root.call('POST', '/api/auth/pairing', { username: 'nobody' })).status, 404);
    // From a page signed in only
    assert.equal((await new Browser(url).call('POST', '/api/auth/pairing', {})).status, 401);
  });
});

test('the robot proves it is the one that gave the key, without the key', async () => {
  await withAuth(async ({ users, url }) => {
    await users.add({ username: 'root', role: 'admin', password: PASSWORD });
    const { key, info } = (await signInPhone(url, 'root')).body as NewDevice;
    const nonce = 'n'.repeat(22);
    const answer = await new Browser(url).call('POST', `/api/auth/devices/${info.id}/proof`, { nonce });
    // As the phone derives it from its key
    const expected = createHmac('sha256', createHash('sha256').update(key).digest())
      .update(proofText(PHONE_ROBOT.identity.id, nonce, PHONE_ROBOT.fingerprint))
      .digest('base64url');
    assert.equal(answer.body.proof, expected);
    assert.equal((await new Browser(url).call('POST', `/api/auth/devices/${info.id}/proof`, { nonce: 'short' })).status, 400);
    assert.equal((await new Browser(url).call('POST', '/api/auth/devices/unknown/proof', { nonce })).status, 404);
  });
});

test('with sign-in off, a phone needs no key, and the code only says where the robot is', async () => {
  await withAuth(
    async ({ url }) => {
      const invite = (await new Browser(url).call('POST', '/api/auth/pairing', {})).body as PairingInvite;
      assert.deepEqual([invite.username, invite.seconds, parseRobotLink(invite.link)?.code], [null, 0, null]);
      assert.equal((await new Browser(url).call('POST', '/api/auth/devices', { name: 'x', code: 'y' })).status, 404);
      // A key of before sign-in was turned off
      assert.equal((await phone(url, `tsd_${'k'.repeat(43)}`)('GET', '/api/drive')).status, 200);
    },
    { enabled: false },
  );
});

test('a wrong phone’s key is refused even where anyone watches', async () => {
  await withAuth(
    async ({ url }) => {
      assert.equal((await new Browser(url).call('GET', '/api/watch')).status, 200);
      assert.equal((await phone(url, `tsd_${'k'.repeat(43)}`)('GET', '/api/watch')).status, 401);
      assert.equal((await new Browser(url).call('POST', '/api/auth/pairing', {})).status, 401);
    },
    { anonymousRole: 'viewer' },
  );
});
