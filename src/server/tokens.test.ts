import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { hashToken, TokenStore } from './tokens.ts';

async function withStore(run: (store: TokenStore, file: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-tokens-'));
  const file = path.join(dir, 'auth', 'tokens.json');
  const store = new TokenStore(file);
  try {
    await store.load();
    await run(store, file);
  } finally {
    // Again if a last save lands meanwhile
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
}

test('tokens are kept as their SHA-256 only, in a file only the server reads', async () => {
  await withStore(async (store, file) => {
    const made = await store.add('Hub-Ops', 'admin');
    assert.equal(made.info.name, 'hub-ops');
    const text = await readFile(file, 'utf8');
    assert.ok(!text.includes(made.token));
    assert.ok(text.includes(hashToken(made.token)));
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.equal((await store.verify(made.token))?.name, 'hub-ops');
    assert.equal(await store.verify(`${made.token}x`), null);
    assert.equal(await store.verify(''), null);
  });
});

test('a fleet’s token is given, long enough, once', async () => {
  await withStore(async (store) => {
    const fleet = 'a-fleet-wide-token-of-forty-characters--';
    await store.add('fleet', 'operator', `${fleet}\n`);
    assert.equal((await store.verify(fleet))?.role, 'operator');
    await assert.rejects(store.add('again', 'operator', fleet), /given already/);
    await assert.rejects(store.add('short', 'operator', 'tooshort'), /32 to 256/);
    await assert.rejects(store.add('bad name', 'operator'), /name/);
    await assert.rejects(store.add('fleet', 'operator'), /exists already/);
    await assert.rejects(store.add('role', 'root'), /role/);
  });
});

test('changes by another process are read, and told', async () => {
  await withStore(async (store, file) => {
    const made = await store.add('hub', 'admin');
    const other = new TokenStore(file);
    await other.load();
    const changed: string[] = [];
    store.on('changed', (id) => changed.push(id));
    await other.setRole('hub', 'viewer');
    await store.reload();
    // At most once a second: forced by the wait
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await store.reload();
    assert.equal(store.get(made.info.id)?.role, 'viewer');
    assert.deepEqual(changed, [made.info.id]);
    assert.equal(await other.remove('hub'), true);
    assert.equal(await other.remove('hub'), false);
    // A malformed record is left out
    await writeFile(file, JSON.stringify({ version: 1, tokens: [{ id: 'x', name: 'x', hash: 'nope', role: 'admin' }] }));
    await new Promise((resolve) => setTimeout(resolve, 1100));
    await store.reload();
    assert.equal(store.isEmpty(), true);
  });
});

test('a token made or removed by another process is reached, or refused, by its hash', async () => {
  await withStore(async (store, file) => {
    const other = new TokenStore(file);
    await other.load();
    const made = await other.add('cli', 'operator');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal((await store.verify(made.token))?.name, 'cli');
    // Its use noted, not told as a change of what it may do
    const changed: string[] = [];
    store.on('changed', (id) => changed.push(id));
    await store.verify(made.token);
    await store.flush();
    assert.notEqual(store.get(made.info.id)?.lastUsed, null);
    assert.deepEqual(changed, []);
    await other.remove('cli');
    await new Promise((resolve) => setTimeout(resolve, 1100));
    assert.equal(await store.verify(made.token), null);
  });
});
