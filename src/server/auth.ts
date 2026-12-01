// Signing in: who the requests and the WebSockets come from, and the REST API
// of the sign-in and of the users (see src/shared/auth.ts).
//
// A sign-in opens a session: 32 random bytes in an HttpOnly, SameSite=Strict
// cookie (Secure over HTTPS), named after the port, as robots on one host
// share cookies. The server keeps the SHA-256 of each, never the token
// itself, in sessions.json next to the users (0600), so that a restart signs
// no one out. A session ends when signed out, after IDLE_MS without a request
// or a message from its pages, SESSION_MS after the sign-in, or when its
// user's password changes, or the user is disabled or removed.
//
// Failed sign-ins slow down, by username and by address: after a few, each
// waits twice as long as the one before, up to 15 minutes. Unknown usernames
// take as long as known ones, and get the same answer.
//
// A robot without users gets one, admin, an administrator whose password is
// made at random and written in initial-admin-password (0600) next to the
// users; the log says where, never what. Signed in with it, they choose their
// own before anything else, as anyone whose password an administrator made:
// until then, their session can only change it. TASSELLO_ADMIN_PASSWORD gives
// that first password instead (a fleet's provisioning), not to be changed.
//
// A hub (tassello --hub) reaches this server with an access token this server
// gave it (tokens.ts), in an Authorization: Bearer header, on behalf of one of
// its users, whom it names in the X-Tassello-Acting-* headers: that user
// (<user>@<token name>) has their own role, but never above the token's.
//
// Directories (LDAP, Active Directory) and identity providers (OIDC) in
// providers.json sign users in too (providers.ts): a directory's users with
// the same form, choosing it; an identity provider's on its own page, back at
// /api/auth/oidc/<id>/callback. Their sessions end sessionHours after the
// sign-in, their role set by their groups at each.

import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import {
  isRole,
  LOCAL_PROVIDER,
  minRole,
  MIN_PASSWORD_LENGTH,
  normalizeUsername,
  passwordProblem,
  roleAtLeast,
  USERNAME_PATTERN,
  type AuthStatus,
  type AuthUser,
  type NewToken,
  type ProviderInfo,
  type Role,
} from '../shared/auth.ts';
import { DASHBOARD_CLIENT_HEADER } from '../shared/protocol.ts';
import { readJsonObject, sendJson } from './http_json.ts';
import { LdapProvider, LdapRefused, type LdapConnect } from './ldap.ts';
import { OidcError, OidcProvider, type PendingSignIn } from './oidc.ts';
import { HttpError } from './panels.ts';
import { hashPassword, needsRehash, verifyNothing, verifyPassword } from './passwords.ts';
import { providerInfo, resolveRole, type ExternalProfile, type ProviderConfig } from './providers.ts';
import type { TokenStore } from './tokens.ts';
import { checkUsername, publicUser, type StoredUser, type UserStore } from './users.ts';
import { errorMessage, ownPage, writePrivateFile, type Logger } from './util.ts';

export const DEFAULT_IDLE_HOURS = 12;
const SESSION_MS = 7 * 24 * 3600_000;
// lastSeen is saved at most this often
const TOUCH_MS = 60_000;
const SAVE_MS = 60_000;
const MAX_BODY_BYTES = 64 * 1024;
// An identity provider's sign-in, from leaving to coming back
const PENDING_MS = 10 * 60_000;
const MAX_PENDING = 1000;
// Identity provider sign-ins started from one address in a minute
const MAX_STARTS_PER_MINUTE = 120;
const MAX_ENTRIES_STARTS = 10_000;
// Directory sign-ins at once, by directory: more wait for a free one
const MAX_DIRECTORY_LOGINS = 8;
// A state is 32 random bytes, base64url
const STATE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const LOCAL_INFO: ProviderInfo = { id: LOCAL_PROVIDER, kind: 'password', label: 'Local account' };

export const DEFAULT_ADMIN = 'admin';
export const INITIAL_PASSWORD_FILE = 'initial-admin-password';
// The default administrator's first password, if given
const ADMIN_PASSWORD_VARIABLE = 'TASSELLO_ADMIN_PASSWORD';

// Who anyone is without sign-in (--no-auth)
const ANONYMOUS: AuthUser = { username: 'anonymous', displayName: 'Anyone', role: 'admin', provider: 'none' };
// Who has not signed in, with --anonymous-role viewer
const GUEST: AuthUser = { username: 'guest', displayName: 'Guest', role: 'viewer', provider: 'none' };

interface StoredSession {
  username: string;
  // ms since the epoch
  created: number;
  lastSeen: number;
  // The user's passwordChanged when signed in: a later password ends it
  passwordChanged: string;
  address: string;
  agent: string;
  // A provider's: ends then (ms since the epoch), whatever the idle time
  expires?: number;
  // An identity provider's: its ID token, to sign out there too
  idToken?: string;
}

// Who a request comes from, and their session (null without sign-in)
export interface Identity {
  user: AuthUser;
  session: string | null;
  // The id of the access token a hub came with, null if none
  token: string | null;
  // Their password was made for them: they can only change it
  mustChangePassword: boolean;
}

