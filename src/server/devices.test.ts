import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { CODE_MS, DeviceStore, IDLE_DAYS, isDeviceKey, PairingCodes } from './devices.ts';

const ADA = { username: 'ada', passwordChanged: '2026-01-01T00:00:00.000Z' };
const always = () => true;

async function withStore(run: (store: DeviceStore, file: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-devices-'));
  const file = path.join(dir, 'devices.json');
  const store = new DeviceStore(file);
  try {
    await store.load();
    await run(store, file);
    await store.flush();
  } finally {
    // Again if a last save lands meanwhile
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 20 });
  }
}

// The file as it would be some days later
async function age(file: string, days: number): Promise<DeviceStore> {
  const data = JSON.parse(await readFile(file, 'utf8')) as { devices: { lastUsed: string }[] };
  for (const device of data.devices) {
    device.lastUsed = new Date(Date.parse(device.lastUsed) - days * 24 * 3600_000).toISOString();
  }
  await writeFile(file, JSON.stringify(data));
  const store = new DeviceStore(file);
  await store.load();
  return store;
}

test('a key not used for months ends, one used in between does not', async () => {
  await withStore(async (store, file) => {
    const { key, info } = await store.add('Phone', ADA, always);
    assert.ok(isDeviceKey(key));
    assert.equal((await store.verify(key))?.id, info.id);
    const later = await age(file, IDLE_DAYS - 1);
    assert.equal((await later.verify(key))?.id, info.id);
    await later.flush();
    // Counted again from that use
    const muchLater = await age(file, IDLE_DAYS - 1);
    assert.equal((await muchLater.verify(key))?.id, info.id);
    await muchLater.flush();
    const tooLate = await age(file, IDLE_DAYS + 1);
    assert.equal(await tooLate.verify(key), null);
    assert.deepEqual(tooLate.list(null), []);
  });
});

test('phones no longer anyone’s make room for new ones, and a user has only so many', async () => {
  await withStore(async (store) => {
    const removed: string[] = [];
    store.on('removed', (id) => removed.push(id));
    const { info } = await store.add('Old', ADA, always);
    await store.add('New', ADA, (device) => device.id !== info.id);
    assert.deepEqual(removed, [info.id]);
    for (let i = 1; i < 50; i++) {
      await store.add(`Phone ${i}`, ADA, always);
    }
    await assert.rejects(store.add('One more', ADA, always), /50 phones already/);
    await store.add('Another’s', { ...ADA, username: 'bob' }, always);
    await assert.rejects(store.add('x'.repeat(65), { ...ADA, username: 'bob' }, always), /1 to 64/);
  });
});

test('a key removed is none at once, before the file says so', async () => {
  await withStore(async (store) => {
    const { key, info } = await store.add('Phone', ADA, always);
    const removal = store.remove(info.id);
    assert.equal(store.get(info.id), undefined);
    assert.equal(await store.verify(key), null);
    assert.deepEqual(store.list(null), []);
    assert.equal(await removal, true);
    assert.equal(await store.remove(info.id), false);
  });
});

test('a code is used once, within its time, the last one shown to its user', () => {
  const codes = new PairingCodes();
  const code = codes.add(ADA, 1000);
  assert.equal(codes.take('another', 2000), null);
  assert.equal(codes.take(code, 2000)?.username, 'ada');
  assert.equal(codes.take(code, 2000), null);
  const late = codes.add(ADA, 1000);
  assert.equal(codes.take(late, 1000 + CODE_MS), null);
  const first = codes.add(ADA, 1000);
  const bobs = codes.add({ ...ADA, username: 'bob' }, 1000);
  const second = codes.add(ADA, 1000);
  assert.equal(codes.take(first, 1000), null);
  assert.equal(codes.take(second, 1000)?.username, 'ada');
  assert.equal(codes.take(bobs, 1000)?.username, 'bob');
});
