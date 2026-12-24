// Jogs the arm, but for its drawing. In joint mode, one slider per joint of its
// trajectory controllers: held off centre, the joint moves, faster the
// further; released, it springs back and the joint stops. In Cartesian mode,
// two pads move the end effector along the robot's x and y, and z; the joints
// of the other controllers (the gripper) keep their sliders. The server
// streams the controllers positions just ahead of the arm, see
// src/server/arm.ts.

import { useCallback, useEffect, useRef, useState } from 'react';

import type { ArmJointState, ArmUpdate } from '../../shared/protocol.ts';
import { ArmIcon } from '../icons.tsx';
import { useConnection, useConnectionStatus } from '../target.tsx';
import { armStatus, controllerNames, jogSpeed, refusal, shortNames, type ArmStatus } from './arm.ts';
import type { JoystickProps } from './joystick.ts';
import type { WidgetBase } from './types.ts';

export interface ArmTeleopConfig {
  cartesian: boolean;
  controllers: string;
  jointSpeed: number;
  cartesianSpeed: number;
  group: string;
  link: string;
  frameId: string;
  rate: number;
  jointStatesTopic: string;
  descriptionTopic: string;
  calibrationTopic: string;
}

interface Vector {
  x: number;
  y: number;
  z: number;
}

const STILL: Vector = { x: 0, y: 0, z: 0 };

export interface ArmTeleop {
  // The hardware is: the joints' limits are lifted
  calibrating: boolean;
  // None in joint mode
  pads: JoystickProps[];
  joints: ArmJoint[];
  // The controllers have no joints
  empty: boolean;
  status: ArmStatus;
}

// A joint and its slider: a joystick along x
export interface ArmJoint extends Pick<JoystickProps, 'disabled'> {
  joint: ArmJointState;
  // As short as tells it from the others
  name: string;
  // Why it does not move, '' if it does
  refusal: string;
  onMove: (x: number) => void;
}

export function useArmTeleop(config: ArmTeleopConfig, editing: boolean): ArmTeleop {
  const connection = useConnection();
  const online = useConnectionStatus() === 'open';
  const [arm, setArm] = useState<ArmUpdate | null>(null);
  const armId = useRef<number | null>(null);
  const configRef = useRef(config);
  configRef.current = config;
  // Deflections, -1..1
  const joints = useRef<Record<string, number>>({});
  const cartesian = useRef<Vector>(STILL);
  const moving = useRef(false);

  const { controllers, jointStatesTopic, descriptionTopic, calibrationTopic } = config;
  useEffect(() => {
    setArm(null);
    const { id, unsubscribe } = connection.subscribeArm(
      { controllers: controllerNames(controllers), jointStatesTopic, descriptionTopic, calibrationTopic },
      setArm,
    );
    armId.current = id;
    return () => {
      armId.current = null;
      unsubscribe();
    };
  }, [connection, controllers, jointStatesTopic, descriptionTopic, calibrationTopic]);

  const send = useCallback(() => {
    const { jointSpeed, cartesianSpeed, group, link, frameId } = configRef.current;
    if (armId.current === null) {
      return;
    }
    const speeds: Record<string, number> = {};
    for (const [name, deflection] of Object.entries(joints.current)) {
      speeds[name] = deflection * jointSpeed;
    }
    const c = cartesian.current;
    connection.send({
      type: 'arm.jog',
      id: armId.current,
      joints: speeds,
      cartesian: { x: c.x * cartesianSpeed, y: c.y * cartesianSpeed, z: c.z * cartesianSpeed },
      ik: { group, link, frameId },
    });
  }, [connection]);

  // Starting and stopping go out at once, the rest at the rate
  const changed = useCallback(() => {
    const active =
      Object.values(joints.current).some((v) => v !== 0) || Object.values(cartesian.current).some((v) => v !== 0);
    if (active !== moving.current) {
      moving.current = active;
      send();
    }
  }, [send]);

  useEffect(() => {
    const timer = setInterval(() => moving.current && send(), 1000 / Math.min(50, Math.max(1, config.rate)));
    return () => clearInterval(timer);
  }, [config.rate, send]);

  // Released when the mode changes, or the widget goes away
  const stop = useCallback(() => {
    joints.current = {};
    cartesian.current = STILL;
    if (moving.current) {
      moving.current = false;
      send();
    }
  }, [send]);
  useEffect(() => stop, [config.cartesian, stop]);

  const setJoint = (name: string, deflection: number) => {
    joints.current = { ...joints.current, [name]: deflection };
    changed();
  };
  const setCartesian = (change: Partial<Vector>) => {
    cartesian.current = { ...cartesian.current, ...change };
    changed();
  };

  const disabled = editing || !online;
  const all = arm?.joints ?? [];
  // In Cartesian mode the pads move the first controller's joints
  const [first] = controllerNames(config.controllers);
  const sliders = config.cartesian ? all.filter((joint) => joint.controller !== first) : all;
  const names = shortNames(sliders.map(({ name }) => name));
  const padsDisabled = disabled || !all.some((joint) => joint.drivable);
  return {
    calibrating: arm?.calibrating ?? false,
    pads: !config.cartesian
      ? []
      : [
          { axes: 'xy', label: 'x · y', disabled: padsDisabled, onMove: (px, py) => setCartesian({ x: py, y: -px }) },
          { axes: 'y', label: 'z', disabled: padsDisabled, onMove: (_, py) => setCartesian({ z: py }) },
        ],
    joints: sliders.map((joint, i) => ({
      joint,
      name: names[i],
      refusal: refusal(joint),
      disabled: disabled || !joint.drivable,
      onMove: (x) => setJoint(joint.name, jogSpeed(x)),
    })),
    empty: arm !== null && all.length === 0 && arm.problems.length === 0,
    status: online ? armStatus(arm, config) : { text: 'Disconnected', tone: 'error' },
  };
}

