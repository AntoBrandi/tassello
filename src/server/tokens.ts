// The access tokens this server gave hubs (tassello --hub), in tokens.json
// next to the users (0600): with one, a hub's users reach this server through
// the hub, each with their own role but never above the token's. A token is 32
// random bytes; the server keeps only its SHA-256, as it does of the sessions,
// and shows the token once, when made.
//
//   {"version": 1, "tokens": [{"id": "3fa1…", "name": "hub-ops", "hash": "…",
//     "role": "admin", "created": "<ISO>", "lastUsed": null}]}
//
// The command line makes them for a fleet's robots (tassello tokens add hub
// --role admin, or the same token for all of them, given on its input), a
// hub's administrator by signing in once on the robot (pairing).

import { createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';

import { isRole, TOKEN_NAME_PATTERN, type NewToken, type Role, type TokenInfo } from '../shared/auth.ts';
import { JsonStore } from './json_store.ts';
import { HttpError } from './panels.ts';

export interface StoredToken extends TokenInfo {
  // The SHA-256 of the token, hex
  hash: string;
}

export const TOKEN_PREFIX = 'tsl_';
// A token given rather than made (a fleet's): long enough to be as hard to guess
const MIN_GIVEN_LENGTH = 32;
const MAX_TOKEN_LENGTH = 256;
const TOKEN_PATTERN = /^[A-Za-z0-9_.~+/=-]+$/;
// lastUsed is saved at most this often
const LAST_USED_MS = 3600_000;

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function makeToken(): string {
  return `${TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
}

export function checkTokenName(input: unknown): string {
  const name = typeof input === 'string' ? input.trim().toLowerCase() : '';
  if (!TOKEN_NAME_PATTERN.test(name)) {
    throw new HttpError(400, 'A token’s name is 1 to 64 lowercase letters, digits and . _ -, e.g. hub-ops');
  }
  return name;
}

function checkGivenToken(token: string): string {
  if (token.length < MIN_GIVEN_LENGTH || token.length > MAX_TOKEN_LENGTH || !TOKEN_PATTERN.test(token)) {
    throw new HttpError(400, `A token is ${MIN_GIVEN_LENGTH} to ${MAX_TOKEN_LENGTH} letters, digits and - _ . ~ + / =`);
  }
  return token;
}

function readToken(value: unknown): StoredToken | null {
  const token = value as Partial<StoredToken> | null;
  if (
    !token ||
    typeof token.id !== 'string' ||
    typeof token.name !== 'string' ||
    !TOKEN_NAME_PATTERN.test(token.name) ||
    typeof token.hash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(token.hash) ||
    !isRole(token.role)
  ) {
    return null;
  }
  return {
    id: token.id,
    name: token.name,
    hash: token.hash,
    role: token.role,
    created: typeof token.created === 'string' ? token.created : new Date(0).toISOString(),
    lastUsed: typeof token.lastUsed === 'string' ? token.lastUsed : null,
  };
}

export function publicToken({ hash: _, ...info }: StoredToken): TokenInfo {
  return info;
}

// Emits 'changed' (token id) when a token is added, removed, or its role
// changed: what its hubs may do
export class TokenStore extends EventEmitter<{ changed: [id: string] }> {
  private readonly store: JsonStore<StoredToken>;
  // Their roles as last told
  private readonly roles = new Map<string, Role>();
  // Their ids, by hash: a token is looked up by its SHA-256, which tells
  // nothing of it
  private readonly ids = new Map<string, string>();
  // When lastUsed was last noted, by id
  private readonly noted = new Map<string, number>();
  // The writes of lastUsed going on
  private pending = new Set<Promise<unknown>>();

  constructor(file: string) {
    super();
    this.store = new JsonStore({ file, field: 'tokens', read: readToken, key: (token) => token.id });
    this.store.on('changed', (id) => {
      for (const [hash, owner] of this.ids) {
        if (owner === id) {
          this.ids.delete(hash);
        }
      }
      const token = this.store.get(id);
      if (token) {
        this.ids.set(token.hash, id);
      }
      const role = token?.role;
      if (role !== this.roles.get(id)) {
        if (role) {
          this.roles.set(id, role);
        } else {
          this.roles.delete(id);
        }
        this.emit('changed', id);
      }
    });
  }

  // Once the writes going on are done
  async flush(): Promise<void> {
    await Promise.all(this.pending);
  }

  get file(): string {
    return this.store.file;
  }

  async load(): Promise<void> {
    await this.store.load();
    for (const token of this.store.list()) {
      this.roles.set(token.id, token.role);
    }
  }

  async reload(): Promise<void> {
    await this.store.reload();
  }

  // Reads the file again when the command line changed it; returns what
  // stops it
  watch(intervalMs: number, onError?: (e: unknown) => void): () => void {
    return this.store.watch(intervalMs, onError);
  }

  list(): TokenInfo[] {
    return this.store
      .list()
      .map(publicToken)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  get(id: string): TokenInfo | null {
    const token = this.store.get(id);
    return token ? publicToken(token) : null;
  }

  // By id or by name
  find(idOrName: string): TokenInfo | null {
    const token = this.store.get(idOrName) ?? this.store.list().find((t) => t.name === idOrName.toLowerCase());
    return token ? publicToken(token) : null;
  }

  isEmpty(): boolean {
    return this.store.list().length === 0;
  }

  // The token's record, if it is one; noted as used
  async verify(token: string): Promise<TokenInfo | null> {
    if (token.length > MAX_TOKEN_LENGTH) {
      return null;
    }
    await this.store.reload();
    const id = this.ids.get(hashToken(token));
    const found = id === undefined ? undefined : this.store.get(id);
    if (!found) {
      return null;
    }
    const now = Date.now();
    const last = Math.max(this.noted.get(found.id) ?? 0, found.lastUsed === null ? 0 : Date.parse(found.lastUsed));
    if (now - last > LAST_USED_MS) {
      this.noted.set(found.id, now);
      const lastUsed = new Date(now).toISOString();
      const write = this.store
        .change(
          (tokens) => {
            const current = tokens.get(found.id);
            if (current) {
              tokens.set(found.id, { ...current, lastUsed });
            }
          },
          // Not a change of what the token may do
          { silent: true },
        )
        .catch(() => {})
        .finally(() => this.pending.delete(write));
      this.pending.add(write);
    }
    return publicToken(found);
  }

  // given: the token to keep (a fleet's, the same on all its robots), else one
  // made at random
  async add(nameInput: unknown, role: unknown, given?: string): Promise<NewToken> {
    const name = checkTokenName(nameInput);
    if (!isRole(role)) {
      throw new HttpError(400, 'role must be viewer, operator or admin');
    }
    const token = given === undefined ? makeToken() : checkGivenToken(given.trim());
    return this.store.change((tokens) => {
      if ([...tokens.values()].some((t) => t.name === name)) {
        throw new HttpError(409, `A token named ${name} exists already`);
      }
      const hash = hashToken(token);
      if ([...tokens.values()].some((t) => t.hash === hash)) {
        throw new HttpError(409, 'That token is given already, under another name');
      }
      const stored: StoredToken = {
        id: randomBytes(8).toString('hex'),
        name,
        hash,
        role,
        created: new Date().toISOString(),
        lastUsed: null,
      };
      tokens.set(stored.id, stored);
      return { info: publicToken(stored), token };
    });
  }

  // By id or by name; false if there is none
  remove(idOrName: string): Promise<boolean> {
    return this.store.change((tokens) => {
      const token = tokens.get(idOrName) ?? [...tokens.values()].find((t) => t.name === idOrName.toLowerCase());
      return token ? tokens.delete(token.id) : false;
    });
  }

  setRole(idOrName: string, role: Role): Promise<TokenInfo> {
    return this.store.change((tokens) => {
      const token = tokens.get(idOrName) ?? [...tokens.values()].find((t) => t.name === idOrName.toLowerCase());
      if (!token) {
        throw new HttpError(404, `No token ${idOrName}`);
      }
      const changed = { ...token, role };
      tokens.set(token.id, changed);
      return publicToken(changed);
    });
  }
}
