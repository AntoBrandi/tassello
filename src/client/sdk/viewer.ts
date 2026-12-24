// tassello/viewer: what the plugins' displays of the Robot Viewer are made
// with, the page's own, with three.js. Import it, and three, only in a
// display's module, which its definition loads (defineDisplay of tassello/sdk):
// the page fetches three.js when a viewer first shows a display, not before.
//
//   import { ArrowHelper, Vector3 } from 'three';
//   import { Display, type DisplayContext } from 'tassello/viewer';
//
// three is the page's own too (its import map): the plugins' objects are drawn
// by its renderer. Build them as external modules (the tassello/vite plugin
// does), with three as a development dependency of the version Tassello has.

export * from './viewer_parts.ts';
export { ViewerView } from '../widgets/robot_viewer/ViewerView.tsx';
