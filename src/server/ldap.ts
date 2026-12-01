// Signing in against a directory: LDAP, Active Directory. The password is the
// directory's to check, by binding as the user over TLS; their groups give
// their role (providers.ts).
//
// With a service account (bindDn): bind as it, search the user by
// userFilter, bind as the user's DN with their password, then read their
// groups as the service account. Without: bind as userDn, and read the entry
// it names if it is a DN (uid={username},ou=people,...), else ("{username}@corp"
// in AD) find their entry by userFilter and bind as that entry too, so that
// the entry is theirs.

import { Client, type Entry } from 'ldapts';
import type { ConnectionOptions } from 'node:tls';

import type { ExternalProfile, LdapConfig } from './providers.ts';

// The part of ldapts' Client used here, for the tests to replace
export interface LdapClient {
  startTLS(options?: ConnectionOptions): Promise<void>;
  bind(dn: string, password?: string): Promise<void>;
  search(
    base: string,
    options: { scope: 'base' | 'sub'; filter: string; attributes: string[]; sizeLimit?: number },
  ): Promise<{ searchEntries: Entry[] }>;
  unbind(): Promise<void>;
}

export type LdapConnect = (config: LdapConfig, tls: ConnectionOptions) => LdapClient;

// The password or the user is wrong: the same answer as a wrong password
export class LdapRefused extends Error {}

// AD's LDAP_MATCHING_RULE_IN_CHAIN: the groups a DN is in, through groups
const IN_CHAIN = '1.2.840.113556.1.4.1941';

