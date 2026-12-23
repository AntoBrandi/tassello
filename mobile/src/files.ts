// The robot's files, as they are: images, meshes

import { useEffect, useState } from 'react';
import { Skia } from '@shopify/react-native-skia';
import { host } from 'tassello/host';

import { RobotImage } from './context2d.ts';
import { setSignedOut } from './session.ts';

// Of a drawing (SVG), which has no pixels of its own: its longest side's
const DRAWN_SIZE = 1600;

// url: what the page would load, e.g. useApi().imageUrl(…), of this robot
export async function robotBytes(url: string): Promise<ArrayBuffer> {
  const { status, body } = await host.bytes(url);
  if (status === 401) {
    setSignedOut();
  }
  if (status !== 200) {
    throw new Error(status === 404 ? 'There is no such file' : `The robot answered ${status}`);
  }
  return body;
}

// null: not an image phones can read. close() it once no longer drawn.
export function decodeImage(bytes: Uint8Array): RobotImage | null {
  const data = Skia.Data.fromBytes(bytes);
  try {
    const image = Skia.Image.MakeImageFromEncoded(data);
    return image ? new RobotImage(image) : drawSvg(data);
  } finally {
    data.dispose();
  }
}

function drawSvg(data: Parameters<typeof Skia.SVG.MakeFromData>[0]): RobotImage | null {
  const svg = Skia.SVG.MakeFromData(data);
  if (!svg) {
    return null;
  }
  const [width, height] = [svg.width() || 300, svg.height() || 300];
  const scale = DRAWN_SIZE / Math.max(width, height);
  const surface = Skia.Surface.Make(Math.round(width * scale), Math.round(height * scale));
  if (!surface) {
    return null;
  }
  const canvas = surface.getCanvas();
  canvas.scale(scale, scale);
  canvas.drawSvg(svg, width, height);
  surface.flush();
  return new RobotImage(surface.makeImageSnapshot());
}

// An image of the robot's, loaded again when version changes, the one before
// shown meanwhile
export function useRobotImage(url: string | null, version = 0): { image: RobotImage | null; failed: boolean } {
  const [image, setImage] = useState<RobotImage | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setImage(null);
    setFailed(false);
  }, [url]);
  useEffect(() => {
    let current = true;
    if (url) {
      robotBytes(url)
        .then((bytes) => decodeImage(new Uint8Array(bytes)))
        .then(
          (next) => {
            if (!current) {
              next?.close();
              return;
            }
            setFailed(!next);
            setImage(next);
          },
          () => current && setFailed(true),
        );
    }
    return () => {
      current = false;
    };
  }, [url, version]);
  useEffect(() => () => image?.close(), [image]);
  return { image, failed };
}

// One of the phone's, of text, which the user chooses; null: none
export async function pickText(): Promise<{ name: string; text: string } | null> {
  const [file] = await host.pick();
  return file ? { name: file.name, text: await host.readText(file) } : null;
}
