// A list of records in a JSON file that only the server's user can read (0600,
// in a 0700 folder), written whole by a rename, as the users are (users.ts):
// the access tokens a robot gave hubs (tokens.ts), the robots a hub reaches
// (robots.ts). The command line changes the file while the server runs: the
// server reads it again when it changed, at most once a second.
//
//   {"version": 1, "<field>": [...]}

import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';

const RELOAD_MS = 1000;

export interface JsonStoreOptions<T> {
  file: string;
  // The file's list: {"version": 1, "<field>": [...]}
  field: string;
  // A record as read from the file; null drops it
  read: (value: unknown) => T | null;
  key: (record: T) => string;
}

// Emits 'changed' (key) when a record is added, changed or removed, here or by
// another process
export class JsonStore<T> extends EventEmitter<{ changed: [key: string] }> {
  readonly file: string;
  private readonly options: JsonStoreOptions<T>;
  private records = new Map<string, T>();
  private loadedVersion = '';
  private checkedAt = 0;
  // One write at a time, in order
  private writing: Promise<void> = Promise.resolve();

  constructor(options: JsonStoreOptions<T>) {
    super();
    this.options = options;
    this.file = options.file;
  }

  // Reads the file, if any; throws if it cannot be read
  async load(): Promise<void> {
    await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
    await this.reload(true);
  }

  // Reads the file again if it changed, at most once a second (force: now)
  async reload(force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.checkedAt < RELOAD_MS) {
      return;
    }
    this.checkedAt = now;
    const stat = await fs.stat(this.file).catch(() => null);
    const version = stat ? `${stat.size}-${stat.mtimeMs}-${stat.ino}` : 'none';
    if (version === this.loadedVersion) {
      return;
    }
    let records = new Map<string, T>();
    if (stat) {
      const data = JSON.parse(await fs.readFile(this.file, 'utf8')) as Record<string, unknown>;
      const list = data[this.options.field];
      records = new Map(
        (Array.isArray(list) ? list : []).flatMap((value) => {
          const record = this.options.read(value);
          return record ? [[this.options.key(record), record] as const] : [];
        }),
      );
    }
    const before = this.records;
    this.records = records;
    this.loadedVersion = version;
    for (const key of new Set([...before.keys(), ...records.keys()])) {
      if (JSON.stringify(before.get(key)) !== JSON.stringify(records.get(key))) {
        this.emit('changed', key);
      }
    }
  }

  get(key: string): T | undefined {
    return this.records.get(key);
  }

  list(): T[] {
    return [...this.records.values()];
  }

  // Applies change to the records as the file has them now, then writes them.
  // Emits 'changed' for the records it changed.
  change<R>(change: (records: Map<string, T>) => R | Promise<R>): Promise<R> {
    const result = this.writing.then(async () => {
      await this.reload(true);
      const records = new Map(this.records);
      const value = await change(records);
      await this.write(records);
      const before = this.records;
      this.records = records;
      for (const key of new Set([...before.keys(), ...records.keys()])) {
        if (JSON.stringify(before.get(key)) !== JSON.stringify(records.get(key))) {
          this.emit('changed', key);
        }
      }
      return value;
    });
    this.writing = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private async write(records: Map<string, T>): Promise<void> {
    const text = `${JSON.stringify({ version: 1, [this.options.field]: [...records.values()] }, null, 2)}\n`;
    const temporary = `${this.file}.${randomBytes(4).toString('hex')}.tmp`;
    try {
      await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
      await fs.writeFile(temporary, text, { mode: 0o600, flag: 'wx' });
      await fs.rename(temporary, this.file);
    } catch (e) {
      await fs.rm(temporary, { force: true });
      throw e;
    }
    const stat = await fs.stat(this.file);
    this.loadedVersion = `${stat.size}-${stat.mtimeMs}-${stat.ino}`;
  }
}
