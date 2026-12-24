// What three.js, its loaders and the displays use of a browser, besides what
// the widgets do (../browser.ts)

import { elements } from '../browser.ts';
import { RobotImage } from '../context2d.ts';
import { PageCanvas, PageElement, PageImage } from './elements.ts';
import { XmlDocument, XmlElement, XmlParser } from './xml.ts';

Object.assign(elements, { canvas: () => new PageCanvas(), img: () => new PageImage(), div: () => new PageElement() });

// What three.js's loaders fetch, of the robot: the phone's own come with its
// own fetch, which is not here
class RobotRequest {
  readonly url: string;

  constructor(url: string) {
    this.url = url;
  }
}

const provided: Record<string, unknown> = {
  Request: RobotRequest,
  Headers: class {},
  DOMParser: XmlParser,
  Document: XmlDocument,
  Element: XmlElement,
  // Those too large for the phone's GPU are drawn smaller
  HTMLCanvasElement: PageCanvas,
  ImageBitmap: RobotImage,
};
for (const [name, value] of Object.entries(provided)) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
