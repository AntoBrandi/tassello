import assert from 'node:assert/strict';
import { test } from 'node:test';

import { escapeDnValue, escapeFilterValue, LdapProvider, LdapRefused, type LdapClient } from './ldap.ts';
import type { LdapConfig } from './providers.ts';

const ADA_DN = 'CN=Ada Lovelace,OU=People,DC=corp,DC=example';
const ADMINS = 'CN=Robot Admins,OU=Groups,DC=corp,DC=example';
const NESTED = 'CN=Engineering,OU=Groups,DC=corp,DC=example';

const CONFIG: LdapConfig = {
  id: 'corp',
  type: 'ldap',
  label: 'Corporate',
  flavor: 'ad',
  url: 'ldaps://dc1.corp.example',
  startTls: false,
  ca: undefined,
  bindDn: 'CN=svc,DC=corp,DC=example',
  bindPassword: 'service secret',
  userDn: undefined,
  baseDn: 'DC=corp,DC=example',
  userFilter: '(&(objectClass=user)(sAMAccountName={username}))',
  usernameAttribute: 'sAMAccountName',
  displayNameAttribute: 'displayName',
  groupAttribute: 'memberOf',
  nestedGroups: true,
  groupFilter: undefined,
  groupBaseDn: undefined,
  timeoutMs: 1000,
  roles: { admin: [ADMINS] },
  defaultRole: null,
  sessionHours: 12,
};

// A directory with one user, ada, whose password is "right one"
class FakeDirectory implements LdapClient {
  readonly calls: string[] = [];
  entries = [{ dn: ADA_DN, sAMAccountName: 'Ada', displayName: 'Ada Lovelace', memberOf: [ADMINS] }];
  unreachable = false;

  async startTLS(): Promise<void> {
    this.calls.push('startTLS');
  }

  async bind(dn: string, password?: string): Promise<void> {
    this.calls.push(`bind ${dn}`);
    if (this.unreachable) {
      throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    }
    const valid =
      (dn === CONFIG.bindDn && password === CONFIG.bindPassword) ||
      ((dn === ADA_DN || dn === 'ada@corp.example') && password === 'right one');
    if (!valid) {
      throw Object.assign(new Error('Invalid credentials'), { code: 49 });
    }
  }

  async search(base: string, options: { filter: string }) {
    this.calls.push(`search ${base} ${options.filter}`);
    if (options.filter.includes('1.2.840.113556.1.4.1941')) {
      return { searchEntries: [{ dn: ADMINS }, { dn: NESTED }] };
    }
    if (options.filter.includes('(sAMAccountName=ada)')) {
      return { searchEntries: this.entries };
    }
    return { searchEntries: [] };
  }

  async unbind(): Promise<void> {
    this.calls.push('unbind');
  }
}

function provider(config: Partial<LdapConfig> = {}, directory = new FakeDirectory()) {
  return { directory, ldap: new LdapProvider({ ...CONFIG, ...config }, () => directory) };
}

test('filter and DN values are escaped', () => {
  assert.equal(escapeFilterValue('a*)(uid=*'), 'a\\2a\\29\\28uid=\\2a');
  assert.equal(escapeFilterValue('back\\slash\0'), 'back\\5cslash\\00');
  assert.equal(escapeDnValue('Lovelace, Ada'), 'Lovelace\\, Ada');
  assert.equal(escapeDnValue('#x '), '\\#x\\ ');
});

test('with a service account: search, bind as the user, groups through groups', async () => {
  const { directory, ldap } = provider();
  const profile = await ldap.authenticate('ada', 'right one');
  assert.deepEqual(profile, { username: 'Ada', displayName: 'Ada Lovelace', groups: [ADMINS, NESTED] });
  assert.deepEqual(directory.calls, [
    `bind ${CONFIG.bindDn}`,
    `search DC=corp,DC=example (&(objectClass=user)(sAMAccountName=ada))`,
    `bind ${ADA_DN}`,
    `bind ${CONFIG.bindDn}`,
    `search DC=corp,DC=example (member:1.2.840.113556.1.4.1941:=CN=Ada Lovelace,OU=People,DC=corp,DC=example)`,
    'unbind',
  ]);
});

