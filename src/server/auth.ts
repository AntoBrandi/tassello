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
// A phone reaches it with a key of its own (devices.ts), in the same header, as
// its user: given for their password, or for a code shown on their page. It
// does what they do, but for the accounts: no users, tokens nor other phones.

import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import {
  isRole,
  minRole,
  MIN_PASSWORD_LENGTH,
  passwordProblem,
  roleAtLeast,
  USERNAME_PATTERN,
  type AuthStatus,
  type AuthUser,
  type NewDevice,
  type NewToken,
  type PairingInvite,
  type Role,
} from '../shared/auth.ts';
import { NONCE_PATTERN, robotLink, type RobotIdentity } from '../shared/mobile.ts';
import { DASHBOARD_CLIENT_HEADER } from '../shared/protocol.ts';
import { CODE_MS, deviceProof, isDeviceKey, PairingCodes, type DeviceStore, type StoredDevice } from './devices.ts';
import { readJsonObject, sendJson } from './http_json.ts';
import { HttpError } from './panels.ts';
import { hashPassword, needsRehash, verifyNothing, verifyPassword } from './passwords.ts';
import type { TokenStore } from './tokens.ts';
import { checkUsername, publicUser, type StoredUser, type UserStore } from './users.ts';
import { errorMessage, ownPage, writePrivateFile, type Logger } from './util.ts';

export const DEFAULT_IDLE_HOURS = 12;
const SESSION_MS = 7 * 24 * 3600_000;
// lastSeen is saved at most this often
const TOUCH_MS = 60_000;
const SAVE_MS = 60_000;
const MAX_BODY_BYTES = 64 * 1024;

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
}

// Who a request comes from, and their session (null without sign-in)
export interface Identity {
  user: AuthUser;
  session: string | null;
  // The id of the access token a hub came with, null if none
  token: string | null;
  // The id of the phone whose key it is, null if none
  device: string | null;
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
  // The phones' keys
  devices: DeviceStore;
  // What the phones are told of this robot
  robot: PhoneRobot;
  // This server is a hub (tassello --hub): told the pages
  hub?: boolean;
}

export interface PhoneRobot {
  identity: RobotIdentity;
  // The SHA-256 of the certificate it serves, base64url; null over HTTP
  fingerprint: string | null;
  // Where a phone may reach it, for a code shown on the page of the request
  addresses: (req: IncomingMessage) => string[];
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

// Its key is easier to lose than a session
const NOT_FROM_A_PHONE = 'Not from a phone: sign in on the robot’s page';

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
  return { username: user.username, displayName: user.displayName, role: user.role, provider: 'local' };
}

function clientAddress(req: IncomingMessage): string {
  return req.socket.remoteAddress ?? 'unknown';
}

// Emits 'changed' (username) when what a user may do changed, or their
// sessions ended: their pages connect again, as who they are now; 'token' (id)
// when an access token changed or was removed: its hubs' connections too;
// 'device' (id) when a phone was removed: its own
export class Auth extends EventEmitter<{ changed: [username: string]; token: [id: string]; device: [id: string] }> {
  readonly enabled: boolean;
  private readonly options: AuthOptions;
  private readonly users: UserStore;
  readonly tokens: TokenStore;
  private readonly devices: DeviceStore;
  private readonly codes = new PairingCodes();
  // The phones being forgotten (forgetPhones)
  private forgetting: Promise<void> = Promise.resolve();
  private readonly cookieName: string;
  private readonly sessionsFile: string;
  private readonly idleMs: number;
  private sessions = new Map<string, StoredSession>();
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private readonly byUser = new Throttle(FREE_FAILURES.user);
  private readonly byAddress = new Throttle(FREE_FAILURES.address);

  constructor(options: AuthOptions) {
    super();
    this.options = options;
    this.enabled = options.enabled;
    this.users = options.users;
    this.tokens = options.tokens;
    this.tokens.on('changed', (id) => this.emit('token', id));
    this.devices = options.devices;
    this.devices.on('removed', (id) => this.emit('device', id));
    this.cookieName = `tassello_session_${options.port}`;
    this.sessionsFile = path.join(options.dir, 'sessions.json');
    this.idleMs = options.idleHours * 3600_000;
    this.users.on('changed', (username) => {
      this.forgetting = this.forgetting.then(() => this.forgetPhones(username));
      this.emit('changed', username);
    });
  }

