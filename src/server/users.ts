// Tassello's own users: a JSON file only the server's user can read (0600, in
// a 0700 folder), written whole by a rename. The command line (tassello
// users ...) changes it while the server runs: the server reads it again when
// it changes, at most once a second.
//
//   {"version": 1, "users": [{"username": "ada", "displayName": "Ada",
//     "role": "admin", "password": "scrypt$...", "disabled": false,
//     "created": "<ISO>", "passwordChanged": "<ISO>", "lastLogin": null,
//     "mustChangePassword": false, "provider": "local"}]}
//
// Users of a directory or an identity provider (providers.ts) are kept here
// too, from their first sign-in: without a password, their role set by their
// groups at each sign-in. An administrator can disable or remove them.

import { EventEmitter } from 'node:events';

import {
  isRole,
  LOCAL_PROVIDER,
  normalizeUsername,
  passwordProblem,
  USERNAME_PATTERN,
  type Role,
  type UserInfo,
} from '../shared/auth.ts';
import { JsonStore } from './json_store.ts';
import { HttpError } from './panels.ts';
import { hashPassword } from './passwords.ts';

export interface StoredUser extends UserInfo {
  // Its scrypt hash (passwords.ts); '' for a provider's users
  password: string;
  // An identity provider's user: its sub, which a later sign-in under the
  // same username must have (usernames and emails get reassigned)
  subject?: string;
}

// A provider's user, as it signed in
export interface ExternalUser {
  username: string;
  displayName: string;
  role: Role;
  provider: string;
  subject?: string;
}

export interface NewUser {
  username: string;
  displayName?: string;
  role: Role;
  password: string;
  // Made for them: they choose their own at their first sign-in
  mustChangePassword?: boolean;
}

export interface UserChanges {
  displayName?: string;
  role?: Role;
  // With mustChangePassword: whether it was made for them (false if not given)
  password?: string;
  mustChangePassword?: boolean;
  disabled?: boolean;
}

export function checkUsername(input: unknown): string {
  const username = typeof input === 'string' ? normalizeUsername(input) : '';
  if (!USERNAME_PATTERN.test(username)) {
    throw new HttpError(400, 'A username is 1 to 64 letters, digits and . _ @ -, starting with a letter or a digit');
  }
  return username;
}

function checkPassword(password: unknown, username: string): string {
  if (typeof password !== 'string') {
    throw new HttpError(400, 'password must be a string');
  }
  const problem = passwordProblem(password, username);
  if (problem) {
    throw new HttpError(400, `Password: ${problem}`);
  }
  return password;
}

function checkDisplayName(input: unknown, username: string): string {
  const name = typeof input === 'string' ? input.trim().replace(/\s+/g, ' ') : '';
  if (name.length > 100) {
    throw new HttpError(400, 'A name is at most 100 characters');
  }
  return name || username;
}

function readUser(value: unknown): StoredUser | null {
  const user = value as Partial<StoredUser> | null;
  if (
    !user ||
    typeof user.username !== 'string' ||
    !USERNAME_PATTERN.test(user.username) ||
    !isRole(user.role) ||
    typeof user.password !== 'string'
  ) {
    return null;
  }
  const provider = typeof user.provider === 'string' && user.provider ? user.provider : LOCAL_PROVIDER;
  const now = new Date(0).toISOString();
  return {
    username: user.username,
    displayName: typeof user.displayName === 'string' && user.displayName ? user.displayName : user.username,
    role: user.role,
    password: user.password,
    disabled: user.disabled === true,
    created: typeof user.created === 'string' ? user.created : now,
    passwordChanged: typeof user.passwordChanged === 'string' ? user.passwordChanged : now,
    lastLogin: typeof user.lastLogin === 'string' ? user.lastLogin : null,
    mustChangePassword: user.mustChangePassword === true,
    provider,
    ...(typeof user.subject === 'string' && user.subject ? { subject: user.subject } : {}),
  };
}

export function publicUser({ password: _, subject: __, ...info }: StoredUser): UserInfo {
  return info;
}

// Emits 'changed' (username) when a user is added, changed or removed, here
// or by another process
export class UserStore extends EventEmitter<{ changed: [username: string] }> {
  private readonly store: JsonStore<StoredUser>;

  constructor(file: string) {
    super();
    this.store = new JsonStore({ file, field: 'users', read: readUser, key: (user) => user.username });
    this.store.on('changed', (username) => this.emit('changed', username));
  }

  get file(): string {
    return this.store.file;
  }

  // Reads the file, if any; throws if it cannot be read
  load(): Promise<void> {
    return this.store.load();
  }

  // Reads the file again if it changed, at most once a second (force: now)
  async reload(force = false): Promise<void> {
    await this.store.reload(force);
  }

  get(username: string): StoredUser | undefined {
    return this.store.get(normalizeUsername(username));
  }

  list(): StoredUser[] {
    return this.store.list().sort((a, b) => a.username.localeCompare(b.username));
  }

  isEmpty(): boolean {
    return this.store.list().length === 0;
  }

