// A list of records in a JSON file that only the server's user can read (0600,
// in a 0700 folder), written whole by a rename: the users (users.ts), the
// access tokens a robot gave hubs (tokens.ts), the robots a hub reaches
// (robots.ts). The command line changes the file while the server runs: the
// server reads it again when it changed, at most once a second, and every
// so often while watched.
//
//   {"version": 1, "<field>": [...]}

import { EventEmitter } from 'node:events';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { fileVersion, writePrivateFile } from './util.ts';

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

  // Reads the file again if it changed, at most once a second (force: now);
  // false if it was not looked at
  async reload(force = false): Promise<boolean> {
    const now = Date.now();
    if (!force && now - this.checkedAt < RELOAD_MS) {
      return false;
    }
    this.checkedAt = now;
    const stat = await fs.stat(this.file).catch(() => null);
    const version = stat ? fileVersion(stat) : 'none';
    if (version === this.loadedVersion) {
      return true;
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
    this.loadedVersion = version;
    this.replace(records, true);
    return true;
  }

  // Reads the file again when the command line changed it, every intervalMs
  // (unref'd: it keeps no process alive); returns what stops it. A file that
  // cannot be read is told once, until it can or fails otherwise.
  watch(intervalMs: number, onError: (e: unknown) => void = () => {}): () => void {
    let told: string | null = null;
    const check = async () => {
      try {
        if (await this.reload()) {
          told = null;
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        if (message !== told) {
          told = message;
          onError(e);
        }
      }
    };
    const timer = setInterval(() => void check(), intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  get(key: string): T | undefined {
    return this.records.get(key);
  }

  list(): T[] {
    return [...this.records.values()];
  }

  // Applies change to the records as the file has them now, then writes them.
  // Emits 'changed' for the records it changed, unless silent (what is not
  // news: a user's last sign-in).
  change<R>(change: (records: Map<string, T>) => R | Promise<R>, options: { silent?: boolean } = {}): Promise<R> {
    const result = this.writing.then(async () => {
      await this.reload(true);
      const records = new Map(this.records);
      const value = await change(records);
      const text = `${JSON.stringify({ version: 1, [this.options.field]: [...records.values()] }, null, 2)}\n`;
      await fs.mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
      this.loadedVersion = await writePrivateFile(this.file, text);
      this.replace(records, !options.silent);
      return value;
    });
    this.writing = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  // The records now: 'changed' for each that changed, if told
  private replace(records: Map<string, T>, tell: boolean): void {
    const before = this.records;
    this.records = records;
    if (!tell || this.listenerCount('changed') === 0) {
      return;
    }
    for (const key of new Set([...before.keys(), ...records.keys()])) {
      if (JSON.stringify(before.get(key)) !== JSON.stringify(records.get(key))) {
        this.emit('changed', key);
      }
    }
  }
}
