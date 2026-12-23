import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { Placement, WAIT_MS, type Placed } from './placement.ts';
import { IDENTITY } from './transforms.ts';

const seen = (ms: number): Placed => ({ header: { frame_id: 'laser', stamp: { sec: Math.floor(ms / 1000), nanosec: (ms % 1000) * 1e6 } } });

// Placed by a TF that reaches tf.until, what is placed told by its stamp
function placing(t: TestContext, tf: { until: number; missing?: string }) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const told: string[] = [];
  const asked: (number | null)[] = [];
  const placement = new Placement<Placed>(
    {
      lookupTransform: (_target, _source, stamp) => {
        if (tf.missing) {
          throw new Error(tf.missing);
        }
        asked.push(stamp);
        return { transform: IDENTITY, behindMs: stamp === null ? 0 : Math.max(0, stamp - tf.until) };
      },
    },
    'map',
    ({ header }) => told.push(`${header.stamp!.sec * 1000 + header.stamp!.nanosec / 1e6}`),
    (_message, error) => told.push(error),
  );
  return { placement, told, asked, tick: (ms: number) => t.mock.timers.tick(ms) };
}

test('placed at its stamp, at once if TF knows', (t) => {
  const { placement, told, asked } = placing(t, { until: 5000 });
  placement.add(seen(4900));
  assert.deepEqual([told, asked], [['4900'], [4900]]);
});

test('waits for TF, then goes by the latest', (t) => {
  const tf = { until: 5000 };
  const { placement, told, tick } = placing(t, tf);
  placement.add(seen(5030));
  assert.deepEqual(told, []);
  tf.until = 5040;
  tick(10);
  assert.deepEqual(told, ['5030']);
  placement.add(seen(5100));
  tick(WAIT_MS - 10);
  assert.deepEqual(told, ['5030']);
  tick(10);
  assert.deepEqual(told, ['5030', '5100']);
});

test('messages faster than TF is late are not all waited for', (t) => {
  const { placement, told, tick } = placing(t, { until: 5000 });
  for (let i = 1; i <= 10; i++) {
    placement.add(seen(5000 + 100 * i));
    tick(100);
  }
  assert.ok(told.length >= 7, `${told.length} placed`);
  assert.deepEqual(told, [...told].sort());
});

test('of those TF reaches at once, the last', (t) => {
  const tf = { until: 5000 };
  const { placement, told, tick } = placing(t, tf);
  placement.add(seen(5010));
  placement.add(seen(5020));
  placement.add(seen(5090));
  tf.until = 5050;
  tick(10);
  assert.deepEqual(told, ['5020']);
  tf.until = 5090;
  tick(10);
  assert.deepEqual(told, ['5020', '5090']);
});

test('not waited for: no stamp, clocks that differ', (t) => {
  const { placement, told, asked } = placing(t, { until: 5000 });
  placement.add(seen(0));
  placement.add(seen(60_000));
  assert.deepEqual(told, ['0', '60000']);
  assert.equal(asked[0], null);
});

test('frames not found are errors, but at first', (t) => {
  const { placement, told, tick } = placing(t, { until: 0, missing: 'no laser' });
  placement.add(seen(1));
  tick(2000);
  placement.add(seen(2));
  assert.deepEqual(told, ['no laser']);
});

test('nothing once destroyed', (t) => {
  const { placement, told, tick } = placing(t, { until: 5000 });
  placement.add(seen(5030));
  placement.destroy();
  tick(1000);
  assert.deepEqual(told, []);
});
