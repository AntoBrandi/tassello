// What phones run to show this robot's widgets (src/shared/mobile.ts): a module
// of plain JavaScript of Tassello's own (dist/mobile/index.js, and its parts
// beside it), and one of each
// plugin that has one ("mobile" in its manifest, plugins.ts). The robot serves
// them, as it serves browsers the page, so that a phone shows the widgets each
// robot has, as that robot's version of them. A phone keeps them by their hash,
// and fetches those that changed.

import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { MOBILE_CONTRACT, MODULE_MARK, moduleProblem, type MobileCode, type MobileModule } from '../shared/mobile.ts';
import type { Plugin } from './plugins.ts';
import { errorMessage, fileVersion, type Logger } from './util.ts';

// More is a mistake: a phone would hold it whole
const MAX_BYTES = 16 * 1024 * 1024;
const ENTRY = 'index.js';

interface Source {
  // null: Tassello's own
  plugin: string | null;
  part: string | null;
  version: string;
  file: string;
}

export class MobileModules {
  private readonly dir: string;
  private readonly version: string;
  private readonly plugins: Source[];
  private readonly logger: Logger;
  // By file: its hash at that version of it
  private readonly hashed = new Map<string, { version: string; hash: string; size: number }>();
  // By file: said once, until it says something else
  private readonly complaints = new Map<string, string>();

  constructor(root: string, version: string, plugins: Plugin[], logger: Logger) {
    this.logger = logger;
    this.dir = path.join(root, 'dist', 'mobile');
    this.version = version;
    this.plugins = plugins.flatMap((plugin) =>
      plugin.mobile ? [{ plugin: plugin.name, part: null, version: plugin.version, file: plugin.mobile }] : [],
    );
  }

  // Tassello's own first, then the plugins', as they were loaded
  async list(): Promise<MobileCode> {
    const modules: MobileModule[] = [];
    for (const { plugin, part, version, file } of await this.sources()) {
      const found = await this.hash(file, plugin);
      if (found) {
        modules.push({ plugin, part, version, url: `/api/mobile/${found.hash}.js`, hash: found.hash, size: found.size });
      }
    }
    return { contract: MOBILE_CONTRACT, modules };
  }

  // The file of a module as listed, null once it changed
  async file(hash: string): Promise<string | null> {
    for (const { plugin, file } of await this.sources()) {
      if ((await this.hash(file, plugin))?.hash === hash) {
        return file;
      }
    }
    return null;
  }

  // As they are now: a build may bring others
  private async sources(): Promise<Source[]> {
    const names = await fs.readdir(this.dir).catch((): string[] => []);
    const own = (name: string, part: string | null) => ({ plugin: null, part, version: this.version, file: path.join(this.dir, name) });
    const parts = names.filter((name) => name.endsWith('.js') && name !== ENTRY).sort();
    return [...(names.includes(ENTRY) ? [own(ENTRY, null)] : []), ...parts.map((name) => own(name, name)), ...this.plugins];
  }

  private async hash(file: string, plugin: string | null): Promise<{ hash: string; size: number } | null> {
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_BYTES) {
        throw new Error(`larger than ${MAX_BYTES / 1024 / 1024} MB`);
      }
      const version = fileVersion(stat);
      const known = this.hashed.get(file);
      if (known?.version === version) {
        return known;
      }
      const data = await fs.readFile(file);
      const hashed = { version, hash: createHash('sha256').update(data).digest('hex'), size: data.length };
      this.hashed.set(file, hashed);
      // Phones say so too, and do not run it
      this.complain(file, plugin, moduleProblem(data.toString('latin1', 0, 2 * MODULE_MARK.length)));
      return hashed;
    } catch (e) {
      this.complain(file, plugin, errorMessage(e));
      return null;
    }
  }

  private complain(file: string, plugin: string | null, complaint: string | null): void {
    // Tassello's own may not be built; a plugin named its
    if (complaint === null || plugin === null) {
      this.complaints.delete(file);
    } else if (this.complaints.get(file) !== complaint) {
      this.complaints.set(file, complaint);
      this.logger.warn(`Plugin ${plugin}: its widgets are not on phones: ${file}: ${complaint}`);
    }
  }
}