// RFC 4515: a value in a filter
export function escapeFilterValue(value: string): string {
  return value.replace(/[\\*()\0]/g, (c) => `\\${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
}

// RFC 4514: a value in a DN
export function escapeDnValue(value: string): string {
  return value
    .replace(/[\\,+"<>;=]/g, (c) => `\\${c}`)
    .replace(/\0/g, '\\00')
    .replace(/^([ #])/, '\\$1')
    .replace(/ $/, '\\ ');
}

function fill(template: string, values: Record<string, string>, escape: (value: string) => string): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) => (key in values ? escape(values[key]) : whole));
}

function first(entry: Entry, attribute: string): string | undefined {
  const value = attributeValues(entry, attribute)[0];
  return value || undefined;
}

// Attribute names are case-insensitive
function attributeValues(entry: Entry, attribute: string): string[] {
  const key = Object.keys(entry).find((k) => k.toLowerCase() === attribute.toLowerCase());
  const value = key === undefined ? undefined : entry[key];
  if (value === undefined) {
    return [];
  }
  return (Array.isArray(value) ? value : [value]).map((v) => (Buffer.isBuffer(v) ? v.toString('utf8') : String(v)));
}

const defaultConnect: LdapConnect = (config, tls) =>
  new Client({
    url: config.url,
    timeout: config.timeoutMs,
    connectTimeout: config.timeoutMs,
    tlsOptions: tls,
  }) as unknown as LdapClient;

export class LdapProvider {
  readonly config: LdapConfig;
  private readonly connect: LdapConnect;

  constructor(config: LdapConfig, connect: LdapConnect = defaultConnect) {
    this.config = config;
    this.connect = connect;
  }

  // Whether passwords cross the network readable
  get plaintext(): boolean {
    return this.config.url.toLowerCase().startsWith('ldap:') && !this.config.startTls;
  }

  // Who signed in; LdapRefused if the username or the password is wrong;
  // other errors if the directory cannot be reached or answers otherwise
  async authenticate(username: string, password: string): Promise<ExternalProfile> {
    // An empty password is an anonymous bind, which succeeds (RFC 4513 5.1.2)
    if (!password || !username) {
      throw new LdapRefused('No username or password');
    }
    const { config } = this;
    const tls: ConnectionOptions = { minVersion: 'TLSv1.2', ...(config.ca ? { ca: config.ca } : {}) };
    const client = this.connect(config, tls);
    try {
      if (config.startTls) {
        await client.startTLS(tls);
      }
      const attributes = [config.usernameAttribute, config.displayNameAttribute, config.groupAttribute];
      const filter = fill(config.userFilter, { username }, escapeFilterValue);
      let entry: Entry;
      if (config.bindDn) {
        await client.bind(config.bindDn, config.bindPassword);
        entry = await this.findUser(client, filter, attributes);
        await bindAs(client, entry.dn, password);
        // Their groups, as the service account reads them
        await client.bind(config.bindDn, config.bindPassword);
      } else {
        const boundDn = fill(config.userDn!, { username }, escapeDnValue);
        await bindAs(client, boundDn, password);
        if (isDn(boundDn)) {
          // Their own entry, which they may read where the rest of the tree
          // is closed to them (OpenLDAP's default access)
          entry = await this.readEntry(client, boundDn, attributes);
        } else {
          entry = await this.findUser(client, filter, attributes);
          // The filter may find another than who signed in (one's UPN
          // another's sAMAccountName): the password must be that entry's too
          await bindAs(client, entry.dn, password);
        }
      }
      const groups = new Set(attributeValues(entry, config.groupAttribute));
      for (const group of await this.moreGroups(client, entry.dn, username)) {
        groups.add(group);
      }
      return {
        username: first(entry, config.usernameAttribute) ?? username,
        displayName: first(entry, config.displayNameAttribute) ?? username,
        groups: [...groups],
      };
    } finally {
      await client.unbind().catch(() => {});
    }
  }

  private async findUser(client: LdapClient, filter: string, attributes: string[]): Promise<Entry> {
    const { searchEntries } = await client.search(this.config.baseDn, { scope: 'sub', filter, attributes, sizeLimit: 2 });
    if (searchEntries.length !== 1) {
      // None, or the filter is ambiguous: never pick one
      throw new LdapRefused(searchEntries.length ? 'More than one entry for the username' : 'No such user');
    }
    return searchEntries[0];
  }

  private async readEntry(client: LdapClient, dn: string, attributes: string[]): Promise<Entry> {
    const { searchEntries } = await client.search(dn, { scope: 'base', filter: '(objectClass=*)', attributes });
    if (searchEntries.length !== 1) {
      throw new LdapRefused('Their entry cannot be read');
    }
    return searchEntries[0];
  }

  // Groups through groups (AD), or found by groupFilter
  private async moreGroups(client: LdapClient, dn: string, username: string): Promise<string[]> {
    const { config } = this;
    const filters: string[] = [];
    if (config.nestedGroups && config.flavor === 'ad') {
      filters.push(`(member:${IN_CHAIN}:=${escapeFilterValue(dn)})`);
    }
    if (config.groupFilter) {
      filters.push(fill(config.groupFilter, { dn, username }, escapeFilterValue));
    }
    const groups: string[] = [];
    for (const filter of filters) {
      const { searchEntries } = await client.search(config.groupBaseDn ?? config.baseDn, {
        scope: 'sub',
        filter,
        attributes: ['1.1'],
      });
      groups.push(...searchEntries.map((group) => group.dn));
    }
    return groups;
  }
}

// A DN (uid=ada,ou=people,...), not a name the directory maps to one
// (ada@corp.example, CORP\\ada)
function isDn(name: string): boolean {
  return /^[A-Za-z][\w-]*=/.test(name);
}

async function bindAs(client: LdapClient, dn: string, password: string): Promise<void> {
  try {
    await client.bind(dn, password);
  } catch (e) {
    // 49: invalidCredentials (wrong password, disabled or locked out in AD)
    const code = (e as { code?: unknown }).code;
    if (code === 49 || (e as Error).name === 'InvalidCredentialsError') {
      throw new LdapRefused('Wrong password');
    }
    throw e;
  }
}