  async init(): Promise<void> {
    // With sign-in off too: a hub's users then have the role it says
    await this.tokens.load();
    if (!this.enabled) {
      return;
    }
    await this.users.load();
    await this.devices.load();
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
    await Promise.all([this.save(), this.tokens.flush(), this.forgetting, this.devices.flush()]);
  }

  // ── Who it is ──

  // Who the request comes from; null if not signed in
  async identify(req: IncomingMessage): Promise<Identity | null> {
    // First: a wrong token is refused, never taken for who has not signed in
    const bearer = bearerToken(req.headers.authorization);
    if (bearer !== undefined && !isDeviceKey(bearer)) {
      return this.hubIdentity(req, bearer);
    }
    if (!this.enabled) {
      // A phone too, whose key is of before sign-in was turned off
      return { user: ANONYMOUS, session: null, token: null, device: null, mustChangePassword: false };
    }
    if (bearer !== undefined) {
      return this.deviceIdentity(req, bearer);
    }
    const token = parseCookies(req.headers.cookie).get(this.cookieName);
    const key = token && token.length <= 128 ? tokenKey(token) : null;
    const user = key && (await this.sessionUser(key));
    if (!key || !user) {
      return this.options.anonymousRole === 'viewer'
        ? { user: GUEST, session: null, token: null, device: null, mustChangePassword: false }
        : null;
    }
    this.touch(key);
    return { user: authUser(user), session: key, token: null, device: null, mustChangePassword: user.mustChangePassword };
  }

  // A phone, with its key: its user
  private async deviceIdentity(req: IncomingMessage, key: string): Promise<Identity | null> {
    const device = await this.devices.verify(key).catch(() => null);
    const user = device && (await this.deviceOwner(device));
    if (!device || !user) {
      this.options.logger.warn(`Phone's key refused, from ${clientAddress(req)}`);
      return null;
    }
    return { user: authUser(user), session: null, token: null, device: device.id, mustChangePassword: user.mustChangePassword };
  }

  // The user of a phone, if its key still acts as them; forgets it otherwise
  private async deviceOwner(device: StoredDevice): Promise<StoredUser | null> {
    await this.users.reload().catch((e: unknown) => this.options.logger.error(`Users: ${errorMessage(e)}`));
    if (this.ownerOf(device)) {
      return this.users.get(device.username) ?? null;
    }
    await this.devices.remove(device.id);
    return null;
  }

  private ownerOf(device: StoredDevice): boolean {
    const user = this.users.get(device.username);
    return user !== undefined && !user.disabled && user.passwordChanged === device.passwordChanged;
  }

  // Whose keys ended with a new password, or with their user: for good, even if
  // the user is enabled again
  private async forgetPhones(username: string): Promise<void> {
    for (const device of this.devices.list(username)) {
      if (!this.ownerOf(device)) {
        await this.devices.remove(device.id).catch((e: unknown) => this.options.logger.error(`Phones: ${errorMessage(e)}`));
      }
    }
  }

