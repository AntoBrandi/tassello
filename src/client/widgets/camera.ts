// Shows an image topic: raw (sensor_msgs/Image, compressed to JPEG by the
// server) or compressed (sensor_msgs/CompressedImage, passed through).

import { useCallback, useEffect, useRef, useState } from 'react';

import type { ImageTransport } from '../../shared/protocol.ts';
import { CameraIcon } from '../icons.tsx';
import { useConnection } from '../target.tsx';
import type { Surface } from './surface.ts';
import type { WidgetBase } from './types.ts';

export type Fit = 'contain' | 'cover' | 'fill';

export interface CameraConfig {
  topic: string;
  transport: ImageTransport;
  maxFps: number;
  quality: number;
  maxWidth: number;
  fit: Fit;
  showInfo: boolean;
}

// Without a frame for this long, a streaming image is shown as stalled
const STALE_MS = 3000;
// Window over which the frame rate is measured
const FPS_WINDOW_MS = 2000;

// Where an image goes on a surface, in its pixels
export function fitImage(
  image: { width: number; height: number },
  width: number,
  height: number,
  fit: Fit,
): { x: number; y: number; width: number; height: number } {
  if (fit === 'fill') {
    return { x: 0, y: 0, width, height };
  }
  const scale = (fit === 'contain' ? Math.min : Math.max)(width / image.width, height / image.height);
  const [w, h] = [image.width * scale, image.height * scale];
  return { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h };
}

interface Info {
  width: number;
  height: number;
  fps: number;
}

export interface CameraReading {
  // Shown over the image, e.g. why there is none
  overlay: { text: string; error: boolean } | null;
  // Its size and frame rate, once there is one
  info: string | null;
}

// Draws the topic's images on the surface
export function useCamera(config: CameraConfig, surface: Surface): CameraReading {
  const connection = useConnection();
  const latest = useRef<ImageBitmap | null>(null);
  const [status, setStatus] = useState({ state: 'waiting', message: 'Connecting…' });
  const [info, setInfo] = useState<Info | null>(null);
  const [stale, setStale] = useState(false);
  const lastFrameAt = useRef(0);

  const { transport, maxFps, quality, maxWidth, fit } = config;
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const draw = useCallback(
    () =>
      surface.draw((context, width, height) => {
        const image = latest.current;
        if (image) {
          const place = fitImage(image, width, height, fitRef.current);
          context.drawImage(image, place.x, place.y, place.width, place.height);
        }
      }),
    [surface],
  );
  useEffect(draw, [draw, fit]);

  const topic = config.topic.trim();
  useEffect(() => {
    setInfo(null);
    if (!topic) {
      setStatus({ state: 'error', message: 'No image topic: set one in edit mode' });
      return;
    }
    setStatus({ state: 'waiting', message: 'Connecting…' });
    const times: number[] = [];
    // A frame being decoded when the subscription changes is not to be drawn
    let current = true;
    const unsubscribe = connection.subscribeImage(
      { topic, transport, maxFps, quality, maxWidth },
      {
        status: (state, message) => setStatus({ state, message }),
        frame: async (file, { width: sourceWidth, height: sourceHeight }) => {
          const image = await createImageBitmap(file);
          if (!current) {
            image.close();
            return;
          }
          const previous = latest.current;
          latest.current = image;
          draw();
          previous?.close();
          const now = performance.now();
          lastFrameAt.current = now;
          times.push(now);
          while (times.length > 2 && now - times[0] > FPS_WINDOW_MS) {
            times.shift();
          }
          setStale(false);
          setInfo({
            width: sourceWidth || image.width,
            height: sourceHeight || image.height,
            fps: times.length > 1 ? ((times.length - 1) * 1000) / (now - times[0]) : 0,
          });
        },
      },
    );
    return () => {
      current = false;
      unsubscribe();
      const last = latest.current;
      latest.current = null;
      draw();
      last?.close();
    };
  }, [connection, topic, transport, maxFps, quality, maxWidth, draw]);

  useEffect(() => {
    const timer = setInterval(() => {
      setStale(lastFrameAt.current > 0 && performance.now() - lastFrameAt.current > STALE_MS);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  let overlay: string | null = null;
  if (status.state !== 'streaming') {
    overlay = status.message;
  } else if (stale) {
    overlay = `No image for ${Math.round((performance.now() - lastFrameAt.current) / 1000)} s`;
  }
  return {
    overlay: overlay === null ? null : { text: overlay, error: status.state === 'error' },
    info: info && `${info.width}×${info.height} · ${info.fps.toFixed(1)} fps`,
  };
}

export const camera: WidgetBase<CameraConfig> = {
  type: 'camera',
  name: 'Camera',
  description: 'Show an image topic, raw or compressed.',
  icon: CameraIcon,
  defaultSize: { w: 6, h: 4 },
  minSize: { w: 2, h: 2 },
  properties: [
    {
      key: 'topic',
      label: 'Topic',
      kind: 'topic',
      default: '',
      topicTypes: ['sensor_msgs/msg/Image', 'sensor_msgs/msg/CompressedImage'],
      placeholder: '/arm_camera/image_raw',
    },
    {
      key: 'transport',
      label: 'Transport',
      kind: 'select',
      default: 'auto',
      options: [
        { value: 'auto', label: 'Auto: the type the topic is published with' },
        { value: 'raw', label: 'Raw: sensor_msgs/Image' },
        { value: 'compressed', label: 'Compressed: <topic>/compressed' },
      ],
      help: 'Compressed images take far less bandwidth from the camera driver to the server',
    },
    { key: 'maxFps', label: 'Max frame rate', kind: 'number', default: 10, min: 0.1, max: 60, step: 1 },
    {
      key: 'maxWidth',
      label: 'Max width (raw images, px)',
      kind: 'number',
      default: 640,
      min: 0,
      max: 8192,
      step: 1,
      help: 'Wider raw images are scaled down before being sent. 0: full size',
    },
    {
      key: 'quality',
      label: 'JPEG quality (raw images)',
      kind: 'number',
      default: 75,
      min: 1,
      max: 100,
      step: 1,
    },
    {
      key: 'fit',
      label: 'Fit',
      kind: 'select',
      default: 'contain',
      options: [
        { value: 'contain', label: 'Whole image' },
        { value: 'cover', label: 'Fill the widget, cropped' },
        { value: 'fill', label: 'Stretch' },
      ],
    },
    { key: 'showInfo', label: 'Show size and frame rate', kind: 'boolean', default: true },
  ],
};
