import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { codeMatches, expectedFiles, matchMessageCode, missingCodeHint, missingPackages } from './message_code.ts';

test('the files rclnodejs makes of a package’s interfaces, from its ament index entry', () => {
  const index = ['action/Dock.action', 'action/Dock.idl', 'msg/State.msg', 'msg/State.idl', 'msg-common/Extra.msg', 'srv/Set.srv', ''].join('\n');
  assert.deepEqual(expectedFiles('dock_msgs', index), [
    'dock_msgs__action__Dock.js',
    'dock_msgs__msg__State.js',
    'dock_msgs__msg__Extra.js',
    'dock_msgs__srv__Set.js',
  ]);
  assert.deepEqual(expectedFiles('dock_msgs', index, (name) => name === 'State'), [
    'dock_msgs__action__Dock.js',
    'dock_msgs__msg__Extra.js',
    'dock_msgs__srv__Set.js',
  ]);
});

async function prefix(root: string, name: string, packages: Record<string, string[]>): Promise<string> {
  const dir = path.join(root, name);
  const index = path.join(dir, 'share', 'ament_index', 'resource_index', 'rosidl_interfaces');
  await fs.mkdir(index, { recursive: true });
  for (const [pkg, files] of Object.entries(packages)) {
    await fs.writeFile(path.join(index, pkg), files.join('\n') + '\n');
  }
  return dir;
}

test('the packages sourced whose code is missing, or misses interfaces', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tassello-test-'));
  try {
    const ros = await prefix(root, 'ros', { std_msgs: ['msg/String.msg'], old_msgs: ['msg/A.msg'] });
    // A robot's own, over ROS's: its old_msgs has a new interface
    const robot = await prefix(root, 'robot', { dock_msgs: ['action/Dock.action'], old_msgs: ['msg/A.msg', 'msg/B.msg'] });
    const generated = path.join(root, 'generated');
    await fs.mkdir(path.join(generated, 'std_msgs'), { recursive: true });
    await fs.writeFile(path.join(generated, 'std_msgs', 'std_msgs__msg__String.js'), '');
    await fs.mkdir(path.join(generated, 'old_msgs'));
    await fs.writeFile(path.join(generated, 'old_msgs', 'old_msgs__msg__A.js'), '');

    assert.deepEqual(await missingPackages([robot, ros, path.join(root, 'none')], generated), [
      { name: 'dock_msgs', prefix: robot },
      { name: 'old_msgs', prefix: robot },
    ]);
    // ROS's own old_msgs alone is complete
    assert.deepEqual(await missingPackages([ros], generated), []);
    // rclnodejs's blocklist: never made
    assert.deepEqual(await missingPackages([robot], generated, [{ pkgName: 'dock_.*' }, { pkgName: 'old_msgs', interfaceName: 'B' }]), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('the code of another ROS distribution is made again, once', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tassello-test-'));
  try {
    const generated = path.join(root, 'generated');
    const probe = path.join(generated, 'std_msgs', 'std_msgs__msg__UInt8.js');
    let made = 0;
    // As rclnodejs's generator: everything there is deleted first
    const make = (code: string) => async () => {
      made++;
      await fs.rm(generated, { recursive: true, force: true });
      await fs.mkdir(path.dirname(probe), { recursive: true });
      await fs.writeFile(probe, code);
    };
    const quiet = { info: () => {} };

    // As installed: told by its layout only, if at all
    await make('capacity')();
    assert.equal(await codeMatches(generated, 'humble'), null);
    assert.equal(await codeMatches(generated, 'lyrical'), false);
    await make('is_rosidl_buffer')();
    assert.equal(await codeMatches(generated, 'lyrical'), null);
    assert.equal(await codeMatches(generated, 'jazzy'), false);

    made = 0;
    await matchMessageCode('humble', quiet, root, make('capacity'));
    await matchMessageCode('humble', quiet, root, make('capacity'));
    assert.equal(made, 1);
    assert.equal(await codeMatches(generated, 'humble'), true);
    // Of the same layout, but not of the same messages
    assert.equal(await codeMatches(generated, 'jazzy'), false);
    await matchMessageCode('jazzy', quiet, root, make('capacity'));
    await matchMessageCode('lyrical', quiet, root, make('is_rosidl_buffer'));
    assert.equal(made, 3);
    assert.equal(await codeMatches(generated, 'lyrical'), true);

    // One that failed does not count as made
    const fail = () => Promise.reject(new Error('disk full'));
    await assert.rejects(matchMessageCode('humble', quiet, root, fail), /for ROS 2 humble \(disk full\): run npx generate-ros-messages/);
    assert.equal(await codeMatches(generated, 'humble'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('code that cannot be made again: refused if another distribution’s', { skip: process.getuid?.() === 0 && 'root writes anything' }, async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tassello-test-'));
  const generated = path.join(root, 'generated');
  try {
    await fs.mkdir(path.join(generated, 'std_msgs'), { recursive: true });
    await fs.writeFile(path.join(generated, 'std_msgs', 'std_msgs__msg__UInt8.js'), 'capacity');
    await fs.chmod(generated, 0o555);
    const said: string[] = [];
    const logger = { info: (message: string) => said.push(message) };
    const make = () => Promise.reject(new Error('not to be called'));
    await assert.rejects(matchMessageCode('lyrical', logger, root, make), /another ROS 2 distribution than lyrical, and would crash: run npx/);
    await matchMessageCode('humble', logger, root, make);
    assert.match(said.join(), /if not humble, run npx generate-ros-messages/);
  } finally {
    await fs.chmod(generated, 0o755);
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('what to do when rclnodejs has no code of an interface', () => {
  assert.match(
    missingCodeHint('The message required does not exist: dock_msgs, action, Dock_FeedbackMessage at /x/generated/'),
    /restart it with their workspace sourced, or run npx generate-ros-messages in /,
  );
  assert.equal(missingCodeHint('Something else'), 'Something else');
});