  // The user a phone acts as now; null if its key ended
  async deviceUser(id: string): Promise<AuthUser | null> {
    const device = this.devices.get(id);
    const user = device && (await this.deviceOwner(device));
    return user ? authUser(user) : null;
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
    return { user, session: null, token: token.id, device: null, mustChangePassword: false };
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
    if (!user || user.disabled || user.passwordChanged !== session.passwordChanged || !this.alive(session)) {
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
    if (resource === 'pairing' && name === undefined && method === 'POST') {
      return this.invite(req, res);
    }
    if (!this.enabled) {
      throw new HttpError(404, 'Sign-in is turned off (--no-auth)');
    }
    if (resource === 'devices') {
      return this.manageDevices(req, res, method, name, rest);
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
    if (resource === 'users' && rest.length === 0) {
      const { user, device } = await this.require(req, 'admin');
      if (device) {
        throw new HttpError(403, NOT_FROM_A_PHONE);
      }
      return this.manageUsers(req, res, method, name, user);
    }
    throw new HttpError(404, `No API at ${req.url}`);
  }

  private async status(req: IncomingMessage): Promise<AuthStatus> {
    const identity = await this.identify(req);
    return {
      enabled: this.enabled,
      user: identity?.user ?? null,
      anonymous: this.enabled && identity !== null && identity.session === null && identity.token === null && identity.device === null,
      mustChangePassword: identity?.mustChangePassword ?? false,
      hostname: this.options.hostname,
      minPasswordLength: MIN_PASSWORD_LENGTH,
      hub: this.options.hub ?? false,
    };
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
    if (identity.device) {
      throw new HttpError(403, NOT_FROM_A_PHONE);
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

  // A code for a phone to scan on the page: signs the user of the page in on it,
  // or another one's phone, if they are an administrator
  private async invite(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { robot } = this.options;
    const link = (code: string | null) => robotLink({ ...robot.identity, addresses: robot.addresses(req), fingerprint: robot.fingerprint, code });
    if (!this.enabled) {
      return sendJson(res, 201, { link: link(null), username: null, seconds: 0 } satisfies PairingInvite);
    }
    const identity = await this.require(req, 'viewer');
    if (!identity.session) {
      throw new HttpError(401, 'Sign in on the robot’s page first');
    }
    const body = await readJsonObject(req, MAX_BODY_BYTES);
    const username = body.username === undefined ? identity.user.username : checkUsername(body.username);
    if (username !== identity.user.username && identity.user.role !== 'admin') {
      throw new HttpError(403, 'Only administrators add other users’ phones');
    }
    const user = this.users.get(username);
    if (!user) {
      throw new HttpError(404, `No user ${username}`);
    }
    if (user.disabled || user.mustChangePassword) {
      throw new HttpError(409, user.disabled ? `${username} is disabled` : `${username} must sign in and choose a password first`);
    }
    const code = this.codes.add(user);
    this.options.logger.info(`Code to add a phone of ${username}, shown to ${identity.user.username}`);
    sendJson(res, 201, { link: link(code), username, seconds: CODE_MS / 1000 } satisfies PairingInvite);
  }

  // The phones: added by themselves, with their user's password or a code
  // shown on the page; listed and removed on the page, by their users and the
  // administrators; a phone removes itself (self) when it forgets the robot
  private async manageDevices(
    req: IncomingMessage,
    res: ServerResponse,
    method: string,
    id: string | undefined,
    rest: string[],
  ): Promise<void> {
    const { logger, robot } = this.options;
    if (id === undefined && method === 'POST') {
      const body = await readJsonObject(req, MAX_BODY_BYTES);
      const user = typeof body.code === 'string' ? await this.redeem(req, body.code) : await this.checkSignIn(req, body);
      if (user.mustChangePassword) {
        throw new HttpError(403, 'Choose a new password first: sign in on the robot’s page');
      }
      const { info, key } = await this.devices.add(body.name, user, (device) => this.ownerOf(device));
      logger.info(`Phone added: ${JSON.stringify(info.name)} of ${user.username} (${user.role}), from ${clientAddress(req)}`);
      return sendJson(res, 201, { info, key, user: authUser(user), robot: robot.identity } satisfies NewDevice);
    }
    if (id !== undefined && rest.length === 1 && rest[0] === 'proof' && method === 'POST') {
      const { nonce } = await readJsonObject(req, MAX_BODY_BYTES);
      if (typeof nonce !== 'string' || !NONCE_PATTERN.test(nonce)) {
        throw new HttpError(400, 'nonce must be 22 to 128 characters of base64url');
      }
      const device = this.devices.get(id);
      if (!device) {
        throw new HttpError(404, 'No such phone');
      }
      return sendJson(res, 200, { proof: deviceProof(device, robot.identity.id, nonce, robot.fingerprint) });
    }
    if (rest.length > 0) {
      throw new HttpError(404, `No API at ${req.url}`);
    }
    const identity = await this.identify(req);
    if (id === 'self' && method === 'DELETE') {
      if (!identity?.device) {
        throw new HttpError(401, 'Only with a phone’s key');
      }
      await this.devices.remove(identity.device);
      logger.info(`Phone removed by itself, of ${identity.user.username}`);
      res.writeHead(204).end();
      return;
    }
    const { user, session } = await this.require(req, 'viewer');
    if (!session) {
      throw new HttpError(403, NOT_FROM_A_PHONE);
    }
    const mine = user.role === 'admin' ? null : user.username;
    if (id === undefined && method === 'GET') {
      const devices = this.devices.list(mine).filter((device) => this.ownerOf(device));
      return sendJson(res, 200, devices.map((device) => this.devices.public(device)));
    }
    if (id !== undefined && method === 'DELETE') {
      const device = this.devices.get(id);
      if (!device || (mine !== null && device.username !== mine)) {
        throw new HttpError(404, 'No such phone');
      }
      await this.devices.remove(id);
      logger.info(`Phone removed by ${user.username}: ${JSON.stringify(device.name)} of ${device.username}`);
      res.writeHead(204).end();
      return;
    }
    throw new HttpError(405, `${method} not allowed on ${req.url}`);
  }

  // The user of a code shown on a page, once
  private async redeem(req: IncomingMessage, code: string): Promise<StoredUser> {
    const address = clientAddress(req);
    this.checkThrottle(null, address);
    await this.users.reload();
    const shown = this.codes.take(code);
    const user = shown && this.users.get(shown.username);
    if (!user || user.disabled || user.passwordChanged !== shown.passwordChanged) {
      this.byAddress.fail(address);
      this.options.logger.warn(`Phone refused: its code is not one, or no longer, from ${address}`);
      throw new HttpError(401, 'This code was used already, or is too old: show another on the robot’s page');
    }
    return user;
  }

  private async login(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const user = await this.checkSignIn(req, await readJsonObject(req, MAX_BODY_BYTES));
    this.startSession(req, res, user);
    sendJson(res, 200, this.statusFor(user));
  }

  // The user whose username and password the body has
  private async checkSignIn(req: IncomingMessage, body: Record<string, unknown>): Promise<StoredUser> {
    const password = typeof body.password === 'string' ? body.password : '';
    let username: string;
    try {
      username = checkUsername(body.username);
    } catch {
      username = '';
    }
    const address = clientAddress(req);
    this.checkThrottle(username, address);

    await this.users.reload();
    const user = username ? this.users.get(username) : undefined;
    const valid = user ? await verifyPassword(password, user.password) : await verifyNothing(password);
    if (!user || !valid || user.disabled) {
      this.byUser.fail(username || '');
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
    return this.users.get(user.username) ?? user;
  }

  private checkThrottle(username: string | null, address: string): void {
    const wait = Math.max(username === null ? 0 : this.byUser.waitMs(username), this.byAddress.waitMs(address));
    if (wait > 0) {
      const seconds = Math.ceil(wait / 1000);
      throw new HttpError(429, `Too many failed attempts: try again in ${seconds} s`, { 'Retry-After': String(seconds) });
    }
  }

  private async logout(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const identity = await this.identify(req);
    if (identity?.session) {
      this.end(identity.session);
      this.options.logger.info(`Signed out: ${identity.user.username}`);
      this.emit('changed', identity.user.username);
    }
    res.setHeader('Set-Cookie', this.cookie(req, '', 0));
    res.writeHead(204).end();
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
    };
  }

  private startSession(req: IncomingMessage, res: ServerResponse, user: StoredUser): void {
    const token = randomBytes(32).toString('base64url');
    const now = Date.now();
    this.sessions.set(tokenKey(token), {
      username: user.username,
      created: now,
      lastSeen: now,
      passwordChanged: user.passwordChanged,
      address: clientAddress(req),
      agent: String(req.headers['user-agent'] ?? '').slice(0, 200),
    });
    this.dirty = true;
    void this.save();
    res.setHeader('Set-Cookie', this.cookie(req, token, Math.floor(SESSION_MS / 1000)));
  }

  private cookie(req: IncomingMessage, value: string, maxAge: number): string {
    const secure = this.options.tls || req.headers['x-forwarded-proto'] === 'https';
    return `${this.cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  }

  private alive(session: StoredSession, now = Date.now()): boolean {
    return now - session.created < SESSION_MS && now - session.lastSeen < this.idleMs;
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
