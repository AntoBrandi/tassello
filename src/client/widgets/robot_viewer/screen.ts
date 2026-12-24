// What a viewer (Viewer.ts) is drawn on and touched through: an element of the
// page (page_screen.ts), or a view of a phone (mobile/src/viewer/screen.ts)

import type { Camera, Scene, WebGLRenderer } from 'three';

import type { MenuItem } from './display.ts';

export interface ViewerScreen {
  // Its size, and the pointers on it, told before the controls hear of them on
  // the renderer's canvas, within it
  readonly container: HTMLElement;
  readonly renderer: WebGLRenderer;
  // Whether the home view fits its width too, when it is narrower than high. On
  // the page it fits the height, which the zooms people saved were chosen for.
  readonly fitsWidth: boolean;
  // resized: called when it has a size, and whenever that changed
  observe(resized: () => void): void;
  // What it draws is as large as the container, in CSS pixels
  setSize(width: number, height: number): void;
  // A frame, with its labels (CSS2DObject) over it
  draw(scene: Scene, camera: Camera): void;
  // A display's, at x, y, one at a time. Tells what was selected, or that
  // people closed it.
  openMenu(x: number, y: number, items: MenuItem[], select: (item: MenuItem) => void, closed: () => void): ViewerMenu;
  dispose(): void;
}

export interface ViewerMenu {
  // Whether a press is on it
  has(target: EventTarget | null): boolean;
  // Without telling
  close(): void;
}
