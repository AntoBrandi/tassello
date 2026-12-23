import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { MobileModules } from './mobile_code.ts';
import { readPlugin } from './plugins.ts';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');

test('phones are given Tassello’s module and the plugins’, by hash, as the files are now', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'tassello-mobile-'));
  const warnings: string[] = [];
  const logger = { debug() {}, info() {}, warn: (text: string) => warnings.push(text), error() {} };
  try {
    const makePlugin = async (name: string, mobile?: string) => {
      const dir = path.join(root, name);
      await mkdir(dir);
      await writeFile(path.join(dir, 'package.json'), JSON.stringify({ name, version: '1.2.3', tassello: { mobile } }));
      return readPlugin({ dir, source: 'test' });
    };
    const plugins = [await makePlugin('with', 'mobile.js'), await makePlugin('without'), await makePlugin('unbuilt', 'none.js')];
    const file = path.join(root, 'with', 'mobile.js');
    await writeFile(file, 'one()');
    const modules = new MobileModules(root, '9.9.9', plugins, logger);

    // Tassello's own not built, nor a plugin's: said for the plugin, once
    const first = await modules.list();
    assert.deepEqual(first, {
      contract: 1,
      modules: [{ plugin: 'with', version: '1.2.3', url: `/api/mobile/${sha256('one()')}.js`, hash: sha256('one()'), size: 5 }],
    });
    await modules.list();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /unbuilt/);

    await mkdir(path.join(root, 'dist', 'mobile'), { recursive: true });
    await writeFile(path.join(root, 'dist', 'mobile', 'index.js'), 'own()');
    await writeFile(file, 'three()');
    const second = await modules.list();
    assert.deepEqual(second.modules.map(({ plugin, version, hash }) => [plugin, version, hash]), [
      [null, '9.9.9', sha256('own()')],
      ['with', '1.2.3', sha256('three()')],
    ]);
    // What was listed before is no longer
    assert.equal(await modules.file(sha256('one()')), null);
    assert.equal(await modules.file(sha256('three()')), file);
    assert.equal(await modules.file('../../etc/passwd'), null);

    await assert.rejects(makePlugin('outside', '../with/mobile.js'), /within the plugin/);
  } finally {
    await rm(root, { recursive: true });
  }
});
