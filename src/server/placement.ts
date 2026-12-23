// Puts what sensors saw where they were as they saw it: each message with its
// frame's pose at its stamp, by TF. TF comes on its own topic, often a little
// after what it places: a message waits for it, WAIT_MS at most, then goes by
// the latest. Where they are when it comes is not where they were: on a robot
// that turns, a scan would be off the walls.

import type { Transform } from './transforms.ts';
import { errorMessage, milliseconds, type Stamp } from './util.ts';

export const WAIT_MS = 250;
// Further behind than this, TF is not late: the clocks differ, or the frame
// is only sent as it moves
const LATE_MS = 1000;
// Messages waiting; one more, and the oldest waits no longer
const MAX_WAITING = 8;
const CHECK_MS = 10;
// TF's own topics are subscribed to with the first message's: frames it cannot
// find meanwhile are not errors yet
const TF_GRACE_MS = 2000;

export interface Placed {
  header: { frame_id: string; stamp?: Stamp };
}

export interface FramesAt {
  lookupTransform: (target: string, source: string, stamp: number | null) => { transform: Transform; behindMs: number };
}

export class Placement<Message extends Placed> {
  private readonly tf: FramesAt;
  private readonly frame: string;
  private readonly onPlaced: (message: Message, transform: Transform) => void;
  private readonly onError: (message: Message, error: string) => void;
  private readonly started = Date.now();
  private waiting: { message: Message; since: number }[] = [];
  private timer: NodeJS.Timeout | null = null;

  // In frame. Of messages placed at once only the last is given: the others
  // are past.
  constructor(
    tf: FramesAt,
    frame: string,
    onPlaced: (message: Message, transform: Transform) => void,
    onError: (message: Message, error: string) => void,
  ) {
    this.tf = tf;
    this.frame = frame;
    this.onPlaced = onPlaced;
    this.onError = onError;
  }

  add(message: Message): void {
    this.waiting.push({ message, since: Date.now() });
    this.check();
  }

  destroy(): void {
    this.waiting = [];
    this.check();
  }

  // The latest that can be placed, those before it forgotten
  private check(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const now = Date.now();
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const { message, since } = this.waiting[i];
      const last = now - since >= WAIT_MS || this.waiting.length - i > MAX_WAITING;
      const give = this.place(message, last, now);
      if (give) {
        this.waiting.splice(0, i + 1);
        give();
        break;
      }
    }
    if (this.waiting.length > 0 && !this.timer) {
      this.timer = setTimeout(() => this.check(), CHECK_MS);
    }
  }

  // Null to wait for TF
  private place(message: Message, last: boolean, now: number): (() => void) | null {
    const { frame_id, stamp } = message.header;
    // Not stamped: now
    const at = stamp && (stamp.sec !== 0 || stamp.nanosec !== 0) ? milliseconds(stamp) : null;
    try {
      const { transform, behindMs } = this.tf.lookupTransform(this.frame, frame_id, at);
      return behindMs > 0 && behindMs <= LATE_MS && !last ? null : () => this.onPlaced(message, transform);
    } catch (e) {
      const error = errorMessage(e);
      return now - this.started < TF_GRACE_MS ? () => {} : () => this.onError(message, error);
    }
  }
}
