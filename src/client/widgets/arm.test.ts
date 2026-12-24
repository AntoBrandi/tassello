import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { ArmJointState, ArmUpdate } from '../../shared/protocol.ts';
import { armStatus, controllerNames, jogSpeed, positionText, rangePlace, refusal, shortNames } from './arm.ts';

const joint: ArmJointState = {
  name: 'elbow',
  controller: 'arm_controller',
  position: 0.5,
  prismatic: false,
  lower: -1,
  upper: 1,
  located: true,
  drivable: true,
};
const update: ArmUpdate = {
  type: 'arm',
  id: 1,
  joints: [joint],
  calibrating: false,
  problems: [],
  jog: { state: 'idle', message: '' },
};
const config = { cartesian: false, frameId: 'base_link' };

test('a slider is finer near its centre, and its ends are the whole speed', () => {
  assert.deepEqual([-1, -0.5, 0, 0.1, 1].map(jogSpeed), [-1, -0.25, 0, 0.010000000000000002, 1]);
});

test('where a joint is within its range', () => {
  assert.deepEqual(rangePlace(joint), { position: 75, zero: 50, title: '-57.3° … 57.3°' });
  assert.equal(rangePlace({ ...joint, position: 3 })?.position, 100);
  assert.equal(rangePlace({ ...joint, lower: 0 })?.zero, null);
  assert.equal(rangePlace({ ...joint, position: null }), null);
  assert.equal(rangePlace({ ...joint, upper: null }), null);
  assert.equal(rangePlace({ ...joint, prismatic: true, lower: 0, upper: 0.04 })?.title, '0.0 mm … 40.0 mm');
  assert.equal(positionText(-0.0001, joint), '0.0°');
});

test('long names without what they share', () => {
  assert.deepEqual(shortNames(['panda_joint1', 'panda_joint2', 'panda_finger_joint1']), ['joint1', 'joint2', 'finger_joint1']);
  assert.deepEqual(shortNames(['arm_1', 'arm_2']), ['arm_1', 'arm_2']);
  assert.deepEqual(shortNames(['shoulder_pan', 'elbow']), ['shoulder_pan', 'elbow']);
  assert.deepEqual(shortNames(['long_joint1', 'long_joint12']), ['joint1', 'joint12']);
  assert.deepEqual(shortNames(['shoulder_pan_joint']), ['shoulder_pan_joint']);
});

test('why a joint does not move', () => {
  assert.equal(refusal(joint), '');
  assert.equal(refusal({ ...joint, drivable: false }), 'Not driven by the hardware');
  assert.equal(refusal({ ...joint, drivable: false, located: false }), 'Not located: calibrate it');
});

test('the status: what blocks the jog first, then what is missing', () => {
  assert.equal(armStatus(null, config).text, 'Connecting…');
  assert.match(armStatus(update, config).text, /^Hold a slider/);
  assert.match(armStatus(update, { ...config, cartesian: true }).text, /base_link/);
  assert.deepEqual(armStatus({ ...update, jog: { state: 'moving', message: '' } }, config), { text: 'Moving…', tone: 'active' });
  const problems = ['No controller a', 'No controller b'];
  assert.equal(armStatus({ ...update, problems }, config).text, 'No controller a · No controller b');
  const blocked = { state: 'blocked', message: 'It would collide' } as const;
  assert.deepEqual(armStatus({ ...update, problems, jog: blocked }, config), { text: 'It would collide', tone: 'error' });
});

test('controllers, by spaces or commas', () => {
  assert.deepEqual(controllerNames(' arm_controller, gripper_controller '), ['arm_controller', 'gripper_controller']);
});
