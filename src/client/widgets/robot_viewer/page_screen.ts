// A viewer's screen on the page: a canvas in an element, the labels over it as
// elements, and a menu of buttons

import { WebGLRenderer, type Camera, type Scene } from 'three';
import { CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';

import type { MenuItem } from './display.ts';
import type { ViewerMenu, ViewerScreen } from './screen.ts';

export class PageScreen implements ViewerScreen {
  readonly container: HTMLElement;
  readonly fitsWidth = false;
  readonly renderer = new WebGLRenderer({ antialias: true, alpha: true });
  private readonly labels = new CSS2DRenderer();
  private observer: ResizeObserver | null = null;

  constructor(container: HTMLElement) {
    this.container = container;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.append(this.renderer.domElement);
    this.labels.domElement.className = 'robot-labels';
    container.append(this.labels.domElement);
  }

  observe(resized: () => void): void {
    this.observer = new ResizeObserver(resized);
    this.observer.observe(this.container);
  }

  setSize(width: number, height: number): void {
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
  }

  draw(scene: Scene, camera: Camera): void {
    this.renderer.render(scene, camera);
    this.labels.render(scene, camera);
  }

  openMenu(x: number, y: number, items: MenuItem[], select: (item: MenuItem) => void, closed: () => void): ViewerMenu {
    return new PageMenu(this.container, x, y, items, select, closed);
  }

  dispose(): void {
    this.observer?.disconnect();
    this.renderer.dispose();
    // Browsers allow few WebGL contexts: free it now, not when collected
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }
}

// Closed by Escape, a press elsewhere, or an item selected
class PageMenu implements ViewerMenu {
  private readonly container: HTMLElement;
  private readonly element = document.createElement('div');
  private readonly closed: () => void;

  constructor(container: HTMLElement, x: number, y: number, items: MenuItem[], select: (item: MenuItem) => void, closed: () => void) {
    this.container = container;
    this.closed = closed;
    const { element } = this;
    element.className = 'robot-menu';
    element.setAttribute('role', 'menu');
    container.append(element);
    // A submenu replaces the list, with the way back on top
    const open = (list: MenuItem[], parents: MenuItem[]) => {
      element.replaceChildren();
      const parent = parents.at(-1);
      if (parent) {
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'robot-menu-back';
        back.textContent = `‹ ${parent.label}`;
        back.addEventListener('click', () => open(parents.length > 1 ? parents.at(-2)!.children! : items, parents.slice(0, -1)));
        element.append(back);
      }
      for (const item of list) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'robot-menu-item';
        button.setAttribute('role', 'menuitem');
        button.disabled = item.disabled === true;
        const label = document.createElement('span');
        label.textContent = item.label;
        button.append(label);
        if (item.children?.length) {
          const more = document.createElement('span');
          more.className = 'robot-menu-more';
          more.textContent = '›';
          button.append(more);
          button.addEventListener('click', () => open(item.children!, [...parents, item]));
        } else {
          button.addEventListener('click', () => {
            this.end();
            select(item);
          });
        }
        element.append(button);
      }
      this.place(x, y);
      (element.querySelector('button:not(:disabled)') as HTMLButtonElement | null)?.focus({ preventScroll: true });
    };
    open(items, []);
    window.addEventListener('pointerdown', this.onWindowPointerDown, true);
    window.addEventListener('keydown', this.onKey, true);
  }

  has(target: EventTarget | null): boolean {
    return this.element.contains(target as Node | null);
  }

  close(): void {
    this.element.remove();
    window.removeEventListener('pointerdown', this.onWindowPointerDown, true);
    window.removeEventListener('keydown', this.onKey, true);
  }

  private end(): void {
    this.close();
    this.closed();
  }

  // Within the view, however small
  private place(x: number, y: number): void {
    const { clientWidth: width, clientHeight: height } = this.container;
    const { element } = this;
    element.style.maxHeight = `${Math.max(60, height - 8)}px`;
    const { offsetWidth: w, offsetHeight: h } = element;
    element.style.left = `${Math.max(4, Math.min(x, width - w - 4))}px`;
    element.style.top = `${Math.max(4, Math.min(y, height - h - 4))}px`;
  }

  private readonly onWindowPointerDown = (event: PointerEvent): void => {
    if (!this.has(event.target)) {
      this.end();
    }
  };

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      this.end();
    }
  };
}
