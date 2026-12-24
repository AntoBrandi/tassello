// Phones know every widget of the page's: those they draw share its definition,
// the others are listed with their name and least size (mobile/src/registry.ts)

import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const root = path.resolve(import.meta.dirname, '..', '..', '..');
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

// Its list of Tassello's widgets
const core = (registry: string) =>
  [.../WidgetRegistry\(\s*\[(.*?)\]|const CORE: RegisteredWidget\[\] = \[(.*?)\]/s.exec(registry)!.slice(1).join('').matchAll(/\w+Widget/g)].map(
    ([name]) => name,
  );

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
  assert.deepEqual([...listed].sort(), [...page].sort());
  const [all, drawn] = [core(read('src/client/widgets/registry.ts')), core(registry)];
  assert.deepEqual(drawn.filter((name) => !all.includes(name)), []);
  assert.equal(drawn.length + listed.size, all.length);
});
