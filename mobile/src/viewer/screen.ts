// A viewer's screen (src/client/widgets/robot_viewer/screen.ts) on a phone: the
// app's WebGL, and the fingers told as the page's pointers, so that the
// viewer and three.js's controls are the page's

import { WebGLRenderer, type Camera, type Scene } from 'three';
import type { PhoneGl } from 'tassello/gl';

import type { Point } from '../../../src/client/widgets/affine.ts';
import type { MenuItem } from '../../../src/client/widgets/robot_viewer/display.ts';
import type { ViewerMenu, ViewerScreen } from '../../../src/client/widgets/robot_viewer/screen.ts';
import { PageElement } from './elements.ts';
import { Labels } from './labels.ts';

// What a display's menu offers, shown by the view (ViewerView.tsx)
export interface OpenMenu {
  items: MenuItem[];
  select: (item: MenuItem) => void;
  closed: () => void;
}

export type FingerEvent = 'pointerdown' | 'pointermove' | 'pointerup' | 'pointercancel';

class ScreenElement extends PageElement {
  clientWidth = 0;
  clientHeight = 0;
  // Of a canvas: the GPU's own is as the view is
  width = 0;
  height = 0;
  private readonly root: PageElement;

  constructor(root: PageElement) {
    super();
    this.root = root;
    // Where the controls follow a pointer that they hold
    Object.defineProperty(this, 'ownerDocument', { value: root });
  }

  getRootNode(): PageElement {
    return this.root;
  }

  getBoundingClientRect() {
    const { clientWidth: width, clientHeight: height } = this;
    return { left: 0, top: 0, x: 0, y: 0, right: width, bottom: height, width, height };
  }

  setPointerCapture(): void {}

  releasePointerCapture(): void {}

  hear(type: string, event: object): void {
    this.tell(type, event);
  }
}

class Root extends PageElement {
  hear(type: string, event: object): void {
    this.tell(type, event);
  }
}

export class PhoneScreen implements ViewerScreen {
  readonly container: HTMLElement;
  readonly fitsWidth = true;
  readonly renderer: WebGLRenderer;
  private readonly gl: PhoneGl;
  private readonly labels: Labels;
  private readonly showMenu: (menu: OpenMenu | null) => void;
  private readonly root = new Root();
  private readonly outer = new ScreenElement(this.root);
  private readonly canvas = new ScreenElement(this.root);
  private resized: (() => void) | null = null;

  // ratio: the phone's pixels of a CSS pixel
  constructor(gl: PhoneGl, ratio: number, showMenu: (menu: OpenMenu | null) => void) {
    this.gl = gl;
    this.showMenu = showMenu;
    this.container = this.outer as unknown as HTMLElement;
    this.renderer = new WebGLRenderer({
      canvas: this.canvas as unknown as HTMLCanvasElement,
      context: gl,
      antialias: true,
      alpha: true,
    });
    this.renderer.setPixelRatio(ratio);
    this.labels = new Labels(ratio);
  }

  // The view's size, in CSS pixels
  layOut(width: number, height: number): void {
    for (const element of [this.outer, this.canvas]) {
      element.clientWidth = width;
      element.clientHeight = height;
    }
    this.resized?.();
  }

  observe(resized: () => void): void {
    this.resized = resized;
    resized();
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
  }

  draw(scene: Scene, camera: Camera): void {
    this.renderer.render(scene, camera);
    this.labels.draw(this.renderer, scene, camera, this.outer.clientWidth, this.outer.clientHeight);
    this.gl.endFrameEXP();
  }

  // As a page tells one: the viewer first, which may keep it from the controls
  finger(type: FingerEvent, id: number, { x, y }: Point): void {
    let stopped = false;
    const event = {
      type,
      pointerId: id,
      pointerType: 'touch',
      button: type === 'pointermove' ? -1 : 0,
      buttons: type === 'pointerdown' || type === 'pointermove' ? 1 : 0,
      clientX: x,
      clientY: y,
      pageX: x,
      pageY: y,
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: this.canvas,
      preventDefault() {},
      stopPropagation() {
        stopped = true;
      },
    };
    for (const element of [this.outer, this.canvas, this.root]) {
      if (!stopped) {
        element.hear(type, event);
      }
    }
  }

  openMenu(_x: number, _y: number, items: MenuItem[], select: (item: MenuItem) => void, closed: () => void): ViewerMenu {
    this.showMenu({ items, select, closed });
    return { has: () => false, close: () => this.showMenu(null) };
  }

  // The view ends its context
  dispose(): void {
    this.resized = null;
    this.labels.dispose();
    this.renderer.dispose();
    // What was let go of is told the GPU with a frame, and none follows
    this.gl.endFrameEXP();
  }
}