export const armTeleop: WidgetBase<ArmTeleopConfig> = {
  type: 'arm-teleop',
  name: 'Arm Teleop',
  description: 'Jog the arm: a slider per joint, or the end effector along x, y and z.',
  icon: ArmIcon,
  defaultSize: { w: 5, h: 5 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'cartesian',
      label: 'Cartesian mode',
      kind: 'boolean',
      default: false,
      help: 'Pads moving the end effector along x, y and z, through MoveIt. Otherwise a slider per joint',
    },
    {
      key: 'controllers',
      label: 'Trajectory controllers',
      kind: 'string',
      default: 'arm_controller',
      help: 'Their joints get a slider each. In Cartesian mode the pads move the first one, the others keep their sliders',
    },
    {
      key: 'jointSpeed',
      label: 'Joint speed (rad/s)',
      kind: 'number',
      default: 0.3,
      min: 0.01,
      max: 2,
      step: 0.05,
      help: 'With a slider at its end; slower nearer the centre',
    },
    {
      key: 'cartesianSpeed',
      label: 'Cartesian speed (m/s)',
      kind: 'number',
      default: 0.03,
      min: 0.005,
      max: 0.3,
      step: 0.005,
      visible: (config) => config.cartesian,
    },
    {
      key: 'group',
      label: 'Planning group',
      kind: 'string',
      default: 'arm',
      visible: (config) => config.cartesian,
    },
    {
      key: 'link',
      label: 'End effector link',
      kind: 'string',
      default: 'tool0',
      help: 'Whose position the pads move (keeping its orientation free)',
      visible: (config) => config.cartesian,
    },
    {
      key: 'frameId',
      label: 'Frame of the pads',
      kind: 'string',
      default: 'base_link',
      visible: (config) => config.cartesian,
    },
    {
      key: 'rate',
      label: 'Rate (Hz)',
      kind: 'number',
      default: 20,
      min: 5,
      max: 50,
      step: 1,
      help: 'How often the jog is sent while held',
    },
    {
      key: 'jointStatesTopic',
      label: 'Joint states topic',
      kind: 'topic',
      default: '/joint_states',
      topicTypes: ['sensor_msgs/msg/JointState'],
    },
    {
      key: 'descriptionTopic',
      label: 'Robot description topic',
      kind: 'topic',
      default: '/robot_description',
      topicTypes: ['std_msgs/msg/String'],
      help: "The joints' limits, unless the calibration state gives them",
    },
    {
      key: 'calibrationTopic',
      label: 'Calibration state topic',
      kind: 'topic',
      default: '',
      placeholder: 'none',
      topicTypes: ['std_msgs/msg/String'],
      help: "Optional: a hardware interface's calibration state (JSON, see the README), whose limits replace the URDF's",
    },
  ],
};
