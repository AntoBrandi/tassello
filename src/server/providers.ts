// The directories and identity providers users sign in with besides Tassello's
// own users: providers.json next to the users (0600, never read for a page).
//
//   {"providers": [
//     {"id": "corp", "type": "ldap", "label": "Corporate account",
//      "flavor": "ad", "url": "ldaps://dc1.corp.example",
//      "baseDn": "DC=corp,DC=example",
//      "bindDn": "CN=svc-tassello,OU=Service,DC=corp,DC=example",
//      "bindPasswordFile": "/etc/tassello/ldap-password",
//      "roles": {"admin": ["CN=Robot Admins,OU=Groups,DC=corp,DC=example"],
//                "operator": ["CN=Robot Operators,OU=Groups,DC=corp,DC=example"]},
//      "defaultRole": "viewer"},
//     {"id": "entra", "type": "oidc", "label": "Microsoft",
//      "issuer": "https://login.microsoftonline.com/<tenant>/v2.0",
//      "clientId": "...", "clientSecretEnv": "TASSELLO_ENTRA_SECRET",
//      "redirectUri": "https://robot.example/api/auth/oidc/entra/callback",
//      "groupsClaim": "roles", "roles": {"admin": ["Robot.Admin"]}}
//   ]}
//
// A user's role comes from their groups at each sign-in: the highest role one
// of their groups is listed under, else defaultRole, else they are refused.
// See docs/sign-in.md.

import { promises as fs } from 'node:fs';
import path from 'node:path';

import { isRole, LOCAL_PROVIDER, ROLES, type ProviderInfo, type Role } from '../shared/auth.ts';

export const PROVIDERS_FILE = 'providers.json';

// Who a directory or an identity provider says signed in
export interface ExternalProfile {
  username: string;
  displayName: string;
  // Group DNs (LDAP), or a claim's values (OIDC)
  groups: string[];
  // Who they are for good at the provider, whatever their username becomes:
  // OIDC's sub. None for a directory, whose usernames are unique and its own
  subject?: string;
  // OIDC: the ID token, which tells the provider whom to sign out
  idToken?: string;
}

interface CommonConfig {
  id: string;
  label: string;
  // Groups listed by role
  roles: Partial<Record<Role, string[]>>;
  // The role of those in none of them; null: they cannot sign in
  defaultRole: Role | null;
  // A session from this provider ends this long after the sign-in, so that
  // one disabled in the directory is out within it (the local users': 7 days)
  sessionHours: number;
}

export interface LdapConfig extends CommonConfig {
  type: 'ldap';
  // 'ad': Active Directory's attributes and nested groups
  flavor: 'ad' | 'ldap';
  // ldaps://host[:port], or ldap:// with startTls
  url: string;
  startTls: boolean;
  // PEM certificates of the directory's certificate authority
  ca: string | undefined;
  // Searches the user with this account, then binds as them...
  bindDn: string | undefined;
  bindPassword: string | undefined;
  // ...or binds as them directly: {username} replaced, e.g.
  // "{username}@corp.example" (AD) or "uid={username},ou=people,dc=example,dc=org"
  userDn: string | undefined;
  baseDn: string;
  // {username} replaced, escaped
  userFilter: string;
  usernameAttribute: string;
  displayNameAttribute: string;
  // The user's groups, as DNs
  groupAttribute: string;
  // Also the groups their groups are in (AD)
  nestedGroups: boolean;
  // Or searches the groups: {dn} and {username} replaced, under groupBaseDn
  groupFilter: string | undefined;
  groupBaseDn: string | undefined;
  timeoutMs: number;
}

export interface OidcConfig extends CommonConfig {
  type: 'oidc';
  // Its discovery is at <issuer>/.well-known/openid-configuration
  issuer: string;
  clientId: string;
  // None: a public client, PKCE only
  clientSecret: string | undefined;
  // This server's /api/auth/oidc/<id>/callback, as registered at the provider
  redirectUri: string;
  scopes: string[];
  usernameClaim: string;
  displayNameClaim: string;
  groupsClaim: string;
  // Signing out of the robot signs out at the provider too, if it can
  // (RP-initiated logout), then comes back here
  signOutAtProvider: boolean;
  postLogoutRedirectUri: string;
  timeoutMs: number;
}

