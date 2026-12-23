// A canvas's context (src/client/widgets/surface.ts) on Skia: what the page's
// drawings are made with, on phones. The transform is that of when a path is
// drawn: they do not change it while they make one.

import {
  ClipOp,
  FilterMode,
  MipmapMode,
  PaintStyle,
  Skia,
  StrokeCap,
  StrokeJoin,
  type SkCanvas,
  type SkColor,
  type SkFont,
  type SkImage,
  type SkPaint,
  type SkPath,
  type SkPathBuilder,
  type SkRect,
} from '@shopify/react-native-skia';

import { Affine } from '../../src/client/widgets/affine.ts';
import type { Context2D } from '../../src/client/widgets/surface.ts';

// What createImageBitmap makes on a phone (browser.ts)
export class RobotImage {
  readonly image: SkImage;
  readonly width: number;
  readonly height: number;

  constructor(image: SkImage) {
    this.image = image;
    this.width = image.width();
    this.height = image.height();
  }

  // Those drawn keep it until they are gone
  close(): void {
    this.image.dispose();
  }
}

const CAPS = { butt: StrokeCap.Butt, round: StrokeCap.Round, square: StrokeCap.Square };
const JOINS = { miter: StrokeJoin.Miter, round: StrokeJoin.Round, bevel: StrokeJoin.Bevel };

const colors = new Map<string, SkColor>();
function colorOf(style: unknown): SkColor {
  if (typeof style !== 'string') {
    throw new TypeError('Phones draw in colours only');
  }
  let color = colors.get(style);
  if (!color) {
    color = Skia.Color(style);
    colors.set(style, color);
  }
  return color;
}

// As the page writes them, [bold] <size>px <family>: the phone's own two
const fonts = new Map<string, SkFont>();
function fontOf(css: string): SkFont {
  let font = fonts.get(css);
  if (!font) {
    const [, bold, size, family] = /^(bold |600 )?([\d.]+)px (.*)$/.exec(css) ?? [null, '', '10', ''];
    const face = Skia.FontMgr.System().matchFamilyStyle(/mono/i.test(family) ? 'monospace' : 'sans-serif', { weight: bold ? 700 : 400 });
    font = Skia.Font(face, Number(size));
    font.setSubpixel(true);
    fonts.set(css, font);
  }
  return font;
}

const toDegrees = (radians: number) => (radians * 180) / Math.PI;

interface State {
  matrix: Affine;
  fillStyle: Context2D['fillStyle'];
  strokeStyle: Context2D['strokeStyle'];
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  imageSmoothingEnabled: boolean;
  font: string;
  textAlign: CanvasTextAlign;
  textBaseline: CanvasTextBaseline;
  // In the canvas's units
  clipped: SkRect | null;
}

export class SkiaContext implements Context2D, State {
  matrix = new Affine();
  fillStyle: Context2D['fillStyle'] = '#000';
  strokeStyle: Context2D['strokeStyle'] = '#000';
  lineWidth = 1;
  lineCap: CanvasLineCap = 'butt';
  lineJoin: CanvasLineJoin = 'miter';
  imageSmoothingEnabled = true;
  font = '10px sans-serif';
  textAlign: CanvasTextAlign = 'start';
  textBaseline: CanvasTextBaseline = 'alphabetic';
  clipped: SkRect | null = null;

  private readonly canvas: SkCanvas;
  private readonly paint: SkPaint;
  private readonly saved: State[] = [];
  private builder: SkPathBuilder = Skia.PathBuilder.Make();
  private path: SkPath | null = null;
  // Whether the path has a point to go on from
  private started = false;
  private latestRect: SkRect | null = null;

  constructor(canvas: SkCanvas) {
    this.canvas = canvas;
    this.paint = Skia.Paint();
    this.paint.setAntiAlias(true);
  }

  save(): void {
    const { matrix, fillStyle, strokeStyle, lineWidth, lineCap, lineJoin, imageSmoothingEnabled } = this;
    const { font, textAlign, textBaseline, clipped } = this;
    this.saved.push({
      matrix,
      fillStyle,
      strokeStyle,
      lineWidth,
      lineCap,
      lineJoin,
      imageSmoothingEnabled,
      font,
      textAlign,
      textBaseline,
      clipped,
    });
  }

  restore(): void {
    Object.assign(this, this.saved.pop());
  }

  translate(x: number, y: number): void {
    this.matrix = this.matrix.translate(x, y);
  }

  rotate(angle: number): void {
    this.matrix = this.matrix.rotate(angle);
  }

