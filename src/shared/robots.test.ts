import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  panelUses,
  resolveSelection,
  resolveTarget,
  ownDomainTarget,
  sanitizeSelection,
  scopedKey,
  selectionIncludes,
  selectionLabel,
  targetKey,
  type RobotInfo,
} from './robots.ts';

const robots: RobotInfo[] = [
  { id: 'tb1', name: 'TB 1', tags: ['amr', 'lab'], minRole: 'viewer' },
  { id: 'tb2', name: 'TB 2', tags: ['amr'], minRole: 'viewer' },
  { id: 'arm', name: 'Arm', tags: ['lab'], minRole: 'operator' },
];
const local: RobotInfo = { id: 'local', name: 'This server', tags: [], minRole: 'viewer' };

test('a selection resolves to its robots, in its order, each once', () => {
  const ids = (selection: string[]) => resolveSelection(selection, robots, local).map((r) => r.id);
  assert.deepEqual(ids(['*']), ['tb1', 'tb2', 'arm']);
  assert.deepEqual(ids(['arm', '#amr']), ['arm', 'tb1', 'tb2']);
  assert.deepEqual(ids(['#lab', 'tb1']), ['tb1', 'arm']);
  // This server only when named; robots the hub does not have, never
  assert.deepEqual(ids(['local', '*', 'tb9']), ['local', 'tb1', 'tb2', 'arm']);
  assert.deepEqual(resolveSelection(['local'], robots).length, 0);
  assert.equal(selectionIncludes(['#amr'], 'tb2', robots), true);
  assert.equal(selectionIncludes(['#amr'], 'arm', robots), false);
  assert.equal(selectionIncludes(['*'], 'local', robots), false);
  assert.equal(selectionIncludes(['*'], 'tb9', robots), false);
  assert.equal(selectionLabel(['*', '#lab', 'tb2', 'local'], robots), 'All robots, #lab, TB 2, This server');
});

test('selections are checked', () => {
  assert.deepEqual(sanitizeSelection(['*', '#amr', 'tb1', 'tb1']), ['*', '#amr', 'tb1']);
  for (const bad of ['tb1', [3], ['#'], ['#A'], ['TB1'], ['../x'], new Array(101).fill('tb1')]) {
    assert.equal(sanitizeSelection(bad), null);
  }
});

test('a widget reaches its panel’s robot and domain, or its own', () => {
  const panel = { robot: 'tb1', domainId: 42 };
  assert.deepEqual(resolveTarget(panel, null, null, robots), { kind: 'target', target: { robot: 'tb1', domainId: 42 } });
  // Its own domain on the panel's robot: a bag replayed next to the robot live
  assert.deepEqual(resolveTarget(panel, null, { domainId: 3 }, robots), {
    kind: 'target',
    target: { robot: 'tb1', domainId: 3 },
  });
  // Another robot: that robot's own domain, unless it names one
  assert.deepEqual(resolveTarget(panel, null, { robot: 'tb2' }, robots), {
    kind: 'target',
    target: { robot: 'tb2', domainId: null },
  });
  assert.deepEqual(resolveTarget(panel, null, { robot: 'local', domainId: 7 }, robots), {
    kind: 'target',
    target: { robot: 'local', domainId: 7 },
  });
  // A panel without a robot: this server's
  assert.deepEqual(resolveTarget({}, null, null, []), { kind: 'target', target: { robot: 'local', domainId: null } });
  assert.equal(targetKey({ robot: 'tb1', domainId: null }), 'tb1@');
  assert.equal(targetKey({ robot: 'tb1', domainId: 42 }), 'tb1@42');
});

test('a robot the hub does not have is never replaced by another', () => {
  const missing = resolveTarget({ robot: 'tb9' }, null, null, robots);
  assert.equal(missing.kind, 'unknown');
  assert.equal(resolveTarget({}, null, { robot: 'tb9' }, robots).kind, 'unknown');
  // Not a hub: no robot is known
  const notHub = resolveTarget({ robot: 'tb1' }, null, null, []);
  assert.equal(notHub.kind, 'unknown');
  assert.match(notHub.kind === 'unknown' ? notHub.reason : '', /reaches no robots/);
});

test('a panel’s robot is chosen when viewing, among its picker’s', () => {
  const panel = { robotPicker: ['#amr'], domainId: 9 };
  assert.deepEqual(resolveTarget(panel, null, null, robots), { kind: 'unpicked', among: ['#amr'] });
  assert.deepEqual(resolveTarget(panel, 'tb2', null, robots), { kind: 'target', target: { robot: 'tb2', domainId: 9 } });
  // Its first choice, until another is picked
  assert.deepEqual(resolveTarget({ ...panel, robot: 'tb1' }, null, null, robots), {
    kind: 'target',
    target: { robot: 'tb1', domainId: 9 },
  });
  // Not one it offers: not shown instead of another
  const other = resolveTarget(panel, 'arm', null, robots);
  assert.equal(other.kind, 'unknown');
  assert.match(other.kind === 'unknown' ? other.reason : '', /not one of this panel’s robots/);
  // A widget of its own robot stays on it
  assert.deepEqual(resolveTarget(panel, 'tb2', { robot: 'arm' }, robots), {
    kind: 'target',
    target: { robot: 'arm', domainId: null },
  });
});

test('a panel uses its own target and those of its widgets', () => {
  assert.deepEqual(
    panelUses({
      robot: 'tb1',
      domainId: 42,
      widgets: [{}, { domainId: 3 }, { robot: 'tb2' }],
      statusBar: [{ robot: 'local', domainId: 1 }],
    }),
    [
      { robot: 'tb1', domainId: 42 },
      { robot: 'tb1', domainId: 3 },
      { robot: 'tb2', domainId: null },
      { robot: 'local', domainId: 1 },
    ],
  );
  assert.deepEqual(panelUses({ robotPicker: ['*'], widgets: [{ domainId: 5 }] }), [
    { among: ['*'], domainId: null },
    { among: ['*'], domainId: 5 },
  ]);
});

test('what a widget keeps is apart for each robot, or each robot and domain', () => {
  const here = { robot: 'local', domainId: null };
  assert.equal(scopedKey('p/w', here, 'robot'), 'p/w');
  assert.equal(scopedKey('p/w', here, 'target'), 'p/w');
  assert.equal(scopedKey('p/w', { robot: 'local', domainId: 3 }, 'robot'), 'p/w');
  assert.equal(scopedKey('p/w', { robot: 'local', domainId: 3 }, 'target'), 'p/w@local:3');
  assert.equal(scopedKey('p/w', { robot: 'tb1', domainId: null }, 'target'), 'p/w@tb1');
  assert.equal(scopedKey('p/w', { robot: 'tb1', domainId: 3 }, 'robot'), 'p/w@tb1');
  assert.equal(scopedKey('p/w', { robot: 'tb1', domainId: 3 }, 'target'), 'p/w@tb1:3');
});

test('a target on its robot’s own domain, named or not, is one', () => {
  assert.deepEqual(ownDomainTarget({ robot: 'local', domainId: 5 }, 5), { robot: 'local', domainId: null });
  assert.deepEqual(ownDomainTarget({ robot: 'tb1', domainId: 5 }, 3), { robot: 'tb1', domainId: 5 });
  assert.deepEqual(ownDomainTarget({ robot: 'tb1', domainId: 5 }, null), { robot: 'tb1', domainId: 5 });
  assert.deepEqual(ownDomainTarget({ robot: 'tb1', domainId: null }, 5), { robot: 'tb1', domainId: null });
});