  async add(input: NewUser): Promise<StoredUser> {
    const username = checkUsername(input.username);
    if (!isRole(input.role)) {
      throw new HttpError(400, 'role must be viewer, operator or admin');
    }
    const password = checkPassword(input.password, username);
    const displayName = checkDisplayName(input.displayName, username);
    return this.change(async (users) => {
      if (users.has(username)) {
        throw new HttpError(409, `A user "${username}" exists already`);
      }
      const now = new Date().toISOString();
      const user: StoredUser = {
        username,
        displayName,
        role: input.role,
        password: await hashPassword(password),
        disabled: false,
        created: now,
        passwordChanged: now,
        lastLogin: null,
        mustChangePassword: input.mustChangePassword === true,
        provider: LOCAL_PROVIDER,
      };
      users.set(username, user);
      return user;
    });
  }

  // A provider's user signed in: added, or their role and name as the
  // provider has them now. Refused if the username is another provider's (or
  // a local user's), or disabled here.
  async signInExternal(input: ExternalUser): Promise<StoredUser> {
    const username = checkUsername(input.username);
    const displayName = checkDisplayName(input.displayName, username);
    let changed = false;
    // Silent: a sign-in is not a change, unless the role or name is (below)
    const user = await this.change<StoredUser>((users) => {
      const now = new Date().toISOString();
      const existing = users.get(username);
      if (existing && existing.provider !== input.provider) {
        throw new HttpError(409, `The username ${username} is of ${existing.provider === LOCAL_PROVIDER ? 'a local user' : `another provider (${existing.provider})`}`);
      }
      if (existing?.disabled) {
        throw new HttpError(403, `${username} is disabled on this robot`);
      }
      // The username was someone else's at the provider: renamed, reassigned
      if (existing?.subject && input.subject && existing.subject !== input.subject) {
        throw new HttpError(
          409,
          `${username} belonged to another ${input.provider} account: an administrator removes the old user first`,
        );
      }
      const next: StoredUser = existing
        ? { ...existing, displayName, role: input.role, lastLogin: now, ...(input.subject ? { subject: input.subject } : {}) }
        : {
            username,
            displayName,
            role: input.role,
            password: '',
            disabled: false,
            created: now,
            passwordChanged: now,
            lastLogin: now,
            mustChangePassword: false,
            provider: input.provider,
            ...(input.subject ? { subject: input.subject } : {}),
          };
      changed = !existing || existing.role !== next.role || existing.displayName !== next.displayName;
      users.set(username, next);
      return next;
    }, { silent: true });
    if (changed) {
      this.emit('changed', username);
    }
    return user;
  }

  async update(username: string, changes: UserChanges): Promise<StoredUser> {
    const name = normalizeUsername(username);
    if (changes.role !== undefined && !isRole(changes.role)) {
      throw new HttpError(400, 'role must be viewer, operator or admin');
    }
    const password = changes.password === undefined ? undefined : checkPassword(changes.password, name);
    const hash = password === undefined ? undefined : await hashPassword(password);
    return this.change((users) => {
      const user = users.get(name);
      if (!user) {
        throw new HttpError(404, `No user "${name}"`);
      }
      const next: StoredUser = { ...user };
      if (user.provider !== LOCAL_PROVIDER) {
        if (changes.role !== undefined && changes.role !== user.role) {
          throw new HttpError(409, `${name}'s role comes from their groups in ${user.provider}, at each sign-in`);
        }
        if (hash !== undefined) {
          throw new HttpError(409, `${name}'s password is ${user.provider}'s to change`);
        }
      }
      if (changes.displayName !== undefined) {
        next.displayName = checkDisplayName(changes.displayName, name);
      }
      if (changes.role !== undefined) {
        next.role = changes.role;
      }
      if (changes.disabled !== undefined) {
        next.disabled = changes.disabled === true;
      }
      if (hash !== undefined) {
        next.password = hash;
        next.passwordChanged = new Date().toISOString();
        next.mustChangePassword = changes.mustChangePassword === true;
      }
      users.set(name, next);
      if (!hasActiveAdmin(users)) {
        throw new HttpError(409, 'There must be an administrator left who can sign in');
      }
      return next;
    });
  }

  async remove(username: string): Promise<void> {
    const name = normalizeUsername(username);
    await this.change((users) => {
      if (!users.delete(name)) {
        throw new HttpError(404, `No user "${name}"`);
      }
      if (!hasActiveAdmin(users) && users.size > 0) {
        throw new HttpError(409, 'There must be an administrator left who can sign in');
      }
    });
  }

  // Without telling: a sign-in, not a change of the user
  async recordLogin(username: string, rehashed: string | null): Promise<void> {
    await this.change(
      (users) => {
        const user = users.get(username);
        if (user) {
          users.set(username, { ...user, lastLogin: new Date().toISOString(), password: rehashed ?? user.password });
        }
      },
      { silent: true },
    ).catch(() => {});
  }

  // Applies change to the users as the file has them now, then writes them
  private change<T>(change: (users: Map<string, StoredUser>) => T | Promise<T>, options?: { silent?: boolean }): Promise<T> {
    return this.store.change(change, options);
  }
}

// A local one: when the directory or the identity provider cannot be
// reached, someone can still sign in to the robot
function hasActiveAdmin(users: Map<string, StoredUser>): boolean {
  return [...users.values()].some((user) => user.role === 'admin' && !user.disabled && user.provider === LOCAL_PROVIDER);
}