export type ProviderConfig = LdapConfig | OidcConfig;

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,31}$/;
// 'hub': the users of a hub, acting with its access token (auth.ts)
const RESERVED_IDS = new Set([LOCAL_PROVIDER, 'none', 'hub']);

const LDAP_DEFAULTS = {
  ad: {
    userFilter: '(&(objectCategory=person)(objectClass=user)(|(sAMAccountName={username})(userPrincipalName={username})))',
    usernameAttribute: 'sAMAccountName',
    displayNameAttribute: 'displayName',
    groupAttribute: 'memberOf',
    nestedGroups: true,
  },
  ldap: {
    userFilter: '(&(objectClass=person)(uid={username}))',
    usernameAttribute: 'uid',
    displayNameAttribute: 'cn',
    groupAttribute: 'memberOf',
    nestedGroups: false,
  },
} as const;

class ConfigError extends Error {}

type Raw = Record<string, unknown>;

function text(raw: Raw, key: string, where: string): string;
function text(raw: Raw, key: string, where: string, optional: true): string | undefined;
function text(raw: Raw, key: string, where: string, optional = false): string | undefined {
  const value = raw[key];
  if (value === undefined && optional) {
    return undefined;
  }
  if (typeof value !== 'string' || !value.trim()) {
    throw new ConfigError(`${where}: "${key}" must be a non-empty string`);
  }
  return value.trim();
}

function flag(raw: Raw, key: string, fallback: boolean, where: string): boolean {
  const value = raw[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    throw new ConfigError(`${where}: "${key}" must be true or false`);
  }
  return value;
}

function positive(raw: Raw, key: string, fallback: number, where: string): number {
  const value = raw[key];
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'number' || !(value > 0)) {
    throw new ConfigError(`${where}: "${key}" must be a positive number`);
  }
  return value;
}

// A secret: "<key>" itself, "<key>File" (a file's first line) or "<key>Env"
// (an environment variable)
async function secret(raw: Raw, key: string, where: string, dir: string): Promise<string | undefined> {
  const given = [key, `${key}File`, `${key}Env`].filter((k) => raw[k] !== undefined);
  if (given.length > 1) {
    throw new ConfigError(`${where}: give one of ${given.join(', ')}`);
  }
  if (raw[key] !== undefined) {
    return text(raw, key, where);
  }
  if (raw[`${key}File`] !== undefined) {
    const file = path.resolve(dir, text(raw, `${key}File`, where));
    try {
      return (await fs.readFile(file, 'utf8')).split(/\r?\n/)[0];
    } catch (e) {
      throw new ConfigError(`${where}: cannot read ${key}File ${file}: ${(e as Error).message}`);
    }
  }
  if (raw[`${key}Env`] !== undefined) {
    const variable = text(raw, `${key}Env`, where);
    const value = process.env[variable];
    if (!value) {
      throw new ConfigError(`${where}: the environment variable ${variable} (${key}Env) is not set`);
    }
    return value;
  }
  return undefined;
}

function roles(raw: Raw, where: string): Partial<Record<Role, string[]>> {
  const value = raw.roles ?? {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ConfigError(`${where}: "roles" must be an object: {"admin": [groups], "operator": [...], "viewer": [...]}`);
  }
  const mapping: Partial<Record<Role, string[]>> = {};
  for (const [role, groups] of Object.entries(value as Raw)) {
    if (!isRole(role)) {
      throw new ConfigError(`${where}: "roles" has "${role}", not a role (viewer, operator, admin)`);
    }
    if (!Array.isArray(groups) || groups.some((group) => typeof group !== 'string' || !group.trim())) {
      throw new ConfigError(`${where}: roles.${role} must be a list of groups`);
    }
    mapping[role] = groups.map((group: string) => group.trim());
  }
  return mapping;
}

