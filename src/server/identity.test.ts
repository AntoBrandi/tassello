import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { ROBOT_ID_PATTERN, robotNameProblem } from '../shared/mobile.ts';
import { robotId } from './identity.ts';

const MACHINE = '0123456789abcdef0123456789abcdef';

async function withDir(run: (dir: string, machineFile: string, warnings: string[], id: () => Promise<string>) => Promise<void>): Promise<void> {
  const root = await mkdtemp(path.join(tmpdir(), 'tassello-identity-'));
  const dir = path.join(root, 'auth');
  const machineFile = path.join(root, 'machine-id');
  const warnings: string[] = [];
  const logger = { debug() {}, info() {}, warn: (text: string) => warnings.push(text), error() {} };
  try {
    await writeFile(machineFile, `${MACHINE}\n`);
    await run(dir, machineFile, warnings, () => robotId(dir, logger, machineFile));
  } finally {
    await rm(root, { recursive: true });
  }
}

test('a robot’s id is made once, in a file only the server reads, without the machine-id', async () => {
  await withDir(async (dir, _machineFile, warnings, id) => {
    const first = await id();
    assert.match(first, ROBOT_ID_PATTERN);
    assert.equal(await id(), first);
    const file = path.join(dir, 'identity.json');
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    assert.ok(!(await readFile(file, 'utf8')).includes(MACHINE));
    assert.deepEqual(warnings, []);
  });
});

test('a disk copied to another robot gives it its own id, kept then', async () => {
  await withDir(async (_dir, machineFile, warnings, id) => {
    const first = await id();
    await writeFile(machineFile, `${[...MACHINE].reverse().join('')}\n`);
    const second = await id();
    assert.notEqual(second, first);
    assert.equal(await id(), second);
    assert.equal(warnings.length, 1);
  });
});

test('without a machine-id, the file’s id stays; with one later, too', async () => {
  await withDir(async (_dir, machineFile, warnings, id) => {
    await writeFile(machineFile, 'uninitialized\n');
    const first = await id();
    assert.equal(await id(), first);
    await writeFile(machineFile, `${MACHINE}\n`);
    assert.equal(await id(), first);
    // The computer's from now on
    await rm(machineFile);
    assert.equal(await id(), first);
    await writeFile(machineFile, `${[...MACHINE].reverse().join('')}\n`);
    assert.notEqual(await id(), first);
    assert.equal(warnings.length, 1);
  });
});

test('a file that cannot be read gives another id, and says so', async () => {
  await withDir(async (dir, _machineFile, warnings, id) => {
    await id();
    await writeFile(path.join(dir, 'identity.json'), '{');
    assert.match(await id(), ROBOT_ID_PATTERN);
    assert.equal(warnings.length, 1);
  });
});

test('a robot’s name fits an mDNS service’s', () => {
  assert.equal(robotNameProblem('Magazzino 1 – 仓库'), null);
  assert.equal(robotNameProblem('  '), 'empty');
  assert.match(robotNameProblem('a\nb') ?? '', /control/);
  assert.equal(robotNameProblem('x'.repeat(63)), null);
  assert.match(robotNameProblem('é'.repeat(32)) ?? '', /63 bytes/);
});
