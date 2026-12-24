import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { MODULE_MARK } from '../shared/mobile.ts';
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
    const one = `${MODULE_MARK} one()`;
    const three = `${MODULE_MARK} three()`;
    await writeFile(file, one);
    const modules = new MobileModules(root, '9.9.9', plugins, logger);

    // Tassello's own not built, nor a plugin's: said for the plugin, once
    const first = await modules.list();
    assert.deepEqual(first, {
      contract: 1,
      modules: [{ plugin: 'with', part: null, version: '1.2.3', url: `/api/mobile/${sha256(one)}.js`, hash: sha256(one), size: one.length }],
    });
    await modules.list();
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /unbuilt/);

    await mkdir(path.join(root, 'dist', 'mobile'), { recursive: true });
    await writeFile(path.join(root, 'dist', 'mobile', 'index.js'), 'own()');
    await writeFile(path.join(root, 'dist', 'mobile', 'extra.js'), 'part()');
    await writeFile(file, three);
    const second = await modules.list();
    assert.deepEqual(second.modules.map(({ plugin, part, version, hash }) => [plugin, part, version, hash]), [
      [null, null, '9.9.9', sha256('own()')],
      [null, 'extra.js', '9.9.9', sha256('part()')],
      ['with', null, '1.2.3', sha256(three)],
    ]);
    // What was listed before is no longer
    assert.equal(await modules.file(sha256(one)), null);
    assert.equal(await modules.file(sha256(three)), file);
    assert.equal(await modules.file('../../etc/passwd'), null);

    // Listed all the same, for phones to say why they do not run it
    await writeFile(file, 'not built');
    assert.equal((await modules.list()).modules.length, 3);
    await modules.list();
    assert.equal(warnings.length, 2);
    assert.match(warnings[1], /Plugin with: .*not built with tasselloMobile/);

    await assert.rejects(makePlugin('outside', '../with/mobile.js'), /within the plugin/);
  } finally {
    await rm(root, { recursive: true });
  }
});