async function common(raw: Raw, where: string): Promise<CommonConfig> {
  const id = text(raw, 'id', where);
  if (!ID_PATTERN.test(id) || RESERVED_IDS.has(id)) {
    throw new ConfigError(`${where}: "id" is 1 to 32 lowercase letters, digits and -, not local, none or hub`);
  }
  const defaultRole = raw.defaultRole ?? null;
  if (defaultRole !== null && !isRole(defaultRole)) {
    throw new ConfigError(`${where}: "defaultRole" must be viewer, operator, admin or null`);
  }
  const mapping = roles(raw, where);
  if (defaultRole === null && Object.values(mapping).every((groups) => groups.length === 0)) {
    throw new ConfigError(`${where}: no "roles" and no "defaultRole": nobody could sign in`);
  }
  return {
    id,
    label: text(raw, 'label', where, true) ?? id,
    roles: mapping,
    defaultRole,
    sessionHours: positive(raw, 'sessionHours', 12, where),
  };
}

async function ldapConfig(raw: Raw, where: string, dir: string): Promise<LdapConfig> {
  const flavor = raw.flavor ?? 'ldap';
  if (flavor !== 'ad' && flavor !== 'ldap') {
    throw new ConfigError(`${where}: "flavor" must be "ad" (Active Directory) or "ldap"`);
  }
  const defaults = LDAP_DEFAULTS[flavor];
  const url = text(raw, 'url', where);
  if (!/^ldaps?:\/\/[^/]+\/?$/i.test(url)) {
    throw new ConfigError(`${where}: "url" must be ldaps://host[:port] or ldap://host[:port]`);
  }
  const startTls = flag(raw, 'startTls', false, where);
  if (startTls && url.toLowerCase().startsWith('ldaps:')) {
    throw new ConfigError(`${where}: "startTls" is for ldap:// URLs; ldaps:// is TLS already`);
  }
  const caFile = text(raw, 'caFile', where, true);
  let ca: string | undefined;
  if (caFile) {
    try {
      ca = await fs.readFile(path.resolve(dir, caFile), 'utf8');
    } catch (e) {
      throw new ConfigError(`${where}: cannot read caFile ${caFile}: ${(e as Error).message}`);
    }
  }
  const bindDn = text(raw, 'bindDn', where, true);
  const bindPassword = await secret(raw, 'bindPassword', where, dir);
  if (bindDn && !bindPassword) {
    throw new ConfigError(`${where}: "bindDn" needs bindPassword, bindPasswordFile or bindPasswordEnv`);
  }
  const userDn = text(raw, 'userDn', where, true);
  if (!bindDn && !userDn) {
    throw new ConfigError(`${where}: give "bindDn" (search the user, then bind as them) or "userDn" (bind as them directly)`);
  }
  for (const [key, needs] of [
    ['userFilter', '{username}'],
    ['userDn', '{username}'],
    ['groupFilter', '{dn}'],
  ] as const) {
    const value = raw[key];
    if (typeof value === 'string' && !value.includes(needs) && !(key === 'groupFilter' && value.includes('{username}'))) {
      throw new ConfigError(`${where}: "${key}" must contain ${needs}`);
    }
  }
  return {
    ...(await common(raw, where)),
    type: 'ldap',
    flavor,
    url,
    startTls,
    ca,
    bindDn,
    bindPassword,
    userDn,
    baseDn: text(raw, 'baseDn', where),
    userFilter: text(raw, 'userFilter', where, true) ?? defaults.userFilter,
    usernameAttribute: text(raw, 'usernameAttribute', where, true) ?? defaults.usernameAttribute,
    displayNameAttribute: text(raw, 'displayNameAttribute', where, true) ?? defaults.displayNameAttribute,
    groupAttribute: text(raw, 'groupAttribute', where, true) ?? defaults.groupAttribute,
    nestedGroups: flag(raw, 'nestedGroups', defaults.nestedGroups, where),
    groupFilter: text(raw, 'groupFilter', where, true),
    groupBaseDn: text(raw, 'groupBaseDn', where, true),
    timeoutMs: positive(raw, 'timeoutSeconds', 10, where) * 1000,
  };
}

