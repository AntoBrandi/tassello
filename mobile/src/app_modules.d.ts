// What the widgets use of two of the app's modules. Not installed here: Skia
// alone, with its libraries for every system, takes over a gigabyte. The app
// checks these against them (test/panels.test.tsx there).

declare module '@shopify/react-native-skia' {
  import type { Component } from 'react';
  import type { ViewProps } from 'react-native';

  interface Disposable {
    dispose(): void;
  }
  export interface SkRect {
    x: number;
    y: number;
    width: number;
    height: number;
  }
  export type SkColor = Float32Array;
  export type SkPath = Disposable;
  export type SkPicture = Disposable;
  export type SkData = Disposable;
  export interface SkImage extends Disposable {
    width(): number;
    height(): number;
  }
  export interface SkPathBuilder extends Disposable {
    moveTo(x: number, y: number): unknown;
    lineTo(x: number, y: number): unknown;
    arcToOval(oval: SkRect, startDegrees: number, sweepDegrees: number, forceMoveTo: boolean): unknown;
    addRect(rect: SkRect): unknown;
    close(): unknown;
    build(): SkPath;
  }
  export interface SkPaint extends Disposable {
    setAntiAlias(on: boolean): void;
    setColor(color: SkColor): void;
    setStyle(style: PaintStyle): void;
    setStrokeWidth(width: number): void;
    setStrokeCap(cap: StrokeCap): void;
    setStrokeJoin(join: StrokeJoin): void;
  }
  export interface SkCanvas {
    save(): number;
    restore(): void;
    scale(x: number, y: number): void;
    concat(matrix: number[]): void;
    drawPath(path: SkPath, paint: SkPaint): void;
    drawImageRectOptions(
      image: SkImage,
      from: SkRect,
      to: SkRect,
      filter: FilterMode,
      mipmap: MipmapMode,
      paint?: SkPaint | null,
    ): void;
  }
  export enum PaintStyle {
    Fill,
    Stroke,
  }
  export enum StrokeCap {
    Butt,
    Round,
    Square,
  }
  export enum StrokeJoin {
    Miter,
    Round,
    Bevel,
  }
  export enum FilterMode {
    Nearest,
    Linear,
  }
  export enum MipmapMode {
    None,
    Nearest,
    Linear,
  }
  export const Skia: {
    Color(color: string): SkColor;
    Paint(): SkPaint;
    XYWHRect(x: number, y: number, width: number, height: number): SkRect;
    PathBuilder: { Make(): SkPathBuilder };
    PictureRecorder(): { beginRecording(bounds?: SkRect): SkCanvas; finishRecordingAsPicture(): SkPicture };
    Data: { fromBytes(bytes: Uint8Array): SkData };
    Image: { MakeImageFromEncoded(data: SkData): SkImage | null };
  };
  export class SkiaPictureView extends Component<ViewProps & { picture?: SkPicture }> {}
}

declare module 'react-native-gesture-handler' {
  import type { ComponentType, ReactNode } from 'react';

  export interface TouchData {
    id: number;
    // In the view, in its units
    x: number;
    y: number;
  }
  interface TouchEvent {
    changedTouches: TouchData[];
  }
  interface PanGestureConfig {
    minDistance?: number;
    onTouchesDown?: (event: TouchEvent) => void;
    onTouchesMove?: (event: TouchEvent) => void;
    onTouchesUp?: (event: TouchEvent) => void;
    onTouchesCancel?: (event: TouchEvent) => void;
    onFinalize?: () => void;
  }
  export type PanGesture = { readonly handlerTag: number };
  export function usePanGesture(config: PanGestureConfig): PanGesture;
  export const GestureDetector: ComponentType<{ gesture: PanGesture; children: ReactNode }>;
}
