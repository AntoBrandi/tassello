// What a widget draws an image or a map on: a canvas of the page
// (useCanvasSurface), or a phone's (mobile/src/surface.tsx). It keeps the
// latest drawing, and draws it again when its size changes.

import { useEffect, useMemo, type RefObject } from 'react';

import type { Affine } from './affine.ts';

// As much of a canvas's context as phones have (mobile/src/context2d.ts)
export type Context2D = Pick<
  CanvasRenderingContext2D,
  | 'save'
  | 'restore'
  | 'translate'
  | 'rotate'
  | 'beginPath'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'arc'
  | 'rect'
  | 'fill'
  | 'stroke'
  | 'fillRect'
  | 'fillStyle'
  | 'strokeStyle'
  | 'lineWidth'
  | 'lineCap'
  | 'lineJoin'
  | 'setLineDash'
  | 'imageSmoothingEnabled'
  | 'textAlign'
  | 'textBaseline'
> & {
  // [bold] <size>px <family>
  font: string;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { width: number };
  // To the path, one rect
  clip(): void;
  setTransform(matrix: Pick<Affine, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>): void;
  drawImage(image: ImageBitmap, x: number, y: number, width?: number, height?: number): void;
};

// On a clear surface, in its pixels: ratio of them to each CSS pixel
export type Draw = (context: Context2D, width: number, height: number, ratio: number) => void;

export interface Surface {
  draw(draw: Draw): void;
  // In CSS pixels, none before it is laid out
  size(): { width: number; height: number };
}

export function useCanvasSurface(ref: RefObject<HTMLCanvasElement | null>): Surface {
  const [surface, repaint] = useMemo(() => {
    let latest: Draw | null = null;
    const paint = () => {
      const canvas = ref.current;
      const context = canvas?.getContext('2d');
      if (!canvas || !context || !latest) {
        return;
      }
      const ratio = window.devicePixelRatio || 1;
      const width = Math.round(canvas.clientWidth * ratio);
      const height = Math.round(canvas.clientHeight * ratio);
      if (width === 0 || height === 0) {
        return;
      }
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, width, height);
      latest(context as Context2D, width, height, ratio);
    };
    const made: Surface = {
      draw(draw) {
        latest = draw;
        paint();
      },
      size: () => ({ width: ref.current?.clientWidth ?? 0, height: ref.current?.clientHeight ?? 0 }),
    };
    return [made, paint] as const;
  }, [ref]);

  useEffect(() => {
    if (!ref.current) {
      return;
    }
    const observer = new ResizeObserver(repaint);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [ref, repaint]);

  return surface;
}
