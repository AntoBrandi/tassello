// A page's elements, as far as three.js and the viewer use them: a canvas
// drawn on with Skia, an image of the robot's, a label's words, and what the
// controls hear the pointers on. Those three.js draws have their pixels as
// data, which the app's WebGL takes.

import { Skia, type SkSurface } from '@shopify/react-native-skia';

import { pixelsOf, SkiaContext, type RobotImage } from '../context2d.ts';
import { decodeImage, robotBytes } from '../files.ts';

export class PageElement {
  readonly style: Record<string, string> = {};
  className = '';
  textContent = '';
  // In no page
  readonly parentNode = null;
  readonly ownerDocument: { defaultView: { Element: typeof PageElement } } = { defaultView: { Element: PageElement } };
  private readonly listeners = new Map<string, Set<(event: never) => void>>();

  addEventListener(type: string, listener: (event: never) => void): void {
    this.listeners.set(type, (this.listeners.get(type) ?? new Set()).add(listener));
  }

  removeEventListener(type: string, listener: (event: never) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  setAttribute(): void {}

  remove(): void {}

  protected tell(type: string, event: object): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) {
      listener.call(this, event as never);
    }
  }
}

// 2D only
export class PageCanvas extends PageElement {
  private size = { width: 300, height: 150 };
  private surface: SkSurface | null = null;
  private context: SkiaContext | null = null;

  get width(): number {
    return this.size.width;
  }

  set width(width: number) {
    this.resize(width, this.size.height);
  }

  get height(): number {
    return this.size.height;
  }

  set height(height: number) {
    this.resize(this.size.width, height);
  }

  getContext(kind: string): SkiaContext | null {
    if (kind !== '2d') {
      return null;
    }
    if (!this.context) {
      this.surface = Skia.Surface.Make(this.size.width, this.size.height);
      this.context = this.surface && new SkiaContext(this.surface.getCanvas());
    }
    return this.context;
  }

  get data(): Uint8Array | null {
    if (!this.surface) {
      return null;
    }
    this.surface.flush();
    const image = this.surface.makeImageSnapshot();
    try {
      return pixelsOf(image);
    } finally {
      image.dispose();
    }
  }

  // Clear, and as if nothing had been set, as a page's is
  private resize(width: number, height: number): void {
    this.size = { width: Math.max(1, Math.floor(width)), height: Math.max(1, Math.floor(height)) };
    if (this.context) {
      const before = this.surface;
      this.surface = Skia.Surface.Make(this.size.width, this.size.height);
      if (!this.surface) {
        throw new Error(`No room for a drawing of ${this.size.width} × ${this.size.height}`);
      }
      this.context.drawOn(this.surface.getCanvas());
      before?.dispose();
    }
  }
}

// Of the robot's
export class PageImage extends PageElement {
  complete = false;
  private image: RobotImage | null = null;

  get width(): number {
    return this.image?.width ?? 0;
  }

  get height(): number {
    return this.image?.height ?? 0;
  }

  get data(): Uint8Array | null {
    return this.image?.data ?? null;
  }

  set src(url: string) {
    robotBytes(url)
      .then((bytes) => {
        this.image = decodeImage(new Uint8Array(bytes));
        if (!this.image) {
          throw new Error(`Not an image phones can read: ${url}`);
        }
        this.complete = true;
      })
      .then(
        () => this.tell('load', {}),
        (error: unknown) => this.tell('error', { error }),
      );
  }
}
