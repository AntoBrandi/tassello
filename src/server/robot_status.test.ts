import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { DiagnosticEntry } from '../shared/protocol.ts';
import type { DiagnosticsWatcher } from './diagnostics.ts';
import { batteryOf, checkFields, chooseBatteryTopic, RobotStatusMonitor, summarizeDiagnostics } from './robot_status.ts';
import type { TopicWatcher } from './topics.ts';

const BATTERY = 'sensor_msgs/msg/BatteryState';
const topic = (name: string, type = BATTERY) => ({ name, types: [type] });

function entry(id: number, name: string, level: number, stale = false): DiagnosticEntry {
  return { id, name, level, message: `${name}'s`, hardwareId: '', values: [], stale, updated: 0, since: 0 };
}

test('the battery’s topic: the conventional one, else the first by name', () => {
  assert.equal(chooseBatteryTopic([topic('/x', 'std_msgs/msg/String')]), null);
  assert.equal(chooseBatteryTopic([topic('/b/battery'), topic('/a/battery')]), '/a/battery');
  assert.equal(chooseBatteryTopic([topic('/a/battery'), topic('/battery_state')]), '/battery_state');
});

test('a battery is said in percent, whichever way its driver says it', () => {
  assert.deepEqual(batteryOf({ percentage: 0.824, power_supply_status: 2 }), { battery: 82, charging: false });
  assert.deepEqual(batteryOf({ percentage: 82.4, power_supply_status: 1 }), { battery: 82, charging: true });
  assert.deepEqual(batteryOf({ percentage: 1, power_supply_status: 4 }), { battery: 100, charging: true });
  assert.deepEqual(batteryOf({ percentage: Number.NaN, power_supply_status: 0 }), { battery: null, charging: null });
  assert.deepEqual(batteryOf(null), { battery: null, charging: null });
});

test('the worst of the diagnostics: errors, then what is no longer received, then warnings', () => {
  assert.equal(summarizeDiagnostics([]), null);
  assert.deepEqual(summarizeDiagnostics([entry(1, 'a', 0)]), { level: 'ok', errors: 0, warnings: 0, stale: 0, worst: null });
  const all = [entry(1, 'a', 0), entry(2, 'b', 1), entry(3, 'c', 0, true), entry(4, 'd', 2), entry(5, 'e', 9)];
  assert.deepEqual(summarizeDiagnostics(all), {
    level: 'error',
    errors: 2,
    warnings: 1,
    stale: 1,
    worst: { name: 'd', message: "d's" },
  });
  assert.deepEqual(summarizeDiagnostics(all.slice(0, 3))?.worst, { name: 'c', message: 'No longer received' });
});

test('what a plugin says is checked', () => {
  assert.deepEqual(checkFields({ battery: 120.4, charging: 'yes', emergencyStop: false }), {
    battery: 100,
    charging: undefined,
    emergencyStop: false,
  });
  assert.deepEqual(checkFields({ battery: null }), { battery: null, charging: undefined, emergencyStop: undefined });
  for (const nothing of [undefined, null, 'x', { battery: Number.NaN }]) {
    assert.deepEqual(checkFields(nothing), { battery: undefined, charging: undefined, emergencyStop: undefined });
  }
});

// The monitor over a robot of the test's own
function makeMonitor(providers: { name: string; read: () => unknown }[] = [], topics = [topic('/battery')]) {
  const robot = {
    battery: null as TopicWatcher | null,
    diagnostics: null as DiagnosticsWatcher | null,
    watched: [] as string[],
    warnings: [] as string[],
  };
  const monitor = new RobotStatusMonitor({
    topics: {
      watch: (name, watcher) => {
        robot.watched.push(name);
        robot.battery = watcher;
        return () => (robot.battery = null);
      },
    },
    diagnostics: {
      watch: (name, watcher) => {
        robot.watched.push(name);
        robot.diagnostics = watcher;
        return () => (robot.diagnostics = null);
      },
    },
    listTopics: () => topics,
    providers: () => providers,
    logger: { debug() {}, info() {}, warn: (text: string) => robot.warnings.push(text), error() {} },
  });
  return { monitor, robot };
}

const NOTHING = { battery: null, charging: null, emergencyStop: null, diagnostics: null };

test('followed once asked, until stopped; several phones asking at once are one', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  let asked = 0;
  const { monitor, robot } = makeMonitor([{ name: 'p', read: () => void asked++ }]);
  assert.deepEqual(robot.watched, []);
  assert.deepEqual(await monitor.read(), NOTHING);
  await monitor.read();
  assert.equal(asked, 1);
  assert.deepEqual(robot.watched, ['/diagnostics', '/battery']);
  robot.battery?.onMessage(BATTERY, { percentage: 0.5, power_supply_status: 1 });
  robot.diagnostics?.onUpdate({ reset: true, started: 0, statuses: [entry(1, 'lidar', 2)], changes: [] });
  t.mock.timers.tick(1000);
  const summary = await monitor.read();
  assert.deepEqual([summary.battery, summary.charging, summary.diagnostics?.worst?.name], [50, true, 'lidar']);
  // The lidar is well again; the battery is not heard of
  robot.diagnostics?.onUpdate({ reset: false, started: 0, statuses: [entry(1, 'lidar', 0)], changes: [] });
  t.mock.timers.tick(5 * 60_000);
  const later = await monitor.read();
  assert.deepEqual([later.battery, later.diagnostics?.level], [null, 'ok']);
  assert.equal(robot.watched.length, 2);
  // No phone for a while: nothing followed
  t.mock.timers.tick(10 * 60_000);
  assert.deepEqual([robot.battery, robot.diagnostics], [null, null]);
  assert.deepEqual(await monitor.read(), NOTHING);
  assert.equal(robot.watched.length, 4);
  monitor.stop();
});

test('a battery published later is found', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const topics: ReturnType<typeof topic>[] = [];
  const { monitor, robot } = makeMonitor([], topics);
  await monitor.read();
  topics.push(topic('/late'));
  t.mock.timers.tick(3000);
  assert.deepEqual(robot.watched, ['/diagnostics', '/late']);
  monitor.stop();
});

test('plugins have the last word, the first of them first; one that fails is left out, and said once', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { monitor, robot } = makeMonitor([
    { name: 'broken', read: () => Promise.reject(new Error('no topic')) },
    { name: 'first', read: async () => ({ battery: null, emergencyStop: true }) },
    { name: 'second', read: () => ({ battery: 12, emergencyStop: false, charging: false }) },
  ]);
  await monitor.read();
  robot.battery?.onMessage(BATTERY, { percentage: 0.5, power_supply_status: 1 });
  t.mock.timers.tick(1000);
  assert.deepEqual(await monitor.read(), { battery: null, charging: false, emergencyStop: true, diagnostics: null });
  assert.deepEqual(robot.warnings, ['Plugin broken did not say the robot\'s status: no topic']);
  monitor.stop();
});

test('a plugin that never answers does not hold the answer', async () => {
  const { monitor, robot } = makeMonitor([
    { name: 'stuck', read: () => new Promise(() => {}) },
    { name: 'quick', read: () => ({ battery: 7 }) },
  ]);
  assert.equal((await monitor.read()).battery, 7);
  assert.match(robot.warnings[0], /stuck.*no answer in 1 s/);
  monitor.stop();
});
