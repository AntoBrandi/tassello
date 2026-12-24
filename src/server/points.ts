// Laser scans and point clouds for the Robot Viewer, as binary frames of
// points (POINTS_FORMAT): thinned and quantized on the server, which sends a
// page the latest once it drew the previous one, as the camera's images. Each
// message is placed by TF where its frame was as it was taken (placement.ts):
// its pose then, in the fixed frame, is sent with its points.

import type rclnodejs from 'rclnodejs';

import { packPoints } from '../shared/points.ts';
import { POINTS_FORMAT, type Pose3D, type PointsInfo, type PointsSubscribe } from '../shared/protocol.ts';
import { FrameStream } from './frame_stream.ts';
import { cloudToPoints, scanToPoints, type PointCloud2Message, type ScanMessage } from './point_encoding.ts';
import { Placement } from './placement.ts';
import { publishersQos } from './qos.ts';
import { poseOf, type Tf } from './tf.ts';
import { normalizeFrame } from './transforms.ts';
import { absoluteTopic, type Logger } from './util.ts';

const TYPES = {
  scan: 'sensor_msgs/msg/LaserScan',
  cloud: 'sensor_msgs/msg/PointCloud2',
} as const;

export type PointsOptions = Omit<PointsSubscribe, 'type' | 'id'>;

export function pointsStreamKey(options: PointsOptions): string {
  return JSON.stringify(['points', options.kind, options.topic, options.fixedFrame, options.maxPoints, options.channel]);
}

type Message = ScanMessage | PointCloud2Message;

export class PointsStream extends FrameStream {
  private readonly options: PointsOptions;
  private readonly releaseTf: () => void;
  // None without a fixed frame
  private readonly placement: Placement<Message> | null;
  private readonly topic: string;

  constructor(node: rclnodejs.Node, logger: Logger, tf: Tf, options: PointsOptions) {
    super(node, logger, `Points stream ${options.topic}`);
    this.options = options;
    this.topic = absoluteTopic(options.topic);
    this.releaseTf = tf.use();
    const fixedFrame = normalizeFrame(options.fixedFrame);
    this.placement = fixedFrame
      ? new Placement<Message>(
          tf,
          fixedFrame,
          (message, transform) => this.offerPoints(message, poseOf(transform), null),
          (message, error) => this.offerPoints(message, null, `Cannot place ${this.topic} in "${fixedFrame}": ${error}`),
        )
      : null;
    this.retryUntil(() => this.subscribePoints());
  }

  destroy(): void {
    super.destroy();
    this.placement?.destroy();
    this.releaseTf();
  }

  // Waits for a publisher, to subscribe with a QoS matching it: sensors are
  // usually best effort
  private subscribePoints(): boolean {
    const type = TYPES[this.options.kind];
    const match = publishersQos(this.node, this.topic, type, 1);
    if (!('qos' in match)) {
      this.setState(match.state, match.message);
      return false;
    }
    // Its failure is the stream's error
    if (!this.subscribe(type, this.topic, match.qos, (message) => this.onMessage(message as Message))) {
      return true;
    }
    this.setState('waiting', `Waiting for messages on ${this.topic}`);
    return true;
  }

  private onMessage(message: Message): void {
    if (this.placement) {
      this.placement.add(message);
    } else {
      this.offerPoints(message, null, 'No fixed frame');
    }
  }

  private offerPoints(message: Message, pose: Pose3D | null, error: string | null): void {
    this.offer(async () => this.encode(message, normalizeFrame(message.header.frame_id), pose, error));
  }

  private encode(message: Message, frameId: string, pose: Pose3D | null, error: string | null) {
    const { kind, maxPoints, channel } = this.options;
    const extracted = error
      ? null
      : kind === 'scan'
        ? scanToPoints(message as ScanMessage, maxPoints, channel)
        : cloudToPoints(message as PointCloud2Message, maxPoints, channel);
    const { data, layout } = packPoints(extracted?.positions ?? new Float32Array(0), extracted?.count ?? 0, extracted?.channel ?? null);
    const source =
      kind === 'scan'
        ? (message as ScanMessage).ranges.length
        : (message as PointCloud2Message).width * (message as PointCloud2Message).height;
    this.description =
      extracted && extracted.count < source
        ? `${extracted.count} of ${source} points, in ${frameId}`
        : `${extracted?.count ?? 0} points, in ${frameId}`;
    const meta: PointsInfo = { ...layout, frameId, pose, error, source };
    return {
      data: Buffer.from(data.buffer, data.byteOffset, data.byteLength),
      format: POINTS_FORMAT as 2,
      width: 0,
      height: 0,
      meta,
    };
  }
}
