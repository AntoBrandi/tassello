// Which robot this is, for the phones that keep it: an id made at random at the
// first start, in identity.json next to the users (0600). Not next to the
// panels, which are copied between robots.
//
//   {"version": 1, "id": "…", "machine": "<SHA-256>"}
//
// A robot's disk copied to others (an image for a fleet) would give them all
// the same id: the file says which computer it was made on, by a hash of its
// /etc/machine-id, and another one makes its own. A computer without a
// machine-id (some containers) keeps the file's.

import { createHash, randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { ROBOT_ID_PATTERN } from '../shared/mobile.ts';
import { errorMessage, writePrivateFile, type Logger } from './util.ts';

const MACHINE_ID_FILE = '/etc/machine-id';

// Never the machine-id itself, which systemd asks to keep on the machine
async function machineHash(file: string): Promise<string | null> {
  const id = (await fs.readFile(file, 'utf8').catch(() => '')).trim();
  // "uninitialized": an image not yet booted
  return /^[0-9a-f]{32}$/.test(id) ? createHash('sha256').update(`tassello:${id}`).digest('hex') : null;
}

// The id of dir's identity.json, made if there is none or if it is another
// computer's
export async function robotId(dir: string, logger: Logger, machineIdFile = MACHINE_ID_FILE): Promise<string> {
  const file = path.join(dir, 'identity.json');
  const machine = await machineHash(machineIdFile);
  let stored: { id?: unknown; machine?: unknown } | null = null;
  try {
    stored = JSON.parse(await fs.readFile(file, 'utf8')) as { id?: unknown; machine?: unknown } | null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') {
      logger.warn(`${file}: ${errorMessage(e)}: this robot gets another id`);
    }
  }
  if (typeof stored?.id === 'string' && ROBOT_ID_PATTERN.test(stored.id)) {
    if (machine === null || stored.machine === machine) {
      return stored.id;
    }
    if (typeof stored.machine === 'string') {
      logger.warn(`${file} was copied from another computer: this robot gets its own id`);
    } else {
      // Made without a machine-id, which there is now: the same robot
      await writePrivateFile(file, text(stored.id, machine));
      return stored.id;
    }
  }
  const id = randomBytes(16).toString('base64url');
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  await writePrivateFile(file, text(id, machine));
  return id;
}

function text(id: string, machine: string | null): string {
  return `${JSON.stringify({ version: 1, id, machine }, null, 2)}\n`;
}
