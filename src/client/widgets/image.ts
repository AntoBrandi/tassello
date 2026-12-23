// The image viewer but for its drawing: its properties, and which image it
// shows, again every few seconds if asked

import { useEffect, useState } from 'react';

import { ImageIcon } from '../icons.tsx';
import { useApi } from '../target.tsx';
import type { WidgetBase } from './types.ts';

export interface ImageConfig {
  image: string;
  fit: 'contain' | 'cover' | 'fill';
  refreshSeconds: number;
}

// url: null if it has none to show, whose problem says why. version: grows
// each time it is to be loaded again.
export function useImage({ image, refreshSeconds }: ImageConfig): {
  url: string | null;
  version: number;
  problem: { text: string; error: boolean } | null;
} {
  const url = useApi().imageUrl(image);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!url || refreshSeconds <= 0) {
      return;
    }
    const timer = setInterval(() => setVersion((v) => v + 1), refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [url, refreshSeconds]);
  const problem = !image.trim()
    ? { text: 'No image: choose one in edit mode', error: false }
    : !url
      ? { text: `“${image}” is not a path (/…, ~/…, package://…)`, error: true }
      : null;
  return { url, version, problem };
}

export const image: WidgetBase<ImageConfig> = {
  type: 'image',
  name: 'Image Viewer',
  description: 'A static image: a file of the robot, or one uploaded from here.',
  icon: ImageIcon,
  defaultSize: { w: 5, h: 4 },
  minSize: { w: 1, h: 1 },
  properties: [
    {
      key: 'image',
      label: 'Image',
      kind: 'image',
      default: '',
      help: 'A file of the robot (/…, ~/…, package://…), or upload one from this device',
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
    {
      key: 'refreshSeconds',
      label: 'Reload every (s)',
      kind: 'number',
      default: 0,
      min: 0,
      step: 1,
      help: 'For an image the robot updates. 0: never',
    },
  ],
};
