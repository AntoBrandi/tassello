// A minimal TF tree: the transform of each frame from its parent, as /tf and
// /tf_static give them, and their composition. The dashboard shows where things
// are now, by the latest; what a sensor saw goes where the sensor was then, by
// the last seconds' (HISTORY_MS), interpolated.

export interface Vector3 {
  x: number;
  y: number;
  z: number;
}

export interface Quaternion {
  x: number;
  y: number;
  z: number;
  w: number;
}

// The pose of a child frame in its parent
export interface Transform {
  translation: Vector3;
  rotation: Quaternion;
}

export const IDENTITY: Transform = {
  translation: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
};

function multiply(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function conjugate(q: Quaternion): Quaternion {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function rotate(q: Quaternion, v: Vector3): Vector3 {
  const r = multiply(multiply(q, { ...v, w: 0 }), conjugate(q));
  return { x: r.x, y: r.y, z: r.z };
}

// a then b: the pose in a's parent of a frame whose pose in a is b
export function compose(a: Transform, b: Transform): Transform {
  const t = rotate(a.rotation, b.translation);
  return {
    translation: { x: a.translation.x + t.x, y: a.translation.y + t.y, z: a.translation.z + t.z },
    rotation: multiply(a.rotation, b.rotation),
  };
}

// A point given in a frame, in its parent: t is the frame's pose in it
export function transformPoint(t: Transform, p: Vector3): Vector3 {
  const r = rotate(t.rotation, p);
  return { x: r.x + t.translation.x, y: r.y + t.translation.y, z: r.z + t.translation.z };
}

export function invert(a: Transform): Transform {
  const rotation = conjugate(a.rotation);
  const t = rotate(rotation, a.translation);
  return { translation: { x: -t.x, y: -t.y, z: -t.z }, rotation };
}

// Rotation about z, in radians
export function yawOf(q: Quaternion): number {
  return Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
}

export function normalizeFrame(frame: string): string {
  return frame.trim().replace(/^\/+/, '');
}

interface Link {
  parent: string;
  // The latest
  transform: Transform;
  // ms since the epoch, null for static transforms
  receivedAt: number | null;
  // By stamp, in ms of the robot's clock; empty for static transforms
  history: { stamp: number; transform: Transform }[];
}

export const HISTORY_MS = 3000;

// Between a (0) and b (1). The quaternions' line, normalized, is their arc but
// for less than what a sensor sees, this close to each other.
function between(a: Transform, b: Transform, ratio: number): Transform {
  const mix = (from: number, to: number) => from + (to - from) * ratio;
  const [p, q] = [a.rotation, b.rotation];
  // q and -q are the same rotation: the closest to p
  const sign = p.x * q.x + p.y * q.y + p.z * q.z + p.w * q.w < 0 ? -1 : 1;
  const r = { x: mix(p.x, sign * q.x), y: mix(p.y, sign * q.y), z: mix(p.z, sign * q.z), w: mix(p.w, sign * q.w) };
  const length = Math.hypot(r.x, r.y, r.z, r.w) || 1;
  return {
    translation: {
      x: mix(a.translation.x, b.translation.x),
      y: mix(a.translation.y, b.translation.y),
      z: mix(a.translation.z, b.translation.z),
    },
    rotation: { x: r.x / length, y: r.y / length, z: r.z / length, w: r.w / length },
  };
}

// The link's transform at the stamp; the latest if it knows of none then
function transformAt({ transform, history }: Link, stamp: number | null): Transform {
  if (stamp === null || history.length === 0 || stamp < history[0].stamp || stamp >= history.at(-1)!.stamp) {
    return transform;
  }
  let i = history.length - 2;
  while (history[i].stamp > stamp) {
    i--;
  }
  const [a, b] = [history[i], history[i + 1]];
  return between(a.transform, b.transform, (stamp - a.stamp) / (b.stamp - a.stamp));
}

// Long chains are surely loops: TF trees are a few levels deep
const MAX_DEPTH = 100;

export class TfTree {
  // By child frame: a frame has one parent
  private readonly links = new Map<string, Link>();

  // stamp: of the transform, in ms of the robot's clock; without it, and for
  // static ones, only the latest is known
  set(parent: string, child: string, transform: Transform, receivedAt: number | null, stamp: number | null = null): void {
    child = normalizeFrame(child);
    parent = normalizeFrame(parent);
    const known = this.links.get(child);
    const history = known?.parent === parent ? known.history : [];
    if (stamp !== null && receivedAt !== null) {
      // Time went back, e.g. a bag played again: what came after is of before
      while (history.length > 0 && history.at(-1)!.stamp >= stamp) {
        history.pop();
      }
      history.push({ stamp, transform });
      // Not at each: once twice too long
      if (history[0].stamp < stamp - 2 * HISTORY_MS) {
        history.splice(0, history.findIndex((then) => then.stamp >= stamp - HISTORY_MS));
      }
    }
    this.links.set(child, { parent, transform, receivedAt, history });
  }

  clear(): void {
    this.links.clear();
  }

  // Every frame, with its parent (null for the roots) and, if dynamic, when
  // its transform arrived; by name
  frames(): { name: string; parent: string | null; receivedAt: number | null }[] {
    const frames = new Map<string, { name: string; parent: string | null; receivedAt: number | null }>();
    for (const [name, link] of this.links) {
      frames.set(name, { name, parent: link.parent, receivedAt: link.receivedAt });
    }
    for (const link of this.links.values()) {
      if (!frames.has(link.parent)) {
        frames.set(link.parent, { name: link.parent, parent: null, receivedAt: null });
      }
    }
    return [...frames.values()].sort((a, b) => a.name.localeCompare(b.name));
  }

  // The pose of source in target, now or at a stamp, and the age of the oldest
  // dynamic transform it is made of. Throws if they are not connected.
  // behindMs: how far the transforms are from reaching the stamp, 0 once they
  // do; meanwhile the latest stand in for them.
  lookup(target: string, source: string, now: number, stamp: number | null = null): { transform: Transform; ageMs: number; behindMs: number } {
    target = normalizeFrame(target);
    source = normalizeFrame(source);
    const up = this.toRoot(source);
    const down = this.toRoot(target);
    if (up.root !== down.root) {
      for (const frame of [target, source]) {
        if (!this.exists(frame)) {
          throw new Error(`Frame "${frame}" does not exist`);
        }
      }
      throw new Error(`"${target}" and "${source}" are not connected`);
    }
    // Up to their lowest common ancestor only: above it, the transforms (and
    // their age) do not matter
    while (up.links.length > 0 && up.links.at(-1) === down.links.at(-1)) {
      up.links.pop();
      down.links.pop();
    }
    const links = [...up.links, ...down.links];
    const chain = (part: Link[]) => part.reduce((transform, link) => compose(transformAt(link, stamp), transform), IDENTITY);
    return {
      transform: compose(invert(chain(down.links)), chain(up.links)),
      ageMs: Math.max(0, ...links.map((link) => (link.receivedAt === null ? 0 : now - link.receivedAt))),
      behindMs: stamp === null ? 0 : Math.max(0, ...links.map((link) => (link.history.length === 0 ? 0 : stamp - link.history.at(-1)!.stamp))),
    };
  }

  private exists(frame: string): boolean {
    if (this.links.has(frame)) {
      return true;
    }
    for (const link of this.links.values()) {
      if (link.parent === frame) {
        return true;
      }
    }
    return false;
  }

  // The links from frame up to the root of its tree
  private toRoot(frame: string): { root: string; links: Link[] } {
    const links: Link[] = [];
    let current = frame;
    for (let link = this.links.get(current); link; link = this.links.get(current)) {
      if (links.length === MAX_DEPTH) {
        throw new Error(`The TF tree above "${frame}" loops`);
      }
      links.push(link);
      current = link.parent;
    }
    return { root: current, links };
  }
}
