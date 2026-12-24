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
  export type SkTypeface = Disposable;
  export interface SkFont extends Disposable {
    getTextWidth(text: string): number;
    getMetrics(): { ascent: number; descent: number };
    getGlyphIDs(text: string): number[];
    setSubpixel(subpixel: boolean): void;
    setEmbolden(embolden: boolean): void;
  }
  export type SkColor = Float32Array;
  export type SkPath = Disposable;
  export type SkPathEffect = Disposable;
  export type SkPicture = Disposable;
  export type SkData = Disposable;
  export interface SkImage extends Disposable {
    width(): number;
    height(): number;
    readPixels(x: number, y: number, info: { width: number; height: number; colorType: ColorType; alphaType: AlphaType }): Uint8Array | Float32Array | null;
  }
  export enum ColorType {
    RGBA_8888,
  }
  export enum AlphaType {
    Unpremul,
  }
  export interface SkSVG {
    width(): number;
    height(): number;
  }
  export interface SkSurface extends Disposable {
    getCanvas(): SkCanvas;
    flush(): void;
    makeImageSnapshot(): SkImage;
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
    setPathEffect(effect: SkPathEffect | null): void;
  }
  export interface SkCanvas {
    save(): number;
    restore(): void;
    scale(x: number, y: number): void;
    concat(matrix: number[]): void;
    drawPath(path: SkPath, paint: SkPaint): void;
    drawRect(rect: SkRect, paint: SkPaint): void;
    drawText(text: string, x: number, y: number, paint: SkPaint, font: SkFont): void;
    clipRect(rect: SkRect, op: ClipOp, antiAlias: boolean): void;
    drawSvg(svg: SkSVG, width?: number, height?: number): void;
    drawImageRectOptions(
      image: SkImage,
      from: SkRect,
      to: SkRect,
      filter: FilterMode,
      mipmap: MipmapMode,
      paint?: SkPaint | null,
    ): void;
  }
  export interface SkParagraph extends Disposable {
    layout(width: number): void;
    paint(canvas: SkCanvas, x: number, y: number): void;
    getLongestLine(): number;
    getLineMetrics(): { baseline: number }[];
  }
  // Its types give it a dispose() it has not
  export interface SkParagraphBuilder {
    pushStyle(style: { color?: SkColor; fontFamilies?: string[]; fontSize?: number; fontStyle?: { weight?: number } }): SkParagraphBuilder;
    addText(text: string): SkParagraphBuilder;
    build(): SkParagraph;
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
  export enum ClipOp {
    Difference,
    Intersect,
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
    PathEffect: { MakeDash(intervals: number[], phase?: number): SkPathEffect };
    PictureRecorder(): { beginRecording(bounds?: SkRect): SkCanvas; finishRecordingAsPicture(): SkPicture };
    Font(typeface?: SkTypeface, size?: number): SkFont;
    FontMgr: { System(): { matchFamilyStyle(name: string, style: { weight?: number }): SkTypeface } };
    ParagraphBuilder: { Make(): SkParagraphBuilder };
    Data: { fromBytes(bytes: Uint8Array): SkData };
    Image: { MakeImageFromEncoded(data: SkData): SkImage | null };
    SVG: { MakeFromData(data: SkData): SkSVG | null };
    Surface: { Make(width: number, height: number): SkSurface | null };
  };
  export class SkiaPictureView extends Component<ViewProps & { picture?: SkPicture }> {}
}

declare module 'react-native-gesture-handler' {
  import type { ComponentType, ReactNode } from 'react';
  import type { StyleProp, ViewStyle } from 'react-native';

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
    // How far it goes to be one, and not to be
    activeOffsetX?: [number, number];
    failOffsetY?: [number, number];
    onTouchesDown?: (event: TouchEvent) => void;
    onTouchesMove?: (event: TouchEvent) => void;
    onTouchesUp?: (event: TouchEvent) => void;
    onTouchesCancel?: (event: TouchEvent) => void;
    onFinalize?: () => void;
  }
  export type PanGesture = { readonly handlerTag: number };
  export function usePanGesture(config: PanGestureConfig): PanGesture;
  // Of what is over the panels: a modal's window is another
  export const GestureHandlerRootView: ComponentType<{ style?: StyleProp<ViewStyle>; children?: ReactNode }>;
  export const GestureDetector: ComponentType<{ gesture: PanGesture; children: ReactNode }>;
}
