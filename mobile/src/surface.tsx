// What a widget draws an image or a map on (src/client/widgets/surface.ts):
//   const surface = useSurface();
//   <SurfaceView surface={surface} style={…} />

import { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { PixelRatio, type StyleProp, type ViewStyle } from 'react-native';
import { Skia, SkiaPictureView, type SkPicture } from '@shopify/react-native-skia';

import type { Draw, Surface } from '../../src/client/widgets/surface.ts';
import { SkiaContext } from './context2d.ts';

export class PhoneSurface implements Surface {
  // The view's, while there is one
  show: ((picture: SkPicture) => void) | null = null;
  private latest: Draw | null = null;
  private width = 0;
  private height = 0;

  draw(draw: Draw): void {
    this.latest = draw;
    this.paint();
  }

  size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.paint();
  }

  paint(): void {
    const { width, height, latest, show } = this;
    if (!latest || !show || width === 0 || height === 0) {
      return;
    }
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
    // Skia's view is in the phone's units, the drawings in pixels
    const ratio = PixelRatio.get();
    canvas.save();
    canvas.scale(1 / ratio, 1 / ratio);
    const context = new SkiaContext(canvas);
    latest(context, width * ratio, height * ratio, ratio);
    context.end();
    canvas.restore();
    show(recorder.finishRecordingAsPicture());
  }
}

export function useSurface(): PhoneSurface {
  return useMemo(() => new PhoneSurface(), []);
}

export function SurfaceView({ surface, style }: { surface: PhoneSurface; style?: StyleProp<ViewStyle> }) {
  const [picture, setPicture] = useState<SkPicture | null>(null);
  useLayoutEffect(() => {
    surface.show = setPicture;
    surface.paint();
    return () => {
      surface.show = null;
    };
  }, [surface]);
  // It holds its images: not until the engine tidies up
  useEffect(() => () => picture?.dispose(), [picture]);
  return (
    <SkiaPictureView
      style={style}
      picture={picture ?? undefined}
      onLayout={({ nativeEvent: { layout } }) => surface.resize(layout.width, layout.height)}
    />
  );
}