test('a wrong password, an unknown user, an empty password: refused', async () => {
  const { directory, ldap } = provider();
  await assert.rejects(ldap.authenticate('ada', 'wrong one'), LdapRefused);
  assert.equal(directory.calls.at(-1), 'unbind');
  await assert.rejects(ldap.authenticate('bob', 'right one'), LdapRefused);
  // An empty password would be an anonymous bind, which succeeds
  const before = directory.calls.length;
  await assert.rejects(ldap.authenticate('ada', ''), LdapRefused);
  assert.equal(directory.calls.length, before);
});

test('a filter matching two entries signs no one in', async () => {
  const { directory, ldap } = provider();
  directory.entries = [...directory.entries, { ...directory.entries[0], dn: 'CN=Other,DC=corp,DC=example' }];
  await assert.rejects(ldap.authenticate('ada', 'right one'), /More than one entry/);
});

test('a filter injection is escaped, not run', async () => {
  const { directory, ldap } = provider();
  await assert.rejects(ldap.authenticate('*)(sAMAccountName=ada', 'right one'), LdapRefused);
  assert.ok(directory.calls.some((call) => call.includes('sAMAccountName=\\2a\\29\\28sAMAccountName=ada)')));
});

test('without a service account: bind as userDn, then read their own entry', async () => {
  const { directory, ldap } = provider({ bindDn: undefined, bindPassword: undefined, userDn: '{username}@corp.example', nestedGroups: false });
  const profile = await ldap.authenticate('ada', 'right one');
  assert.deepEqual(profile.groups, [ADMINS]);
  assert.deepEqual(directory.calls.slice(0, 2), ['bind ada@corp.example', 'search DC=corp,DC=example (&(objectClass=user)(sAMAccountName=ada))']);
});

test('without a service account, the entry found must be who signed in', async () => {
  // ada's UPN is another's sAMAccountName: the filter finds the other
  const { directory, ldap } = provider({ bindDn: undefined, bindPassword: undefined, userDn: '{username}@corp.example', nestedGroups: false });
  directory.entries = [{ dn: 'CN=Other,OU=People,DC=corp,DC=example', sAMAccountName: 'ada', displayName: 'Other', memberOf: [ADMINS] }];
  await assert.rejects(ldap.authenticate('ada', 'right one'), LdapRefused);
  assert.ok(directory.calls.includes('bind CN=Other,OU=People,DC=corp,DC=example'));
});

test('without a service account, a userDn that is a DN: that entry is read, not the tree searched', async () => {
  const { directory, ldap } = provider({
    bindDn: undefined,
    bindPassword: undefined,
    userDn: 'CN=Ada Lovelace,OU=People,DC=corp,DC=example',
    nestedGroups: false,
  });
  // Only their own entry is readable to them
  directory.search = async (base: string, options: { filter: string; scope: string }) => {
    directory.calls.push(`search ${options.scope} ${base} ${options.filter}`);
    return { searchEntries: base === ADA_DN && options.scope === 'base' ? directory.entries : [] };
  };
  const profile = await ldap.authenticate('ada', 'right one');
  assert.deepEqual(profile.groups, [ADMINS]);
  assert.deepEqual(directory.calls.slice(0, 2), [`bind ${ADA_DN}`, `search base ${ADA_DN} (objectClass=*)`]);
});

test('StartTLS before anything, and groups found by groupFilter', async () => {
  const { directory, ldap } = provider({
    url: 'ldap://ldap.example',
    startTls: true,
    flavor: 'ldap',
    nestedGroups: true,
    groupFilter: '(&(objectClass=groupOfNames)(member={dn}))',
    groupBaseDn: 'OU=Groups,DC=corp,DC=example',
  });
  assert.equal(ldap.plaintext, false);
  await ldap.authenticate('ada', 'right one');
  assert.equal(directory.calls[0], 'startTLS');
  // Not AD: no LDAP_MATCHING_RULE_IN_CHAIN
  assert.ok(!directory.calls.some((call) => call.includes('1.2.840.113556.1.4.1941')));
  assert.ok(directory.calls.includes(`search OU=Groups,DC=corp,DC=example (&(objectClass=groupOfNames)(member=${ADA_DN}))`));
});

test('an unreachable directory is not a wrong password', async () => {
  const { directory, ldap } = provider();
  directory.unreachable = true;
  await assert.rejects(ldap.authenticate('ada', 'right one'), (e: Error) => !(e instanceof LdapRefused) && /ECONNREFUSED/.test(e.message));
  assert.equal(provider({ url: 'ldap://dc1' }).ldap.plaintext, true);
});
