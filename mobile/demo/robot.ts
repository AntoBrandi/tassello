// The demo robot: a small one on two wheels, driven by hand or to where it is
// sent, that stops at what it touches

import { Planner, type Point } from './planner.ts';
import { DOCK, touches, type Pose } from './world.ts';

export const RADIUS = 0.24;
export const WHEEL_RADIUS = 0.07;
export const WHEEL_SEPARATION = 0.34;
// Not commanded for this long, it stops
const WATCHDOG_S = 0.5;
const ACCELERATION = 1.2;
const TURNING = 4;
// On its way
const CRUISE = 0.55;
const TURN = 1.3;
const ARRIVED_M = 0.06;
const FACING = 0.05;

export const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

const towards = (now: number, wanted: number, most: number) => now + Math.min(Math.max(wanted - now, -most), most);

export class Robot {
  pose: Pose = { ...DOCK };
  linear = 0;
  angular = 0;
  // Of the left wheel and the right one
  readonly wheels: [number, number] = [0, 0];
  // Metres gone, and how full the battery is
  odometer = 0;
  battery = 0.86;
  // Held against something
  blocked = false;
  // What is left of the way
  way: Point[] = [];
  goal: Pose | null = null;
  // How it went: said once
  onArrived: (arrived: boolean) => void = () => {};
  private readonly planner = new Planner(RADIUS + 0.06);
  private commanded = { linear: 0, angular: 0, left: 0 };

  get docked(): boolean {
    return Math.hypot(this.pose.x - DOCK.x, this.pose.y - DOCK.y) < 0.12;
  }

  // By hand: it forgets where it was going
  drive(linear: number, angular: number): void {
    if (linear !== 0 || angular !== 0) {
      this.stop();
    }
    this.commanded = { linear, angular, left: WATCHDOG_S };
  }

  // false: there is no way there
  go(goal: Pose): boolean {
    this.stop();
    const way = this.planner.plan(this.pose, goal);
    if (way) {
      this.goal = goal;
      this.way = way.slice(1);
    }
    return way !== null;
  }

  stop(): void {
    if (this.goal) {
      this.goal = null;
      this.way = [];
      this.onArrived(false);
    }
  }

  step(dt: number): void {
    const wanted = this.goal ? this.follow(this.goal) : this.commanded;
    this.commanded.left -= dt;
    if (this.commanded.left <= 0) {
      this.commanded = { linear: 0, angular: 0, left: 0 };
    }
    this.linear = towards(this.linear, wanted.linear, ACCELERATION * dt);
    this.angular = towards(this.angular, wanted.angular, TURNING * dt);
    const { pose, linear, angular } = this;
    const yaw = pose.yaw + (angular * dt) / 2;
    const x = pose.x + linear * Math.cos(yaw) * dt;
    const y = pose.y + linear * Math.sin(yaw) * dt;
    // Away from what it touches it may go
    this.blocked = touches(x, y, RADIUS) && !(touches(pose.x, pose.y, RADIUS) && !touches(x, y, RADIUS - 0.02));
    if (this.blocked) {
      this.linear = 0;
    }
    this.pose = { x: this.blocked ? pose.x : x, y: this.blocked ? pose.y : y, yaw: wrap(pose.yaw + angular * dt) };
    const turned = (this.angular * WHEEL_SEPARATION) / 2;
    this.wheels[0] += ((this.linear - turned) * dt) / WHEEL_RADIUS;
    this.wheels[1] += ((this.linear + turned) * dt) / WHEEL_RADIUS;
    this.odometer += Math.abs(this.linear) * dt;
    this.battery = Math.min(Math.max(this.battery + (this.docked ? 0.0008 : -0.00006 - Math.abs(this.linear) * 0.0001) * dt, 0.15), 1);
  }

  private follow(goal: Pose): { linear: number; angular: number } {
    const { pose, way } = this;
    while (way.length > 1 && Math.hypot(way[0].x - pose.x, way[0].y - pose.y) < 0.12) {
      way.shift();
    }
    const [next] = way;
    const away = next ? Math.hypot(next.x - pose.x, next.y - pose.y) : 0;
    if (next && !(way.length === 1 && away < ARRIVED_M)) {
      const off = wrap(Math.atan2(next.y - pose.y, next.x - pose.x) - pose.yaw);
      const slow = way.length === 1 ? Math.max(away * 1.5, 0.1) : CRUISE;
      return {
        // Turned towards it first
        linear: Math.min(CRUISE, slow) * Math.max(0, Math.cos(off)) ** 4,
        angular: Math.min(Math.max(off * 3, -TURN), TURN),
      };
    }
    this.way = [];
    const left = wrap(goal.yaw - pose.yaw);
    if (Math.abs(left) > FACING) {
      return { linear: 0, angular: Math.sign(left) * Math.min(Math.max(Math.abs(left) * 2.5, 0.2), TURN) };
    }
    this.goal = null;
    this.onArrived(true);
    return { linear: 0, angular: 0 };
  }
}
