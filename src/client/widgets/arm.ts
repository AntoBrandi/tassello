// The arm's joints in words and numbers (arm_teleop.ts)

import type { ArmJointState, ArmUpdate } from '../../shared/protocol.ts';

// Of a joint: in degrees, or in millimetres if it slides
export function positionText(position: number, { prismatic }: Pick<ArmJointState, 'prismatic'>): string {
  // No -0.0
  const text = (prismatic ? position * 1000 : (position * 180) / Math.PI).toFixed(1).replace(/^-(0\.0)$/, '$1');
  return prismatic ? `${text} mm` : `${text}°`;
}

// Longer, a name does not fit by its slider
const LONG_NAME = 10;

// Without what they all start with (panda_joint1, panda_joint2…), if some are
// long: cut to their place, they would all read the same
export function shortNames(names: string[]): string[] {
  if (names.length < 2 || names.every((name) => name.length <= LONG_NAME)) {
    return names;
  }
  let shared = 0;
  while (names.every((name) => name[shared] !== undefined && name[shared] === names[0][shared])) {
    shared++;
  }
  // Whole words
  const cut = names[0].slice(0, shared).lastIndexOf('_') + 1;
  return names.map((name) => name.slice(cut) || name);
}

export function controllerNames(text: string): string[] {
  return text.split(/[\s,]+/).filter(Boolean);
}

// Of a slider's offset from the centre, both -1..1: finer near the centre
export function jogSpeed(offset: number): number {
  return Math.sign(offset) * offset * offset;
}

export function refusal(joint: ArmJointState): string {
  return joint.drivable ? '' : joint.located ? 'Not driven by the hardware' : 'Not located: calibrate it';
}

// Where a joint is within its range, in percent of it; null without a range
export interface RangePlace {
  position: number;
  // Of its zero; null: out of the range
  zero: number | null;
  title: string;
}

export function rangePlace(joint: ArmJointState): RangePlace | null {
  const { position, lower, upper } = joint;
  if (position === null || lower === null || upper === null || upper <= lower) {
    return null;
  }
  const at = (value: number) => Math.max(0, Math.min(100, ((value - lower) / (upper - lower)) * 100));
  return {
    position: at(position),
    zero: lower < 0 && upper > 0 ? at(0) : null,
    title: `${positionText(lower, joint)} … ${positionText(upper, joint)}`,
  };
}

export interface ArmStatus {
  text: string;
  tone: 'error' | 'active' | '';
}

export function armStatus(arm: ArmUpdate | null, { cartesian, frameId }: { cartesian: boolean; frameId: string }): ArmStatus {
  if (!arm) {
    return { text: 'Connecting…', tone: '' };
  }
  if (arm.jog.state === 'blocked') {
    return { text: arm.jog.message, tone: 'error' };
  }
  if (arm.problems.length > 0) {
    return { text: arm.problems.join(' · '), tone: 'error' };
  }
  if (arm.jog.state === 'moving') {
    return { text: 'Moving…', tone: 'active' };
  }
  return {
    text: cartesian
      ? `Pads: x forward, y left, z up (${frameId}). Release to stop`
      : 'Hold a slider off centre to move its joint, release to stop',
    tone: '',
  };
}
