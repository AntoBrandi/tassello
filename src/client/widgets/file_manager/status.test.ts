import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { FsDetails, FsEntry, FsListing } from '../../../shared/file_manager.ts';
import { areTogether, entryFacts, openLabel, severalFacts } from './details.ts';
import { largestFiles, largestInside, sizeByType } from './overview.ts';
import { initialState, reduce, type TextTab } from './session.ts';
import { banners, caretText, folderStatus, spaceLeft, textStatus, uploadStatus } from './status.ts';

const entry = (name: string, more: Partial<FsEntry> = {}): FsEntry => ({
  name,
  kind: 'file',
  link: null,
  size: 1500,
  modified: 0,
  mode: 0o644,
  owner: 'robot',
  group: 'robot',
  readable: true,
  writable: true,
  bag: false,
  ...more,
});

const listing: FsListing = {
  path: '/home/robot',
  parent: '/home',
  entries: [entry('a.txt'), entry('.hidden'), entry('maps', { kind: 'dir', size: 4096 })],
  truncated: 0,
  writable: true,
  version: '1',
  space: { mount: '/', total: 100e9, free: 3e9 },
};

const shown = { path: listing.path, listing, error: null, offline: false, shown: 2, showHidden: false, selected: 0, entries: [] };

function opened(text: string): TextTab {
  let state = reduce(initialState('/home/robot'), { type: 'open', path: '/home/robot/a.txt', kind: 'text' });
  state = reduce(state, { type: 'read', id: 1, file: { path: '/home/robot/a.txt', text, version: 'v1', stamp: 's1', readOnly: null } });
  return state.tabs[0] as TextTab;
}

test('what is said of the folder shown', () => {
  assert.equal(folderStatus(shown).text, '2 items, 1 hidden');
  assert.equal(folderStatus({ ...shown, showHidden: true, shown: 3 }).text, '3 items');
  assert.equal(folderStatus({ ...shown, selected: 2, entries: [listing.entries[0], listing.entries[2]] }).text, '2 items, 1 hidden · 2 selected, 1.5 kB');
  assert.equal(folderStatus({ ...shown, listing: { ...listing, writable: false } }).text, '2 items, 1 hidden · read-only');
  assert.equal(folderStatus({ ...shown, listing: null, offline: true }).text, 'Cannot reach the robot');
  assert.deepEqual(folderStatus({ ...shown, error: 'No folder /x' }), { text: 'No folder /x', tone: 'error' });
  assert.deepEqual(spaceLeft(listing), { text: '3.0 GB free', title: '3.0 GB free of 100 GB on /', tone: 'full' });
  assert.equal(spaceLeft(null), null);
});

test('what is said of a file, and of an upload', () => {
  const tab = opened('a\nbc');
  assert.equal(textStatus(tab, false).text, 'a.txt · saved');
  assert.equal(textStatus(tab, false, false).text, 'Saved');
  assert.equal(textStatus({ ...tab, text: 'x' }, false, false).text, 'Changed');
  assert.equal(textStatus({ ...tab, text: 'x' }, true).text, 'Saving a.txt…');
  assert.equal(textStatus({ ...tab, readOnly: 'Not yours' }, false).text, 'a.txt · read-only: Not yours');
  assert.equal(caretText({ text: 'a\nbc', selection: { start: 2, end: 3 } }), 'Ln 2, Col 2 (1 selected)');
  assert.equal(uploadStatus({ name: 'b.pgm', index: 1, count: 3, sent: 25, total: 100, abort: () => {} }).text, 'Uploading b.pgm (2 of 3) · 25%');
});

test('what is wrong is said above, with what can be done', () => {
  const tab = opened('a');
  assert.deepEqual(banners({ tab: null, listing, offline: false }), []);
  assert.deepEqual(banners({ tab: null, listing: { ...listing, truncated: 1200 }, offline: true }).map(({ tone }) => tone), ['error', 'warning']);
  // Not of the folder, which is not shown
  assert.deepEqual(banners({ tab, listing: { ...listing, truncated: 1200 }, offline: false }), []);
  const [changed] = banners({ tab: { ...tab, external: { text: 'b', version: 'v2', stamp: 's2' } }, listing, offline: false });
  assert.deepEqual(changed.actions?.map(({ label, does }) => [label, does.type]), [
    ['Load it', 'reload'],
    ['Keep mine', 'keep'],
  ]);
});

test('the details of an entry, and of several', () => {
  const details: FsDetails = {
    ...entry('a.txt', { link: '../b.txt' }),
    path: '/home/robot/a.txt',
    realPath: '/home/robot/b.txt',
    created: null,
    accessed: 0,
    changed: 0,
    inode: 1,
    links: 1,
    items: null,
    hidden: null,
    space: listing.space,
  };
  const facts = Object.fromEntries(entryFacts(details, '/home/robot', 120_000).map(({ name, value, note }) => [name, value + (note ?? '')]));
  assert.deepEqual(facts, {
    Where: '~',
    Size: `1.5 kB (${(1500).toLocaleString()} bytes)`,
    Modified: '2 minutes ago',
    Owner: 'robot, group robot',
    Mode: 'lrw-r--r-- 644',
    'Links to': '../b.txt',
    'Is at': '~/b.txt',
    Disk: '3.0 GB free of 100 GB on /',
  });
  const entries = new Map(listing.entries.map((each) => [`/home/robot/${each.name}`, each]));
  const several = severalFacts(['/home/robot/a.txt', '/home/robot/maps'], entries, '/home/robot');
  assert.equal(several.where, 'In ~');
  assert.deepEqual(several.facts.map(({ value, note = '' }) => value + note), ['1', '1', '1.5 kB of the files']);
  assert.ok(!areTogether(['/a/b', '/a/c/d']));
  assert.equal(openLabel(entry('map.pgm'), 'Details'), 'View');
  assert.equal(openLabel(entry('a.bin'), 'Details'), 'Details');
});

test('what takes a folder’s space', () => {
  const analysis = {
    path: '/data',
    size: 1000,
    disk: 4096,
    files: 3,
    folders: 1,
    links: 0,
    children: [
      { name: 'bags', kind: 'dir' as const, size: 800, files: 2 },
      { name: 'a.txt', kind: 'file' as const, size: 200, files: 1 },
      { name: 'empty', kind: 'dir' as const, size: 0, files: 0 },
    ],
    types: [{ type: '.mcap', files: 2, size: 800 }, { type: '', files: 1, size: 200 }],
    largest: [{ path: 'bags/run/a.mcap', size: 800 }, { path: 'a.txt', size: 200 }],
    recent: [],
    partial: null,
    unreadable: 0,
    mounts: 0,
    elapsedMs: 1,
  };
  assert.deepEqual(largestInside(analysis).map(({ label, share, note, path }) => [label, share, note, path]), [
    ['bags/', 1, '80% · 2 files', '/data/bags'],
    ['a.txt', 0.25, '20%', '/data/a.txt'],
  ]);
  assert.deepEqual(sizeByType(analysis).map(({ label }) => label), ['mcap', 'No extension']);
  assert.deepEqual(largestFiles(analysis).map(({ path, name, where }) => [path, name, where]), [
    ['/data/bags/run/a.mcap', 'a.mcap', 'bags/run'],
    ['/data/a.txt', 'a.txt', ''],
  ]);
});
