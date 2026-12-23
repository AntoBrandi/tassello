// The phones that reach this robot by themselves (src/shared/mobile.ts), in
// devices.json next to the users (0600): each has a key of its own, given once
// its user signed in on it, or scanned a code (PairingCodes) shown on the
// robot's page. A key is 32 random bytes; the server keeps only its SHA-256, as
// it does of the sessions and of the hubs' tokens.
//
//   {"version": 1, "devices": [{"id": "3fa1…", "name": "Ada's phone",
//     "username": "ada", "hash": "…", "passwordChanged": "<ISO>",
//     "created": "<ISO>", "lastUsed": "<ISO>"}]}
//
// A key acts as its user, with their role now. It ends when removed, after
// IDLE_DAYS unused, and as their sessions do (auth.ts): when their password
// changes, or they are disabled or removed.

import { createHash, createHmac, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

import { USERNAME_PATTERN, type DeviceInfo } from '../shared/auth.ts';
import { proofText } from '../shared/mobile.ts';
import { JsonStore } from './json_store.ts';
import { HttpError } from './panels.ts';
import { hashToken } from './tokens.ts';

export interface StoredDevice extends DeviceInfo {
  // The SHA-256 of the key, hex
  hash: string;
  // The user's passwordChanged when the key was given: a later password ends it
  passwordChanged: string;
}

export const DEVICE_KEY_PREFIX = 'tsd_';
const DEVICE_KEY_PATTERN = /^tsd_[A-Za-z0-9_-]{43}$/;
export const IDLE_DAYS = 90;
const IDLE_MS = IDLE_DAYS * 24 * 3600_000;
// lastUsed is saved at most this often
const LAST_USED_MS = 3600_000;
const MAX_DEVICES_OF_USER = 50;
const MAX_NAME_LENGTH = 64;

export function isDeviceKey(bearer: string): boolean {
  return DEVICE_KEY_PATTERN.test(bearer);
}

function checkDeviceName(input: unknown): string {
  const name = typeof input === 'string' ? input.replace(/[\p{Cc}\s]+/gu, ' ').trim() : '';
  if (!name || name.length > MAX_NAME_LENGTH) {
    throw new HttpError(400, `A phone’s name is 1 to ${MAX_NAME_LENGTH} characters`);
  }
  return name;
}

function readDevice(value: unknown): StoredDevice | null {
  const device = value as Partial<StoredDevice> | null;
  if (
    !device ||
    typeof device.id !== 'string' ||
    typeof device.name !== 'string' ||
    typeof device.username !== 'string' ||
    !USERNAME_PATTERN.test(device.username) ||
    typeof device.hash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(device.hash) ||
    typeof device.passwordChanged !== 'string'
  ) {
    return null;
  }
  const created = typeof device.created === 'string' ? device.created : new Date(0).toISOString();
  return {
    id: device.id,
    name: device.name,
    username: device.username,
    hash: device.hash,
    passwordChanged: device.passwordChanged,
    created,
    lastUsed: typeof device.lastUsed === 'string' ? device.lastUsed : created,
  };
}

function publicDevice({ hash: _, passwordChanged: __, ...info }: StoredDevice): DeviceInfo {
  return info;
}

// Emits 'removed' (device id): its connections close
export class DeviceStore extends EventEmitter<{ removed: [id: string] }> {
  private readonly store: JsonStore<StoredDevice>;
  private readonly noted = new Map<string, number>();
  private readonly pending = new Set<Promise<unknown>>();
  // Removed, whether or not the file says so yet: their keys are none at once
  private readonly ended = new Set<string>();

  constructor(file: string) {
    super();
    this.store = new JsonStore({ file, field: 'devices', read: readDevice, key: (device) => device.id });
    this.store.on('changed', (id) => {
      if (!this.store.get(id)) {
        this.noted.delete(id);
        this.emit('removed', id);
      }
    });
  }

  load(): Promise<void> {
    return this.store.load();
  }

  // Once the writes going on are done
  async flush(): Promise<void> {
    await Promise.all(this.pending);
  }

  get(id: string): StoredDevice | undefined {
    const device = this.ended.has(id) ? undefined : this.store.get(id);
    return device && Date.now() - Date.parse(device.lastUsed) < IDLE_MS ? device : undefined;
  }

  // Of a user, else everyone's; the latest used first
  list(username: string | null): StoredDevice[] {
    return this.store
      .list()
      .filter((device) => (username === null || device.username === username) && this.get(device.id))
      .sort((a, b) => b.lastUsed.localeCompare(a.lastUsed));
  }

  public(device: StoredDevice): DeviceInfo {
    return publicDevice(device);
  }

  // The device of a key, if it is one's; noted as used
  async verify(key: string): Promise<StoredDevice | null> {
    await this.store.reload();
    const hash = hashToken(key);
    const found = this.store.list().find((device) => device.hash === hash);
    const device = found && this.get(found.id);
    if (!device) {
      return null;
    }
    const now = Date.now();
    if (now - Math.max(this.noted.get(device.id) ?? 0, Date.parse(device.lastUsed)) > LAST_USED_MS) {
      this.noted.set(device.id, now);
      const lastUsed = new Date(now).toISOString();
      const write = this.store
        .change(
          (devices) => {
            const current = devices.get(device.id);
            if (current) {
              devices.set(device.id, { ...current, lastUsed });
            }
          },
          { silent: true },
        )
        .catch(() => {});
      this.track(write);
    }
    return device;
  }

  // alive: whether a device's key still is one, for its user: the others are
  // forgotten meanwhile
  async add(
    nameInput: unknown,
    user: { username: string; passwordChanged: string },
    alive: (device: StoredDevice) => boolean,
  ): Promise<{ info: DeviceInfo; key: string }> {
    const name = checkDeviceName(nameInput);
    const key = `${DEVICE_KEY_PREFIX}${randomBytes(32).toString('base64url')}`;
    return this.store.change((devices) => {
      for (const [id, device] of devices) {
        if (Date.now() - Date.parse(device.lastUsed) >= IDLE_MS || !alive(device)) {
          devices.delete(id);
        }
      }
      if ([...devices.values()].filter((device) => device.username === user.username).length >= MAX_DEVICES_OF_USER) {
        throw new HttpError(409, `${user.username} has ${MAX_DEVICES_OF_USER} phones already: remove one first (account menu, Phones…)`);
      }
      const now = new Date().toISOString();
      const device: StoredDevice = {
        id: randomBytes(8).toString('hex'),
        name,
        username: user.username,
        hash: hashToken(key),
        passwordChanged: user.passwordChanged,
        created: now,
        lastUsed: now,
      };
      devices.set(device.id, device);
      return { info: publicDevice(device), key };
    });
  }

  // false if there is none
  remove(id: string): Promise<boolean> {
    this.ended.add(id);
    const removal = this.store.change((devices) => devices.delete(id));
    this.track(removal.catch(() => {}));
    return removal;
  }

  private track(write: Promise<unknown>): void {
    this.pending.add(write);
    void write.finally(() => this.pending.delete(write));
  }
}

// What proves to a phone that this server is the robot that gave it its key,
// before it sends the key: anyone on the network may announce a copied id. The
// phone derives the same from its key; the certificate's fingerprint in it, if
// any, keeps another server from passing on the robot's own answer.
export function deviceProof(device: StoredDevice, robotId: string, nonce: string, fingerprint: string | null): string {
  return createHmac('sha256', Buffer.from(device.hash, 'hex')).update(proofText(robotId, nonce, fingerprint)).digest('base64url');
}

// ── The codes shown on the page, for a phone to scan ──

export const CODE_MS = 5 * 60_000;

interface PairingCode {
  username: string;
  passwordChanged: string;
  expires: number;
}

// One at a time per user, for one phone, in memory only: a restart ends them
export class PairingCodes {
  // By the SHA-256 of the code
  private readonly codes = new Map<string, PairingCode>();

  add(user: { username: string; passwordChanged: string }, now = Date.now()): string {
    for (const [hash, code] of this.codes) {
      if (code.username === user.username || code.expires <= now) {
        this.codes.delete(hash);
      }
    }
    const code = randomBytes(16).toString('base64url');
    this.codes.set(createHash('sha256').update(code).digest('hex'), {
      username: user.username,
      passwordChanged: user.passwordChanged,
      expires: now + CODE_MS,
    });
    return code;
  }

  // Whose it is, once; null if it is none, or expired
  take(code: string, now = Date.now()): PairingCode | null {
    const hash = createHash('sha256').update(code).digest('hex');
    const found = this.codes.get(hash);
    this.codes.delete(hash);
    return found && found.expires > now ? found : null;
  }
}
