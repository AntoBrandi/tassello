// Phones know every widget of the page's: those they draw share its definition,
// the others are listed with their name and least size (mobile/src/registry.ts)

import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

test('every widget of the page is drawn by phones, or listed as the page’s only', () => {
  const registry = read('mobile/src/registry.ts');
  const listed = new Map(
    [...registry.matchAll(/^  '?([\w-]+)'?: \{ name: '(.+)', icon: \w+, minSize: (\{.+?\}) \},$/gm)].map(([, type, name, minSize]) => [
      type,
      `${name} ${minSize}`,
    ]),
  );
  const page = new Map<string, string>();
  for (const file of globSync('src/client/widgets/**/*.tsx', { cwd: root })) {
    for (const [, body] of read(file).matchAll(/defineWidget(?:<\w+>)?\(\{\n(.*?)\n\}\);/gs)) {
      const field = (key: string) => new RegExp(`^  ${key}: (.+),$`, 'm').exec(body)?.[1] ?? '';
      page.set(field('type').slice(1, -1), `${field('name').slice(1, -1)} ${field('minSize')}`);
    }
  }
  assert.ok(page.size > 15);
  assert.deepEqual([...listed].sort(), [...page].sort());
});
