import assert from 'node:assert/strict';
import { test } from 'node:test';

import { exportFileName } from './download.ts';

test('an export is named after what it is, its robot and when', () => {
  const at = new Date(2026, 9, 2, 14, 3, 7);
  assert.equal(exportFileName('plot', 'tb1', 'csv', at), 'plot_tb1_20261002_140307.csv');
  assert.equal(exportFileName('rosout', '', 'log', at), 'rosout_robot_20261002_140307.log');
});