async function oidcConfig(raw: Raw, where: string, dir: string): Promise<OidcConfig> {
  const issuer = text(raw, 'issuer', where).replace(/\/+$/, '');
  const redirectUri = text(raw, 'redirectUri', where);
  for (const [key, value] of [
    ['issuer', issuer],
    ['redirectUri', redirectUri],
  ]) {
    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new ConfigError(`${where}: "${key}" must be a URL`);
    }
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1' || url.hostname === '[::1]';
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) {
      throw new ConfigError(`${where}: "${key}" must be https:// (http:// only on localhost)`);
    }
  }
  const id = text(raw, 'id', where);
  if (!new URL(redirectUri).pathname.endsWith(`/api/auth/oidc/${id}/callback`)) {
    throw new ConfigError(`${where}: "redirectUri" must end with /api/auth/oidc/${id}/callback`);
  }
  const scopes = raw.scopes ?? ['openid', 'profile', 'email'];
  if (!Array.isArray(scopes) || scopes.some((scope) => typeof scope !== 'string') || !scopes.includes('openid')) {
    throw new ConfigError(`${where}: "scopes" must be a list of strings with "openid"`);
  }
  return {
    ...(await common(raw, where)),
    type: 'oidc',
    issuer,
    clientId: text(raw, 'clientId', where),
    clientSecret: await secret(raw, 'clientSecret', where, dir),
    redirectUri,
    scopes: scopes as string[],
    usernameClaim: text(raw, 'usernameClaim', where, true) ?? 'preferred_username',
    displayNameClaim: text(raw, 'displayNameClaim', where, true) ?? 'name',
    groupsClaim: text(raw, 'groupsClaim', where, true) ?? 'groups',
    signOutAtProvider: flag(raw, 'signOutAtProvider', true, where),
    // The dashboard: where the callback is, without /api/auth/oidc/<id>/callback
    postLogoutRedirectUri:
      text(raw, 'postLogoutRedirectUri', where, true) ??
      redirectUri.slice(0, redirectUri.length - `api/auth/oidc/${id}/callback`.length),
    timeoutMs: positive(raw, 'timeoutSeconds', 10, where) * 1000,
  };
}

// The providers in <dir>/providers.json; none if there is no such file.
// Throws, saying what is wrong, if it is not right: the server does not start
// with a sign-in other than the one configured.
export async function loadProviders(dir: string): Promise<ProviderConfig[]> {
  const file = path.join(dir, PROVIDERS_FILE);
  let data: unknown;
  try {
    data = JSON.parse(await fs.readFile(file, 'utf8'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return [];
    }
    throw new Error(`${file}: ${(e as Error).message}`);
  }
  try {
    const list = (data as { providers?: unknown } | null)?.providers;
    if (!Array.isArray(list)) {
      throw new ConfigError('expected {"providers": [...]}');
    }
    const providers: ProviderConfig[] = [];
    for (const [index, value] of list.entries()) {
      const raw = value as Raw;
      const where = `providers[${index}]${typeof raw?.id === 'string' ? ` (${raw.id})` : ''}`;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new ConfigError(`${where}: expected an object`);
      }
      if (raw.type === 'ldap') {
        providers.push(await ldapConfig(raw, where, dir));
      } else if (raw.type === 'oidc') {
        providers.push(await oidcConfig(raw, where, dir));
      } else {
        throw new ConfigError(`${where}: "type" must be "ldap" (LDAP, Active Directory) or "oidc" (OpenID Connect)`);
      }
      if (providers.filter((p) => p.id === providers.at(-1)!.id).length > 1) {
        throw new ConfigError(`${where}: another provider has the id "${raw.id}"`);
      }
    }
    return providers;
  } catch (e) {
    throw new Error(`${file}: ${(e as Error).message}`);
  }
}

// Groups compared without case, and DNs without the spaces around their commas
export function normalizeGroup(group: string): string {
  return group.trim().toLowerCase().replace(/\s*([,=+])\s*/g, '$1');
}

// The highest role one of the groups is listed under, else the default role;
// null: not to sign in
export function resolveRole(config: Pick<CommonConfig, 'roles' | 'defaultRole'>, groups: string[]): Role | null {
  const theirs = new Set(groups.map(normalizeGroup));
  for (const role of [...ROLES].reverse()) {
    if ((config.roles[role] ?? []).some((group) => theirs.has(normalizeGroup(group)))) {
      return role;
    }
  }
  return config.defaultRole;
}

export function providerInfo(config: ProviderConfig): ProviderInfo {
  return { id: config.id, kind: config.type === 'ldap' ? 'password' : 'redirect', label: config.label };
}