// What a hub says of the user it acts for (hub.ts sends them): their
// username, their name (percent-encoded: headers are Latin-1) and role
export const ACTING_USER_HEADER = 'x-tassello-acting-user';
export const ACTING_NAME_HEADER = 'x-tassello-acting-name';
export const ACTING_ROLE_HEADER = 'x-tassello-acting-role';

// The token of an Authorization: Bearer header; undefined without one
export function bearerToken(header: string | undefined): string | undefined {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
  return header === undefined ? undefined : (match?.[1] ?? '');
}

export interface AuthOptions {
  // false: no sign-in, everyone an administrator
  enabled: boolean;
  users: UserStore;
  // sessions.json's and initial-admin-password's folder
  dir: string;
  port: number;
  // Served over HTTPS: the cookie is Secure
  tls: boolean;
  idleHours: number;
  hostname: string;
  logger: Logger;
  // Who has not signed in: a viewer (kiosk screens), or nobody (null)
  anonymousRole?: 'viewer' | null;
  // The access tokens given hubs
  tokens: TokenStore;
  // This server is a hub (tassello --hub): told the pages
  hub?: boolean;
  // providers.json's
  providers?: ProviderConfig[];
  // The tests' directory and identity provider
  ldapConnect?: LdapConnect;
  fetch?: typeof fetch;
}

// ── Failed attempts ──

const FREE_FAILURES = { user: 5, address: 20 };
const FIRST_WAIT_MS = 1000;
const MAX_WAIT_MS = 15 * 60_000;
// Failures forgotten after this long without another
const FORGET_MS = 24 * 3600_000;
const MAX_ENTRIES = 10_000;

export class Throttle {
  private readonly entries = new Map<string, { failures: number; last: number }>();
  private readonly free: number;

  constructor(free: number) {
    this.free = free;
  }

  // How long until the next attempt (0: now)
  waitMs(key: string, now = Date.now()): number {
    const entry = this.entries.get(key);
    if (!entry || entry.failures < this.free) {
      return 0;
    }
    const wait = Math.min(MAX_WAIT_MS, FIRST_WAIT_MS * 2 ** (entry.failures - this.free));
    return Math.max(0, entry.last + wait - now);
  }

  fail(key: string, now = Date.now()): void {
    const entry = this.entries.get(key);
    const failures = entry && now - entry.last < FORGET_MS ? entry.failures + 1 : 1;
    this.entries.delete(key);
    this.entries.set(key, { failures, last: now });
    // The oldest go first
    for (const old of this.entries.keys()) {
      if (this.entries.size <= MAX_ENTRIES) {
        break;
      }
      this.entries.delete(old);
    }
  }

  succeed(key: string): void {
    this.entries.delete(key);
  }
}

// ── Cookies ──

export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) {
      const name = part.slice(0, at).trim();
      if (!cookies.has(name)) {
        cookies.set(name, part.slice(at + 1).trim());
      }
    }
  }
  return cookies;
}