  setTransform({ a, b, c, d, e, f }: Pick<Affine, 'a' | 'b' | 'c' | 'd' | 'e' | 'f'>): void {
    this.matrix = new Affine(a, b, c, d, e, f);
  }

  beginPath(): void {
    this.builder.dispose();
    this.builder = Skia.PathBuilder.Make();
    this.started = false;
    this.changed();
  }

  moveTo(x: number, y: number): void {
    this.builder.moveTo(x, y);
    this.started = true;
    this.changed();
  }

  // The first point of a path is where it starts, however it is given
  lineTo(x: number, y: number): void {
    if (!this.started) {
      this.moveTo(x, y);
      return;
    }
    this.builder.lineTo(x, y);
    this.changed();
  }

  closePath(): void {
    this.builder.close();
    this.changed();
  }

  arc(x: number, y: number, radius: number, from: number, to: number): void {
    const oval = Skia.XYWHRect(x - radius, y - radius, 2 * radius, 2 * radius);
    const sweep = Math.min(2 * Math.PI, to - from);
    // In halves: Skia takes a whole turn as none
    this.builder.arcToOval(oval, toDegrees(from), toDegrees(sweep / 2), !this.started);
    this.builder.arcToOval(oval, toDegrees(from + sweep / 2), toDegrees(sweep / 2), false);
    this.started = true;
    this.changed();
  }

  rect(x: number, y: number, width: number, height: number): void {
    this.latestRect = Skia.XYWHRect(x, y, width, height);
    this.builder.addRect(this.latestRect);
    this.started = true;
    this.changed();
  }

  // To the latest rect, nothing turned; not within another
  clip(): void {
    const { matrix, latestRect: rect } = this;
    if (rect) {
      const from = matrix.apply({ x: rect.x, y: rect.y });
      const to = matrix.apply({ x: rect.x + rect.width, y: rect.y + rect.height });
      this.clipped = Skia.XYWHRect(from.x, from.y, to.x - from.x, to.y - from.y);
    }
  }

  measureText(text: string): { width: number } {
    return { width: fontOf(this.font).getTextWidth(text) };
  }

  fillText(text: string, x: number, y: number): void {
    const font = fontOf(this.font);
    const { textAlign, textBaseline } = this;
    const { ascent, descent } = font.getMetrics();
    const left = textAlign === 'center' ? x - font.getTextWidth(text) / 2 : textAlign === 'right' ? x - font.getTextWidth(text) : x;
    const down = textBaseline === 'middle' ? -(ascent + descent) / 2 : textBaseline === 'top' ? -ascent : 0;
    this.paint.setStyle(PaintStyle.Fill);
    this.paint.setColor(colorOf(this.fillStyle));
    this.placed(() => this.canvas.drawText(text, left, y + down, this.paint, font));
  }

  fill(): void {
    this.paint.setStyle(PaintStyle.Fill);
    this.paint.setColor(colorOf(this.fillStyle));
    this.drawPath();
  }

  stroke(): void {
    this.paint.setStyle(PaintStyle.Stroke);
    this.paint.setColor(colorOf(this.strokeStyle));
    this.paint.setStrokeWidth(this.lineWidth);
    this.paint.setStrokeCap(CAPS[this.lineCap]);
    this.paint.setStrokeJoin(JOINS[this.lineJoin]);
    this.drawPath();
  }

  drawImage(bitmap: ImageBitmap, x: number, y: number, width = bitmap.width, height = bitmap.height): void {
    const { image } = bitmap as unknown as RobotImage;
    const smooth = this.imageSmoothingEnabled;
    this.placed(() =>
      this.canvas.drawImageRectOptions(
        image,
        Skia.XYWHRect(0, 0, bitmap.width, bitmap.height),
        Skia.XYWHRect(x, y, width, height),
        smooth ? FilterMode.Linear : FilterMode.Nearest,
        smooth ? MipmapMode.Linear : MipmapMode.None,
        null,
      ),
    );
  }

  // Once the drawing is done
  end(): void {
    this.changed();
    this.builder.dispose();
    this.paint.dispose();
  }

  private changed(): void {
    this.path?.dispose();
    this.path = null;
  }

  private drawPath(): void {
    const path = (this.path ??= this.builder.build());
    this.placed(() => this.canvas.drawPath(path, this.paint));
  }

  private placed(draw: () => void): void {
    const { a, b, c, d, e, f } = this.matrix;
    this.canvas.save();
    if (this.clipped) {
      this.canvas.clipRect(this.clipped, ClipOp.Intersect, true);
    }
    this.canvas.concat([a, c, e, b, d, f, 0, 0, 1]);
    draw();
    this.canvas.restore();
  }
}
