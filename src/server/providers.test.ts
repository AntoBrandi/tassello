import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { loadProviders, normalizeGroup, resolveRole, type LdapConfig, type OidcConfig } from './providers.ts';

async function withConfig(content: unknown, run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-providers-'));
  try {
    if (content !== undefined) {
      await writeFile(path.join(dir, 'providers.json'), typeof content === 'string' ? content : JSON.stringify(content));
    }
    await run(dir);
  } finally {
    await rm(dir, { recursive: true });
  }
}

const AD = {
  id: 'corp',
  type: 'ldap',
  label: 'Corporate account',
  flavor: 'ad',
  url: 'ldaps://dc1.corp.example',
  baseDn: 'DC=corp,DC=example',
  bindDn: 'CN=svc,DC=corp,DC=example',
  bindPassword: 'service secret',
  roles: { admin: ['CN=Robot Admins,OU=Groups,DC=corp,DC=example'] },
  defaultRole: 'viewer',
};

const OIDC = {
  id: 'entra',
  type: 'oidc',
  issuer: 'https://login.example/tenant/v2.0/',
  clientId: 'client',
  redirectUri: 'https://robot.example/api/auth/oidc/entra/callback',
  roles: { operator: ['Robot.Operator'] },
};

test('no providers.json: no providers', async () => {
  await withConfig(undefined, async (dir) => assert.deepEqual(await loadProviders(dir), []));
});

test('an Active Directory gets its defaults, an OIDC provider its own', async () => {
  await withConfig({ providers: [AD, OIDC] }, async (dir) => {
    const [ldap, oidc] = (await loadProviders(dir)) as [LdapConfig, OidcConfig];
    assert.equal(ldap.usernameAttribute, 'sAMAccountName');
    assert.equal(ldap.groupAttribute, 'memberOf');
    assert.equal(ldap.nestedGroups, true);
    assert.match(ldap.userFilter, /sAMAccountName=\{username\}/);
    assert.equal(ldap.sessionHours, 12);
    assert.equal(ldap.timeoutMs, 10_000);
    // The trailing slash goes: the issuer is compared exactly
    assert.equal(oidc.issuer, 'https://login.example/tenant/v2.0');
    assert.equal(oidc.label, 'entra');
    assert.deepEqual(oidc.scopes, ['openid', 'profile', 'email']);
    assert.equal(oidc.usernameClaim, 'preferred_username');
    assert.equal(oidc.groupsClaim, 'groups');
    // Back to the dashboard after signing out there too
    assert.equal(oidc.signOutAtProvider, true);
    assert.equal(oidc.postLogoutRedirectUri, 'https://robot.example/');
    assert.equal(oidc.defaultRole, null);
  });
});

test('secrets from a file or the environment', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-providers-'));
  try {
    await writeFile(path.join(dir, 'secret'), 'from the file\nignored\n');
    process.env.TASSELLO_TEST_SECRET = 'from the environment';
    const { bindPassword: _, ...ad } = AD;
    await writeFile(
      path.join(dir, 'providers.json'),
      JSON.stringify({
        providers: [
          { ...ad, bindPasswordFile: 'secret' },
          { ...OIDC, clientSecretEnv: 'TASSELLO_TEST_SECRET' },
        ],
      }),
    );
    const [ldap, oidc] = (await loadProviders(dir)) as [LdapConfig, OidcConfig];
    assert.equal(ldap.bindPassword, 'from the file');
    assert.equal(oidc.clientSecret, 'from the environment');
  } finally {
    delete process.env.TASSELLO_TEST_SECRET;
    await rm(dir, { recursive: true });
  }
});

test('a wrong providers.json says what is wrong, and where', async () => {
  const cases: [unknown, RegExp][] = [
    ['{', /providers\.json/],
    [{}, /expected \{"providers"/],
    [{ providers: [{ ...AD, type: 'saml' }] }, /"type" must be/],
    [{ providers: [{ ...AD, id: 'local' }] }, /not local, none or hub/],
    [{ providers: [{ ...AD, id: 'hub' }] }, /not local, none or hub/],
    [{ providers: [{ ...AD, id: 'Corp Dir' }] }, /"id"/],
    [{ providers: [AD, AD] }, /another provider has the id "corp"/],
    [{ providers: [{ ...AD, url: 'https://dc1' }] }, /"url" must be ldaps/],
    [{ providers: [{ ...AD, url: 'ldaps://dc1', startTls: true }] }, /ldaps:\/\/ is TLS already/],
    [{ providers: [{ ...AD, bindPassword: undefined }] }, /needs bindPassword/],
    [{ providers: [{ ...AD, bindDn: undefined, bindPassword: undefined }] }, /"bindDn".*or "userDn"/],
    [{ providers: [{ ...AD, userFilter: '(uid=ada)' }] }, /must contain \{username\}/],
    [{ providers: [{ ...AD, bindPasswordEnv: 'X' }] }, /give one of bindPassword, bindPasswordEnv/],
    [{ providers: [{ ...AD, bindPassword: undefined, bindPasswordEnv: 'TASSELLO_UNSET' }] }, /TASSELLO_UNSET .* not set/],
    [{ providers: [{ ...AD, roles: { root: ['x'] } }] }, /not a role/],
    [{ providers: [{ ...AD, roles: {}, defaultRole: null }] }, /nobody could sign in/],
    [{ providers: [{ ...AD, defaultRole: 'owner' }] }, /"defaultRole"/],
    [{ providers: [{ ...OIDC, issuer: 'http://idp.example' }] }, /"issuer" must be https/],
    [{ providers: [{ ...OIDC, redirectUri: 'https://robot.example/back' }] }, /must end with \/api\/auth\/oidc\/entra\/callback/],
    [{ providers: [{ ...OIDC, scopes: ['profile'] }] }, /"openid"/],
  ];
  for (const [content, error] of cases) {
    await withConfig(content, async (dir) => {
      await assert.rejects(loadProviders(dir), error, JSON.stringify(content));
    });
  }
});

test('http:// on localhost, for an identity provider on the robot', async () => {
  await withConfig(
    {
      providers: [
        { ...OIDC, issuer: 'http://localhost:8180/realms/robots', redirectUri: 'http://localhost:8080/api/auth/oidc/entra/callback' },
      ],
    },
    async (dir) => assert.equal((await loadProviders(dir)).length, 1),
  );
});

test('the highest role a group gives, else the default one', () => {
  const config = {
    roles: {
      admin: ['CN=Robot Admins, OU=Groups, DC=corp, DC=example'],
      operator: ['cn=robot operators,ou=groups,dc=corp,dc=example', 'Robot.Operator'],
    },
    defaultRole: null,
  };
  assert.equal(resolveRole(config, []), null);
  assert.equal(resolveRole(config, ['CN=Everyone,DC=corp,DC=example']), null);
  // Case and spaces around the commas do not matter
  assert.equal(resolveRole(config, ['CN=Robot Operators,OU=Groups,DC=corp,DC=example']), 'operator');
  assert.equal(resolveRole(config, ['robot.operator']), 'operator');
  assert.equal(
    resolveRole(config, ['cn=robot operators,ou=groups,dc=corp,dc=example', 'cn=robot admins,ou=groups,dc=corp,dc=example']),
    'admin',
  );
  assert.equal(resolveRole({ ...config, defaultRole: 'viewer' }, ['CN=Everyone']), 'viewer');
  // A group's name is not its DN
  assert.equal(resolveRole(config, ['Robot Admins']), null);
});

test('groups compared without case or spaces around separators', () => {
  assert.equal(normalizeGroup(' CN=A B , DC=x '), 'cn=a b,dc=x');
});
