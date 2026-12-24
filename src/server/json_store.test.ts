import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { JsonStore } from './json_store.ts';

interface Item {
  id: string;
  n: number;
}

function storeIn(dir: string): JsonStore<Item> {
  return new JsonStore<Item>({
    file: path.join(dir, 'sub', 'items.json'),
    field: 'items',
    read: (value) => {
      const item = value as Partial<Item> | null;
      return item && typeof item.id === 'string' && typeof item.n === 'number' ? { id: item.id, n: item.n } : null;
    },
    key: (item) => item.id,
  });
}

async function until(check: () => boolean, what: string): Promise<void> {
  for (let i = 0; i < 100 && !check(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.ok(check(), what);
}

async function withDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-store-'));
  try {
    await run(dir);
  } finally {
    // Again if a last save lands meanwhile
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
}

test('a store writes its records for the server’s user only, telling what changed', async () => {
  await withDir(async (dir) => {
    const store = storeIn(dir);
    await store.load();
    const changed: string[] = [];
    store.on('changed', (key) => changed.push(key));
    await store.change((items) => {
      items.set('a', { id: 'a', n: 1 });
      items.set('b', { id: 'b', n: 1 });
    });
    await store.change((items) => items.set('a', { id: 'a', n: 1 }));
    await store.change((items) => items.set('b', { id: 'b', n: 2 }), { silent: true });
    assert.deepEqual(changed, ['a', 'b']);
    assert.equal((await stat(store.file)).mode & 0o777, 0o600);
    assert.deepEqual(JSON.parse(await readFile(store.file, 'utf8')), {
      version: 1,
      items: [
        { id: 'a', n: 1 },
        { id: 'b', n: 2 },
      ],
    });
  });
});

test('a watched store reads what another process wrote, and tells a broken file once', async () => {
  await withDir(async (dir) => {
    const store = storeIn(dir);
    await store.load();
    const changed: string[] = [];
    store.on('changed', (key) => changed.push(key));
    const errors: unknown[] = [];
    const stop = store.watch(50, (e) => errors.push(e));
    try {
      // Another process: the command line
      await storeIn(dir).change((items) => items.set('c', { id: 'c', n: 3 }));
      await until(() => changed.includes('c'), 'the change read');
      assert.deepEqual(store.get('c'), { id: 'c', n: 3 });
      // Whole at once, as the command line writes
      await writeFile(`${store.file}.new`, '{ not json');
      await rename(`${store.file}.new`, store.file);
      await until(() => errors.length > 0, 'the broken file told');
      await new Promise((resolve) => setTimeout(resolve, 1200));
      assert.equal(errors.length, 1);
      // The records read last are kept
      assert.deepEqual(store.get('c'), { id: 'c', n: 3 });
    } finally {
      stop();
    }
  });
});
