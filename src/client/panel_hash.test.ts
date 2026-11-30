import assert from 'node:assert/strict';
import { test } from 'node:test';

import { panelHash, parseHash } from './panel_hash.ts';

test('the panel shown and its robot go through the URL', () => {
  assert.equal(panelHash('navigation'), '#/navigation');
  assert.equal(panelHash('navigation', 'tb1'), '#/navigation@tb1');
  assert.deepEqual(parseHash(panelHash('navigation', 'tb1')), { panelId: 'navigation', robot: 'tb1' });
  assert.deepEqual(parseHash(panelHash('navigation')), { panelId: 'navigation', robot: null });
  assert.deepEqual(parseHash('#/navigation@'), { panelId: 'navigation', robot: null });
  assert.deepEqual(parseHash(''), { panelId: '', robot: null });
});