function tokenKey(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// 16 characters of 64 (which divides 256: each as likely), 96 bits
export function randomPassword(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
  return [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join('');
}

function authUser(user: StoredUser): AuthUser {
  return { username: user.username, displayName: user.displayName, role: user.role, provider: user.provider };
}

function clientAddress(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

// Emits 'changed' (username) when what a user may do changed, or their
// sessions ended: their pages connect again, as who they are now; 'token' (id)
// when an access token changed or was removed: its hubs' connections too
export class Auth extends EventEmitter<{ changed: [username: string]; token: [id: string] }> {
  readonly enabled: boolean;
  private readonly options: AuthOptions;
  private readonly users: UserStore;
  readonly tokens: TokenStore;
  private readonly cookieName: string;
  private readonly sessionsFile: string;
  private readonly idleMs: number;
  private sessions = new Map<string, StoredSession>();
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private readonly byUser = new Throttle(FREE_FAILURES.user);
  private readonly byAddress = new Throttle(FREE_FAILURES.address);
  private readonly configs = new Map<string, ProviderConfig>();
  private readonly ldap = new Map<string, LdapProvider>();
  private readonly oidc = new Map<string, OidcProvider>();
  // By state
  private readonly pending = new Map<string, PendingSignIn>();
  // Sign-ins started, by address, this minute
  private readonly starts = new Map<string, { count: number; since: number }>();
  // Directory sign-ins in progress, by directory
  private readonly directoryLogins = new Map<string, number>();
  private readonly pendingCookie: string;

  constructor(options: AuthOptions) {
    super();
    this.options = options;
    this.enabled = options.enabled;
    this.users = options.users;
    this.tokens = options.tokens;
    this.tokens.on('changed', (id) => this.emit('token', id));
    this.cookieName = `tassello_session_${options.port}`;
    this.pendingCookie = `tassello_oidc_${options.port}`;
    for (const config of options.providers ?? []) {
      this.configs.set(config.id, config);
      if (config.type === 'ldap') {
        const provider = new LdapProvider(config, options.ldapConnect);
        this.ldap.set(config.id, provider);
        if (provider.plaintext && options.enabled) {
          options.logger.warn(`${config.id}: ${config.url} without startTls: the directory's passwords cross the network readable`);
        }
      } else {
        this.oidc.set(config.id, new OidcProvider(config, options.fetch));
      }
    }
    this.sessionsFile = path.join(options.dir, 'sessions.json');
    this.idleMs = options.idleHours * 3600_000;
    this.users.on('changed', (username) => this.emit('changed', username));
  }

  async init(): Promise<void> {
    // With sign-in off too: a hub's users then have the role it says
    await this.tokens.load();
    if (!this.enabled) {
      return;
    }
    await this.users.load();
    try {
      const data = JSON.parse(await fs.readFile(this.sessionsFile, 'utf8')) as Record<string, StoredSession>;
      const now = Date.now();
      this.sessions = new Map(Object.entries(data).filter(([, session]) => this.alive(session, now)));
    } catch {
      this.sessions = new Map();
    }
    this.saveTimer = setInterval(() => void this.save(), SAVE_MS);
    this.saveTimer.unref();
    await this.createDefaultAdmin();
  }

  // Without users: admin, with a password made at random (written where only
  // the server's user reads it) or given by TASSELLO_ADMIN_PASSWORD
  private async createDefaultAdmin(): Promise<void> {
    if (!this.users.isEmpty()) {
      return;
    }
    const { logger } = this.options;
    const given = process.env[ADMIN_PASSWORD_VARIABLE];
    if (given !== undefined) {
      const problem = passwordProblem(given, DEFAULT_ADMIN);
      if (problem) {
        throw new Error(`${ADMIN_PASSWORD_VARIABLE}: ${problem}`);
      }
    }
    const password = given ?? randomPassword();
    const file = path.join(this.options.dir, INITIAL_PASSWORD_FILE);
    try {
      await this.users.add({
        username: DEFAULT_ADMIN,
        displayName: 'Administrator',
        role: 'admin',
        password,
        mustChangePassword: given === undefined,
      });
    } catch (e) {
      // Another server of the same users made one meanwhile
      if (e instanceof HttpError && e.status === 409) {
        return;
      }
      throw e;
    }
    if (given !== undefined) {
      logger.info(`Created the user ${DEFAULT_ADMIN}, an administrator, with the password of ${ADMIN_PASSWORD_VARIABLE}`);
      return;
    }
    await fs.writeFile(file, `${password}\n`, { mode: 0o600 });
    await fs.chmod(file, 0o600);
    logger.warn(
      `No users yet: created the user ${DEFAULT_ADMIN}, an administrator. Its password is in ${file} ` +
        `(cat it as the server's user); signed in, it is changed at once.`,
    );
  }

  async stop(): Promise<void> {
    if (this.saveTimer) {
      clearInterval(this.saveTimer);
    }
    await Promise.all([this.save(), this.tokens.flush()]);
  }

  // ── Who it is ──

  // Who the request comes from; null if not signed in
  async identify(req: IncomingMessage): Promise<Identity | null> {
    // First: a wrong token is refused, never taken for who has not signed in
    const bearer = bearerToken(req.headers.authorization);
    if (bearer !== undefined) {
      return this.hubIdentity(req, bearer);
    }
    if (!this.enabled) {
      return { user: ANONYMOUS, session: null, token: null, mustChangePassword: false };
    }
    const token = parseCookies(req.headers.cookie).get(this.cookieName);
    const key = token && token.length <= 128 ? tokenKey(token) : null;
    const user = key && (await this.sessionUser(key));
    if (!key || !user) {
      return this.options.anonymousRole === 'viewer'
        ? { user: GUEST, session: null, token: null, mustChangePassword: false }
        : null;
    }
    this.touch(key);
    return { user: authUser(user), session: key, token: null, mustChangePassword: user.mustChangePassword };
  }

  // A hub, with a token of this server's, acting for one of its users (or
  // for itself, without the acting headers: its link, hub_link.ts)
  private async hubIdentity(req: IncomingMessage, bearer: string): Promise<Identity | null> {
    const token = bearer ? await this.tokens.verify(bearer).catch(() => null) : null;
    if (!token) {
      this.options.logger.warn(`Access token refused, from ${clientAddress(req)}`);
      return null;
    }
    const header = (name: string) => {
      const value = req.headers[name];
      return typeof value === 'string' ? value : undefined;
    };
    const acting = header(ACTING_USER_HEADER)?.toLowerCase();
    const actingRole = header(ACTING_ROLE_HEADER);
    let name = acting ?? token.name;
    try {
      name = decodeURIComponent(header(ACTING_NAME_HEADER) ?? '').trim().slice(0, 100) || name;
    } catch {
      // Not percent-encoded: the username then
    }
    const user: AuthUser = {
      username: acting && USERNAME_PATTERN.test(acting) ? `${acting}@${token.name}` : token.name,
      displayName: name,
      role: isRole(actingRole) ? minRole(actingRole, token.role) : token.role,
      provider: 'hub',
    };
    return { user, session: null, token: token.id, mustChangePassword: false };
  }

  // The role a hub's token gives now, at most; null if it was removed
  tokenRole(id: string): Role | null {
    return this.tokens.get(id)?.role ?? null;
  }

  // The user of a session, if it is still one; ends it otherwise
  async lookup(key: string): Promise<AuthUser | null> {
    if (!this.enabled) {
      return ANONYMOUS;
    }
    const user = await this.sessionUser(key);
    return user && authUser(user);
  }

  private async sessionUser(key: string): Promise<StoredUser | null> {
    const session = this.sessions.get(key);
    if (!session) {
      return null;
    }
    await this.users.reload().catch((e: unknown) => this.options.logger.error(`Users: ${errorMessage(e)}`));
    const user = this.users.get(session.username);
    if (
      !user ||
      user.disabled ||
      user.passwordChanged !== session.passwordChanged ||
      // A provider no longer configured
      (user.provider !== LOCAL_PROVIDER && !this.configs.has(user.provider)) ||
      !this.alive(session)
    ) {
      this.end(key);
      return null;
    }
    return user;
  }

  // Its pages are in use: the session is not idle
  touch(key: string): void {
    const session = this.sessions.get(key);
    const now = Date.now();
    if (session && now - session.lastSeen > TOUCH_MS) {
      session.lastSeen = now;
      this.dirty = true;
    }
  }

  // Whether a page's WebSocket may open: from the dashboard's own pages (a
  // browser lets another site's open WebSockets anywhere), for a signed-in
  // user. Else the HTTP status it is refused with.
  async verifyUpgrade(req: IncomingMessage): Promise<Identity | { status: number; reason: string }> {
    if (!ownPage(req.headers)) {
      this.options.logger.warn(
        `WebSocket refused: from another site's page (${JSON.stringify(req.headers.origin)}), at ${clientAddress(req)}`,
      );
      return { status: 403, reason: 'Only from the dashboard’s pages' };
    }
    const identity = await this.identify(req);
    if (identity?.mustChangePassword) {
      return { status: 403, reason: 'Choose a new password first' };
    }
    return identity ?? { status: 401, reason: 'Sign in first' };
  }

  // Throws unless the request comes from a user of at least that role
  async require(req: IncomingMessage, role: Role): Promise<Identity> {
    const identity = await this.identify(req);
    if (!identity) {
      throw new HttpError(401, 'Sign in first');
    }
    if (identity.mustChangePassword) {
      throw new HttpError(403, 'Choose a new password first');
    }
    if (!roleAtLeast(identity.user.role, role)) {
      throw new HttpError(403, `Only for ${role === 'admin' ? 'administrators' : `${role}s and above`}`);
    }
    return identity;
  }

  // ── The REST API: /api/auth/<route> ──

  async handle(req: IncomingMessage, res: ServerResponse, route: string[]): Promise<void> {
    const method = req.method ?? 'GET';
    const [resource, name, ...rest] = route;
    if (method !== 'GET' && typeof req.headers[DASHBOARD_CLIENT_HEADER.toLowerCase()] !== 'string') {
      // Another site's page cannot send the header: no sign-in through it
      throw new HttpError(403, 'Only from the dashboard’s pages');
    }
    if (resource === 'session' && name === undefined && method === 'GET') {
      return sendJson(res, 200, await this.status(req));
    }
    if (resource === 'tokens' && rest.length === 0) {
      return this.manageTokens(req, res, method, name);
    }
    if (!this.enabled) {
      throw new HttpError(404, 'Sign-in is turned off (--no-auth)');
    }
    if (resource === 'login' && name === undefined && method === 'POST') {
      return this.login(req, res);
    }
    if (resource === 'logout' && name === undefined && method === 'POST') {
      return this.logout(req, res);
    }
    if (resource === 'password' && name === undefined && method === 'POST') {
      return this.changeOwnPassword(req, res);
    }
    if (resource === 'oidc' && name !== undefined && rest.length === 1 && method === 'GET') {
      if (rest[0] === 'start') {
        return this.startOidc(req, res, name);
      }
      if (rest[0] === 'callback') {
        return this.finishOidc(req, res, name);
      }
    }
    if (resource === 'users' && rest.length === 0) {
      const { user } = await this.require(req, 'admin');
      return this.manageUsers(req, res, method, name, user);
    }
    throw new HttpError(404, `No API at ${req.url}`);
  }

  private async status(req: IncomingMessage): Promise<AuthStatus> {
    const identity = await this.identify(req);
    return {
      enabled: this.enabled,
      user: identity?.user ?? null,
      anonymous: this.enabled && identity !== null && identity.session === null && identity.token === null,
      mustChangePassword: identity?.mustChangePassword ?? false,
      hostname: this.options.hostname,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      hub: this.options.hub ?? false,
      providers: this.providerList(),
    };
  }

  private providerList(): ProviderInfo[] {
    return this.enabled ? [LOCAL_INFO, ...[...this.configs.values()].map(providerInfo)] : [];
  }

  // The access tokens: made, listed and removed by the administrators signed
  // in here (never with a token: a token makes no other), or with sign-in off
  // (anyone does anything then); a hub removes its own (self) when it forgets
  // the robot
  private async manageTokens(req: IncomingMessage, res: ServerResponse, method: string, id: string | undefined): Promise<void> {
    const { logger } = this.options;
    const identity = await this.identify(req);
    if (id === 'self' && method === 'DELETE') {
      if (!identity?.token) {
        throw new HttpError(401, 'Only with an access token');
      }
      const info = this.tokens.get(identity.token);
      await this.tokens.remove(identity.token);
      logger.info(`Access token removed by its hub: ${info?.name ?? identity.token}`);
      res.writeHead(204).end();
      return;
    }
    if (!identity) {
      throw new HttpError(401, 'Sign in first');
    }
    if (identity.token) {
      throw new HttpError(403, 'An access token cannot manage the access tokens: sign in');
    }
    if (identity.mustChangePassword) {
      throw new HttpError(403, 'Choose a new password first: sign in on this robot’s own page');
    }
    if (identity.user.role !== 'admin') {
      throw new HttpError(403, 'Only for administrators');
    }
    await this.tokens.reload();
    if (id === undefined && method === 'GET') {
      return sendJson(res, 200, this.tokens.list());
    }
    if (id === undefined && method === 'POST') {
      const body = await readJsonObject(req, MAX_BODY_BYTES);
      const made: NewToken = await this.tokens.add(body.name, body.role);
      logger.info(`Access token made by ${identity.user.username}: ${made.info.name} (${made.info.role})`);
      return sendJson(res, 201, made);
    }
    if (id !== undefined && method === 'DELETE') {
      const info = this.tokens.find(id);
      if (!(await this.tokens.remove(id))) {
        throw new HttpError(404, `No token ${id}`);
      }
      logger.info(`Access token removed by ${identity.user.username}: ${info?.name ?? id}`);
      res.writeHead(204).end();
      return;
    }
    throw new HttpError(405, `${method} not allowed on ${req.url}`);
  }

  private async login(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const body = await readJsonObject(req, MAX_BODY_BYTES);
    const password = typeof body.password === 'string' ? body.password : '';
    let username: string;
    try {
      username = checkUsername(body.username);
    } catch {
      username = '';
    }
    const address = clientAddress(req);
    const providerId = typeof body.provider === 'string' && body.provider ? body.provider : LOCAL_PROVIDER;
    if (providerId !== LOCAL_PROVIDER) {
      // As typed: a directory's usernames are its own (DOMAIN\ada, o'brien),
      // escaped where they go
      const typed = typeof body.username === 'string' ? body.username.trim().slice(0, 256) : '';
      return this.loginToDirectory(req, res, providerId, typed, password, address);
    }
    this.checkThrottle(username, address);

    await this.users.reload();
    const found = username ? this.users.get(username) : undefined;
    // A directory's user signs in with it, not here
    const user = found?.provider === LOCAL_PROVIDER ? found : undefined;
    const valid = user ? await verifyPassword(password, user.password) : await verifyNothing(password);
    if (!user || !valid || user.disabled) {
      if (username) {
        this.byUser.fail(username);
      }
      this.byAddress.fail(address);
      this.options.logger.warn(
        `Sign-in refused: ${JSON.stringify(username || String(body.username).slice(0, 64))} from ${address}${user?.disabled && valid ? ' (disabled)' : ''}`,
      );
      // The same answer whatever was wrong
      throw new HttpError(401, 'Wrong username or password');
    }
    this.byUser.succeed(username);
    this.byAddress.succeed(address);
    await this.users.recordLogin(user.username, needsRehash(user.password) ? await hashPassword(password) : null);
    this.options.logger.info(`Signed in: ${user.username} (${user.role}) from ${address}`);
    this.startSession(req, res, this.users.get(user.username) ?? user);
    sendJson(res, 200, this.statusFor(this.users.get(user.username) ?? user));
  }

  // LDAP, Active Directory
  private async loginToDirectory(
    req: IncomingMessage,
    res: ServerResponse,
    providerId: string,
    username: string,
    password: string,
    address: string,
  ): Promise<void> {
    const directory = this.ldap.get(providerId);
    if (!directory) {
      throw new HttpError(400, `No directory "${providerId.slice(0, 32)}" to sign in with`);
    }
    // '': no username to slow down, only the address
    const key = username ? `${providerId}:${username.toLowerCase()}` : '';
    this.checkThrottle(key, address);
    const busy = this.directoryLogins.get(providerId) ?? 0;
    if (busy >= MAX_DIRECTORY_LOGINS) {
      throw new HttpError(503, `${directory.config.label} is busy: try again in a moment`, { 'Retry-After': '2' });
    }
    this.directoryLogins.set(providerId, busy + 1);
    let profile: ExternalProfile;
    try {
      // Each LDAP operation has its timeout; the sign-in, a few of them
      profile = await withDeadline(directory.authenticate(username, password), directory.config.timeoutMs * 3);
    } catch (e) {
      if (e instanceof LdapRefused) {
        if (key) {
          this.byUser.fail(key);
        }
        this.byAddress.fail(address);
        this.options.logger.warn(`Sign-in refused by ${providerId}: ${JSON.stringify(username)} from ${address} (${e.message})`);
        throw new HttpError(401, 'Wrong username or password');
      }
      this.options.logger.error(`${providerId}: ${directory.config.url}: ${errorMessage(e)}`);
      throw new HttpError(503, `${directory.config.label} cannot be reached: try again, or sign in with a local account`);
    } finally {
      const left = (this.directoryLogins.get(providerId) ?? 1) - 1;
      if (left > 0) {
        this.directoryLogins.set(providerId, left);
      } else {
        this.directoryLogins.delete(providerId);
      }
    }
    this.byUser.succeed(key);
    this.byAddress.succeed(address);
    const user = await this.signInExternal(req, res, directory.config, profile, address);
    sendJson(res, 200, this.statusFor(user));
  }

  // OIDC: to the identity provider's sign-in page, the state kept here and
  // in a cookie of this browser (Lax: sent back with the provider's redirect)
  private async startOidc(req: IncomingMessage, res: ServerResponse, providerId: string): Promise<void> {
    const provider = this.oidc.get(providerId);
    if (!provider) {
      return redirectHome(res, `No identity provider "${providerId.slice(0, 32)}"`);
    }
    // Started at another address than the provider comes back to
    // (127.0.0.1, the robot's name): the cookies of one are not the other's,
    // so the sign-in starts again there. Once: a proxy that does not forward
    // the host it was reached at would send it back here forever.
    const callback = new URL(provider.config.redirectUri);
    const reached = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '').split(',')[0].trim();
    const moved = new URL(req.url ?? '/', 'http://robot').searchParams.has('moved');
    if (reached && reached.toLowerCase() !== callback.host.toLowerCase() && !moved) {
      const start = new URL(callback.pathname.replace(/callback$/, 'start'), callback);
      start.searchParams.set('moved', '1');
      res.writeHead(302, { Location: start.toString(), 'Cache-Control': 'no-store' }).end();
      return;
    }
    const now = Date.now();
    const address = clientAddress(req);
    const started = this.starts.get(address);
    const count = started && now - started.since < 60_000 ? started.count + 1 : 1;
    this.starts.set(address, { count, since: count === 1 ? now : started!.since });
    if (this.starts.size > MAX_ENTRIES_STARTS) {
      for (const [key, value] of this.starts) {
        if (now - value.since >= 60_000) {
          this.starts.delete(key);
        }
      }
    }
    if (count > MAX_STARTS_PER_MINUTE) {
      this.options.logger.warn(`Sign-ins with ${providerId} refused from ${address}: too many started`);
      return redirectHome(res, 'Too many sign-ins started: try again in a minute');
    }
    for (const [state, pending] of this.pending) {
      if (now - pending.created > PENDING_MS) {
        this.pending.delete(state);
      }
    }
    // Full: the sign-ins under way are kept, new ones wait
    if (this.pending.size >= MAX_PENDING) {
      this.options.logger.warn(`Sign-in with ${providerId} refused from ${address}: ${MAX_PENDING} under way`);
      return redirectHome(res, 'Too many sign-ins under way: try again in a few minutes');
    }
    let start: Awaited<ReturnType<OidcProvider['start']>>;
    try {
      start = await provider.start();
    } catch (e) {
      this.options.logger.error(`${providerId}: ${errorMessage(e)}`);
      return redirectHome(res, `${provider.config.label} cannot be reached: try again, or sign in with a local account`);
    }
    this.pending.set(start.pending.state, start.pending);
    res.setHeader('Set-Cookie', this.stateCookie(req, start.pending.state, start.pending.state, PENDING_MS / 1000));
    res.writeHead(302, { Location: start.url, 'Cache-Control': 'no-store' }).end();
  }

  // Back from the identity provider: signed in, to the dashboard; or to the
  // sign-in, saying why not
  private async finishOidc(req: IncomingMessage, res: ServerResponse, providerId: string): Promise<void> {
    const query = new URL(req.url ?? '/', 'http://robot').searchParams;
    const given = query.get('state') ?? '';
    const state = STATE_PATTERN.test(given) ? given : '';
    const pending = state ? this.pending.get(state) : undefined;
    this.pending.delete(state);
    if (state) {
      res.setHeader('Set-Cookie', this.stateCookie(req, state, '', 0));
    }
    const provider = this.oidc.get(providerId);
    const address = clientAddress(req);
    if (
      !provider ||
      !state ||
      !pending ||
      pending.provider !== providerId ||
      Date.now() - pending.created > PENDING_MS ||
      // Started in this browser: not someone else's sign-in slipped in
      parseCookies(req.headers.cookie).get(this.stateCookieName(state)) !== state
    ) {
      this.options.logger.warn(`Sign-in with ${providerId.slice(0, 32)} refused from ${address}: unknown or expired state`);
      return redirectHome(res, 'This sign-in expired or was started elsewhere: try again');
    }
    try {
      const profile = await provider.finish(query, pending);
      await this.signInExternal(req, res, provider.config, profile, address);
    } catch (e) {
      this.options.logger.warn(`Sign-in with ${providerId} refused from ${address}: ${errorMessage(e)}`);
      // The session cookie, if any, is not sent: only the state's
      res.setHeader('Set-Cookie', this.stateCookie(req, state, '', 0));
      // Ours and the provider's refusals are said; the rest (a network
      // error, a bug) only logged
      const said = e instanceof HttpError || e instanceof OidcError;
      return redirectHome(res, said ? e.message : `${provider.config.label} cannot be reached: try again, or sign in with a local account`);
    }
    res.writeHead(302, { Location: '/', 'Cache-Control': 'no-store' }).end();
  }

  // A provider's user: their role from their groups, kept with the users,
  // and a session
  private async signInExternal(
    req: IncomingMessage,
    res: ServerResponse,
    config: ProviderConfig,
    profile: ExternalProfile,
    address: string,
  ): Promise<StoredUser> {
    const username = normalizeUsername(profile.username);
    if (!USERNAME_PATTERN.test(username)) {
      this.options.logger.warn(
        `Sign-in refused: ${config.id} gave the username ${JSON.stringify(profile.username.slice(0, 100))}, not one of letters, digits and . _ @ - (its ${config.type === 'ldap' ? 'usernameAttribute' : 'usernameClaim'})`,
      );
      throw new HttpError(403, `Your username at ${config.label} cannot be used on this robot: an administrator can change which one is used`);
    }
    const role = resolveRole(config, profile.groups);
    if (!role) {
      this.options.logger.warn(
        `Sign-in refused by the roles of ${config.id}: ${JSON.stringify(username)} from ${address}, in ${profile.groups.length} groups, none of them listed`,
      );
      throw new HttpError(403, `${username} is in no group allowed on this robot`);
    }
    const user = await this.users.signInExternal({
      username,
      displayName: profile.displayName,
      role,
      provider: config.id,
      subject: profile.subject,
    });
    this.options.logger.info(`Signed in: ${user.username} (${user.role}) with ${config.id}, from ${address}`);
    this.startSession(req, res, user, Date.now() + config.sessionHours * 3600_000, profile.idToken);
    return user;
  }

  // One per sign-in under way, so that two tabs do not undo each other's
  private stateCookieName(state: string): string {
    return `${this.pendingCookie}_${state.slice(0, 16)}`;
  }

  private stateCookie(req: IncomingMessage, state: string, value: string, maxAge: number): string {
    const secure = this.options.tls || req.headers['x-forwarded-proto'] === 'https';
    return `${this.stateCookieName(state)}=${value}; Path=/api/auth/oidc; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  // username '': only the address is slowed down
  private checkThrottle(username: string, address: string): void {
    const wait = Math.max(username ? this.byUser.waitMs(username) : 0, this.byAddress.waitMs(address));
    if (wait > 0) {
      const seconds = Math.ceil(wait / 1000);
      throw new HttpError(429, `Too many failed attempts: try again in ${seconds} s`, { 'Retry-After': String(seconds) });
    }
  }

  private async logout(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const identity = await this.identify(req);
    let redirect: string | null = null;
    if (identity?.session) {
      const session = this.sessions.get(identity.session);
      // Signed in at an identity provider: signed out there too, else its
      // session signs them in again at once
      redirect = (await this.oidc.get(identity.user.provider)?.logoutUrl(session?.idToken)) ?? null;
      this.end(identity.session);
      this.options.logger.info(`Signed out: ${identity.user.username}${redirect ? ` (and at ${identity.user.provider})` : ''}`);
      this.emit('changed', identity.user.username);
    }
    res.setHeader('Set-Cookie', this.cookie(req, '', 0));
    if (redirect) {
      sendJson(res, 200, { redirect });
    } else {
      res.writeHead(204).end();
    }
  }

  private async changeOwnPassword(req: IncomingMessage, res: ServerResponse): Promise<void> {
    // Not require(): those who must change it may
    const identity = await this.identify(req);
    if (!identity?.session) {
      throw new HttpError(401, 'Sign in first');
    }
    const body = await readJsonObject(req, MAX_BODY_BYTES);
    const address = clientAddress(req);
    const { username } = identity.user;
    if (identity.user.provider !== LOCAL_PROVIDER) {
      throw new HttpError(409, `Your password is ${this.configs.get(identity.user.provider)?.label ?? identity.user.provider}'s to change`);
    }
    this.checkThrottle(username, address);
    const user = this.users.get(username);
    if (!user || !(await verifyPassword(String(body.current ?? ''), user.password))) {
      this.byUser.fail(username);
      this.byAddress.fail(address);
      throw new HttpError(403, 'The current password is wrong');
    }
    const next = String(body.password ?? '');
    if (next === body.current) {
      throw new HttpError(400, 'Choose another password than the current one');
    }
    const changed = await this.users.update(username, { password: next });
    if (username === DEFAULT_ADMIN) {
      await this.forgetInitialPassword();
    }
    // Every other session of theirs ends; this one goes on
    this.endSessionsOf(username, identity.session);
    const session = identity.session ? this.sessions.get(identity.session) : undefined;
    if (session) {
      session.passwordChanged = changed.passwordChanged;
      this.dirty = true;
      void this.save();
    }
    this.options.logger.info(`Password changed: ${username}, from ${address}`);
    res.writeHead(204).end();
  }

  private async manageUsers(
    req: IncomingMessage,
    res: ServerResponse,
    method: string,
    name: string | undefined,
    admin: AuthUser,
  ): Promise<void> {
    const { logger } = this.options;
    if (name === undefined && method === 'GET') {
      await this.users.reload();
      return sendJson(res, 200, this.users.list().map(publicUser));
    }
    if (name === undefined && method === 'POST') {
      const body = await readJsonObject(req, MAX_BODY_BYTES);
      const user = await this.users.add({
        username: String(body.username ?? ''),
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        role: isRole(body.role) ? body.role : ('' as Role),
        password: String(body.password ?? ''),
        // Theirs to choose
        mustChangePassword: true,
      });
      logger.info(`User added by ${admin.username}: ${user.username} (${user.role})`);
      return sendJson(res, 201, publicUser(user));
    }
    if (name !== undefined && method === 'PATCH') {
      const body = await readJsonObject(req, MAX_BODY_BYTES);
      const user = await this.users.update(name, {
        displayName: typeof body.displayName === 'string' ? body.displayName : undefined,
        role: body.role === undefined ? undefined : isRole(body.role) ? body.role : ('' as Role),
        password: body.password === undefined ? undefined : String(body.password),
        // A password an administrator made: theirs to change
        mustChangePassword: body.password !== undefined,
        disabled: typeof body.disabled === 'boolean' ? body.disabled : undefined,
      });
      if (body.password !== undefined || user.disabled) {
        this.endSessionsOf(user.username, null);
      }
      const what = Object.keys(body).filter((key) => ['displayName', 'role', 'password', 'disabled'].includes(key));
      logger.info(`User changed by ${admin.username}: ${user.username} (${what.join(', ')})`);
      return sendJson(res, 200, publicUser(user));
    }
    if (name !== undefined && method === 'DELETE') {
      await this.users.remove(name);
      this.endSessionsOf(name.toLowerCase(), null);
      if (name.toLowerCase() === DEFAULT_ADMIN) {
        await this.forgetInitialPassword();
      }
      logger.info(`User removed by ${admin.username}: ${name}`);
      res.writeHead(204).end();
      return;
    }
    throw new HttpError(405, `${method} not allowed on ${req.url}`);
  }

  // The default administrator's first password, no longer of use
  private async forgetInitialPassword(): Promise<void> {
    await fs.rm(path.join(this.options.dir, INITIAL_PASSWORD_FILE), { force: true });
  }

  // ── Sessions ──

  private statusFor(user: StoredUser): AuthStatus {
    return {
      enabled: true,
      user: authUser(user),
      anonymous: false,
      mustChangePassword: user.mustChangePassword,
      hostname: this.options.hostname,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      hub: this.options.hub ?? false,
      providers: this.providerList(),
    };
  }

  private startSession(req: IncomingMessage, res: ServerResponse, user: StoredUser, expires?: number, idToken?: string): void {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    const lifetime = Math.min(SESSION_MS, (expires ?? Infinity) - now);
    this.sessions.set(tokenKey(token), {
      username: user.username,
      created: now,
      lastSeen: now,
      passwordChanged: user.passwordChanged,
      address: clientAddress(req),
      agent: String(req.headers['user-agent'] ?? '').slice(0, 200),
      ...(expires === undefined ? {} : { expires }),
      ...(idToken === undefined ? {} : { idToken }),
    });
    this.dirty = true;
    void this.save();
    res.appendHeader('Set-Cookie', this.cookie(req, token, Math.round(lifetime / 1000)));
  }

  private cookie(req: IncomingMessage, value: string, maxAge: number): string {
    const secure = this.options.tls || req.headers['x-forwarded-proto'] === 'https';
    return `${this.cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  private alive(session: StoredSession, now = Date.now()): boolean {
    return (
      now - session.created < SESSION_MS &&
      now - session.lastSeen < this.idleMs &&
      (session.expires === undefined || now < session.expires)
    );
  }

  private end(key: string): void {
    if (this.sessions.delete(key)) {
      this.dirty = true;
      void this.save();
    }
  }

  private endSessionsOf(username: string, except: string | null): void {
    for (const [key, session] of this.sessions) {
      if (session.username === username && key !== except) {
        this.sessions.delete(key);
        this.dirty = true;
      }
    }
    void this.save();
    this.emit('changed', username);
  }

  private async save(): Promise<void> {
    if (!this.enabled || !this.dirty) {
      return;
    }
    this.dirty = false;
    const now = Date.now();
    const alive = Object.fromEntries([...this.sessions].filter(([, session]) => this.alive(session, now)));
    try {
      await writePrivateFile(this.sessionsFile, JSON.stringify(alive));
    } catch (e) {
      this.dirty = true;
      this.options.logger.error(`Cannot save the sessions: ${errorMessage(e)}`);
    }
  }
}

// Rejects with a timeout if the promise has not settled by then
function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer within ${Math.round(ms / 1000)} s`)), ms);
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

// To the dashboard's sign-in, which shows the message
function redirectHome(res: ServerResponse, message: string): void {
  res.writeHead(302, { Location: `/?signin-error=${encodeURIComponent(message.slice(0, 300))}`, 'Cache-Control': 'no-store' }).end();
}
