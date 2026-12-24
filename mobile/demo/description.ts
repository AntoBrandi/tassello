// The demo robot's body, as a URDF, and where its frames are

import { compose, IDENTITY, invert, type Transform } from '../../src/server/transforms.ts';
import { CAMERA } from './camera.ts';
import { RADIUS, WHEEL_RADIUS, WHEEL_SEPARATION, type Robot } from './robot.ts';

export const LIDAR = { x: 0.1, z: 0.33 };

const cylinder = (radius: number, length: number, z = 0) =>
  `<origin xyz="0 0 ${z}"/><geometry><cylinder radius="${radius}" length="${length}"/></geometry>`;
const box = (x: number, y: number, z: number, at = '0 0 0') => `<origin xyz="${at}"/><geometry><box size="${x} ${y} ${z}"/></geometry>`;
const visual = (shape: string, color: string) => `<visual>${shape}<material name="${color}"/></visual>`;
const fixed = (child: string, parent: string, xyz: string) =>
  `<joint name="${child}_joint" type="fixed"><parent link="${parent}"/><child link="${child}"/><origin xyz="${xyz}"/></joint>`;
const wheel = (side: 'left' | 'right') => {
  const y = ((side === 'left' ? 1 : -1) * WHEEL_SEPARATION) / 2;
  return `<link name="wheel_${side}"><visual><origin rpy="1.5708 0 0"/><geometry><cylinder radius="${WHEEL_RADIUS}" length="0.035"/></geometry>
    <material name="dark"/></visual>${visual(box(0.1, 0.037, 0.02), 'light')}</link>
  <joint name="wheel_${side}_joint" type="continuous"><parent link="base_link"/><child link="wheel_${side}"/><origin xyz="0 ${y} 0"/><axis xyz="0 1 0"/></joint>`;
};

export const URDF = `<robot name="demo">
  <material name="dark"><color rgba="0.16 0.18 0.22 1"/></material>
  <material name="light"><color rgba="0.92 0.94 0.96 1"/></material>
  <material name="accent"><color rgba="0.23 0.47 0.94 1"/></material>
  <link name="base_footprint"/>
  <link name="base_link">${visual(cylinder(RADIUS, 0.1, 0.05), 'light')}${visual(cylinder(RADIUS + 0.004, 0.02, 0.06), 'accent')}
    ${visual(cylinder(RADIUS - 0.03, 0.03, 0.115), 'dark')}</link>
  ${fixed('base_link', 'base_footprint', `0 0 ${WHEEL_RADIUS}`)}
  ${wheel('left')}
  ${wheel('right')}
  <link name="mast">${visual(cylinder(0.025, 0.4, 0.2), 'dark')}</link>
  ${fixed('mast', 'base_link', '-0.06 0 0.13')}
  <link name="lidar">${visual(cylinder(0.05, 0.05), 'accent')}</link>
  ${fixed('lidar', 'base_link', `${LIDAR.x} 0 ${LIDAR.z - WHEEL_RADIUS}`)}
  <link name="lidar_support">${visual(cylinder(0.04, 0.12), 'dark')}</link>
  ${fixed('lidar_support', 'base_link', `${LIDAR.x} 0 0.18`)}
  <link name="camera">${visual(box(0.05, 0.16, 0.05), 'light')}${visual(box(0.01, 0.12, 0.03, '0.025 0 0'), 'dark')}</link>
  ${fixed('camera', 'base_link', `${CAMERA.x - 0.12} 0 ${CAMERA.z - WHEEL_RADIUS}`)}
</robot>`;

const at = (x: number, y: number, z: number): Transform => ({ translation: { x, y, z }, rotation: IDENTITY.rotation });
const about = (transform: Transform, axis: 'y' | 'z', angle: number): Transform => ({
  ...transform,
  rotation: { x: 0, y: 0, z: 0, w: Math.cos(angle / 2), [axis]: Math.sin(angle / 2) },
});

interface Frame {
  parent: string | null;
  // Where it is in it
  transform: Transform;
  fixed: boolean;
}

export function framesOf({ pose, wheels }: Robot): Map<string, Frame> {
  const still = (parent: string, transform: Transform) => ({ parent, transform, fixed: true });
  const moving = (parent: string, transform: Transform) => ({ parent, transform, fixed: false });
  return new Map<string, Frame>([
    ['map', { parent: null, transform: IDENTITY, fixed: true }],
    ['odom', moving('map', IDENTITY)],
    ['base_footprint', moving('odom', about(at(pose.x, pose.y, 0), 'z', pose.yaw))],
    ['base_link', still('base_footprint', at(0, 0, WHEEL_RADIUS))],
    ['wheel_left', moving('base_link', about(at(0, WHEEL_SEPARATION / 2, 0), 'y', wheels[0]))],
    ['wheel_right', moving('base_link', about(at(0, -WHEEL_SEPARATION / 2, 0), 'y', wheels[1]))],
    ['mast', still('base_link', at(-0.06, 0, 0.13))],
    ['lidar_support', still('base_link', at(LIDAR.x, 0, 0.18))],
    ['lidar', still('base_link', at(LIDAR.x, 0, LIDAR.z - WHEEL_RADIUS))],
    ['camera', still('base_link', at(CAMERA.x - 0.12, 0, CAMERA.z - WHEEL_RADIUS))],
  ]);
}

// The pose of a frame in another; null: there is no such frame
export function lookup(robot: Robot, target: string, source: string): Transform | null {
  const frames = framesOf(robot);
  const inMap = (name: string): Transform | null => {
    let transform = IDENTITY;
    for (let frame: string | null = name; frame !== null; ) {
      const found = frames.get(frame);
      if (!found) {
        return null;
      }
      transform = compose(found.transform, transform);
      frame = found.parent;
    }
    return transform;
  };
  const [to, from] = [inMap(target), inMap(source)];
  return to && from && compose(invert(to), from);
}
