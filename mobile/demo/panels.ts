// The demo robot's panels

import type { Panel, WidgetInstance } from '../../src/shared/panel.ts';

const widget = (id: string, type: string, x: number, y: number, w: number, h: number, config: Record<string, unknown> = {}, title = ''): WidgetInstance => ({
  id,
  type,
  title,
  x,
  y,
  w,
  h,
  config,
});
const display = (id: string, config: Record<string, unknown> = {}) => ({ id, type: `${id}-display`, name: '', enabled: true, config });

// Laid out for phones: 6 columns
const panel = (id: string, name: string, widgets: WidgetInstance[]): Panel => ({
  id,
  name,
  minRole: 'viewer',
  statusBar: [
    { id: 'cpu', type: 'cpu-status', x: 0, w: 10, config: {} },
    { id: 'disk', type: 'disk-status', x: 10, w: 10, config: {} },
  ],
  widgets,
  layouts: { phone: { rects: Object.fromEntries(widgets.map(({ id: key, x, y, w, h }) => [key, { x, y, w, h }])), hidden: [] } },
});

export const PANELS: Panel[] = [
  panel('drive', 'Drive', [
    widget('camera', 'camera', 0, 0, 6, 3, { topic: '/camera/image/compressed', maxFps: 10, fit: 'cover' }),
    widget('map', 'navigation', 0, 3, 6, 4),
    widget('pad', 'teleop', 0, 7, 6, 3, { maxLinear: 0.7, maxAngular: 1.6, rate: 20 }),
  ]),
  panel('robot', 'Robot', [
    widget('viewer', 'robot-model', 0, 0, 6, 7, {
      // The robot stays in view, its rooms go by
      fixedFrame: 'base_footprint',
      displays: [display('grid'), display('robot-model', { highlightMotion: false }), display('laser-scan'), display('path')],
    }),
    widget('speed', 'speedometer', 0, 7, 3, 3, { maxSpeed: 0.8 }),
    widget('dock', 'button', 3, 7, 3, 1, { label: 'Go to the dock', command: 'dock' }),
    widget('tour', 'button', 3, 8, 3, 2, { label: 'Tour of the rooms', command: 'tour', showOutput: true }),
  ]),
  panel('health', 'Health', [
    widget('diagnostics', 'diagnostics', 0, 0, 6, 4),
    widget('plot', 'plot', 0, 4, 6, 3, { series: '/odom.twist.twist.linear.x\n/odom.twist.twist.angular.z', window: 30 }, 'Speed'),
    widget('system', 'system-monitor', 0, 7, 6, 5),
  ]),
  panel('log', 'Log', [widget('logs', 'logs', 0, 0, 6, 10)]),
];
