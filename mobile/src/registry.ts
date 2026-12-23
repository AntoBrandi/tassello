// The widgets phones draw: Tassello's own, then those of the plugins' modules
// for phones, whose types are the page's. To add one: its component, and the
// page's definition of it (a WidgetBase), listed here.

import type { ComponentType, SVGProps } from 'react';

import type { MobilePluginModule } from '../../src/shared/mobile.ts';
import {
  AppsIcon,
  ArmIcon,
  CameraIcon,
  ChipIcon,
  CubeIcon,
  DiagnosticsIcon,
  FilmIcon,
  FleetIcon,
  FolderIcon,
  GamepadIcon,
  GlobeIcon,
  ImageIcon,
  LogsIcon,
  MapIcon,
  MonitorIcon,
  NetworkIcon,
  PlotIcon,
  ShellIcon,
  SlidersIcon,
  TreeEditIcon,
  TreeIcon,
  TwistMuxIcon,
} from '../../src/client/icons.tsx';
import type { TasselloClientPlugin } from '../../src/client/widgets/types.ts';
import { StatusWidgetRegistry, WidgetRegistry } from '../../src/client/widgets/widget_registry.ts';
import { buttonWidget } from './widgets/ButtonWidget.tsx';
import { speedometerWidget } from './widgets/SpeedometerWidget.tsx';
import { cpuStatusWidget, diskStatusWidget, rosDomainStatusWidget, wifiStatusWidget } from './widgets/status.tsx';

const registry = new WidgetRegistry([speedometerWidget, buttonWidget], (type) => statusRegistry.owner(type));
const statusRegistry = new StatusWidgetRegistry(
  [wifiStatusWidget, cpuStatusWidget, diskStatusWidget, rosDomainStatusWidget],
  (type) => registry.owner(type),
);

export const widgetDefinition = (type: string) => registry.definition(type);
export const statusWidgetDefinition = (type: string) => statusRegistry.definition(type);

// Returns what is wrong with the plugins: the others are there all the same
export function registerPlugins(modules: MobilePluginModule[]): string[] {
  return modules.flatMap(({ name, plugin, error }) => {
    if (error !== null) {
      return [`Plugin ${name}: ${error}`];
    }
    if (typeof plugin !== 'object' || plugin === null) {
      return [`Plugin ${name}: its module for phones has no default export (definePlugin({ widgets }))`];
    }
    const client = plugin as TasselloClientPlugin;
    return [...registry.registerPlugin(name, client), ...statusRegistry.registerPlugin(name, client)].map(
      (problem) => `Plugin ${name}: ${problem}`,
    );
  });
}

// Tassello's widgets that phones do not draw yet: what is shown of them, and
// their least size, which places them as on the page
interface PageWidget {
  name: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  minSize: { w: number; h: number };
}

const PAGE_ONLY: Record<string, PageWidget> = {
  applications: { name: 'Application Manager', icon: AppsIcon, minSize: { w: 4, h: 2 } },
  'arm-teleop': { name: 'Arm Teleop', icon: ArmIcon, minSize: { w: 3, h: 3 } },
  'behavior-tree': { name: 'Behavior Tree Inspector', icon: TreeIcon, minSize: { w: 3, h: 3 } },
  'behavior-tree-editor': { name: 'Behavior Tree Editor', icon: TreeEditIcon, minSize: { w: 4, h: 4 } },
  camera: { name: 'Camera', icon: CameraIcon, minSize: { w: 2, h: 2 } },
  diagnostics: { name: 'Diagnostics', icon: DiagnosticsIcon, minSize: { w: 3, h: 3 } },
  'file-manager': { name: 'File Manager', icon: FolderIcon, minSize: { w: 4, h: 4 } },
  fleet: { name: 'Fleet', icon: FleetIcon, minSize: { w: 4, h: 2 } },
  image: { name: 'Image Viewer', icon: ImageIcon, minSize: { w: 1, h: 1 } },
  logs: { name: 'Logs', icon: LogsIcon, minSize: { w: 4, h: 3 } },
  monitor: { name: 'ROS Monitor', icon: MonitorIcon, minSize: { w: 3, h: 4 } },
  navigation: { name: 'Navigation', icon: MapIcon, minSize: { w: 3, h: 3 } },
  networking: { name: 'Networking', icon: NetworkIcon, minSize: { w: 3, h: 3 } },
  parameters: { name: 'Parameters', icon: SlidersIcon, minSize: { w: 3, h: 4 } },
  plot: { name: 'Plot', icon: PlotIcon, minSize: { w: 3, h: 3 } },
  'robot-model': { name: 'Robot Viewer', icon: CubeIcon, minSize: { w: 3, h: 3 } },
  rosbags: { name: 'Rosbags', icon: FilmIcon, minSize: { w: 3, h: 4 } },
  'system-monitor': { name: 'System Monitor', icon: ChipIcon, minSize: { w: 3, h: 3 } },
  teleop: { name: 'Teleop', icon: GamepadIcon, minSize: { w: 3, h: 3 } },
  terminal: { name: 'Terminal', icon: ShellIcon, minSize: { w: 3, h: 3 } },
  'twist-mux': { name: 'Twist Mux', icon: TwistMuxIcon, minSize: { w: 4, h: 3 } },
  'web-page': { name: 'Web Page', icon: GlobeIcon, minSize: { w: 2, h: 2 } },
};

export function pageWidget(type: string): PageWidget | null {
  return Object.hasOwn(PAGE_ONLY, type) ? PAGE_ONLY[type] : null;
}

export function minSize(type: string): { w: number; h: number } {
  return widgetDefinition(type)?.minSize ?? pageWidget(type)?.minSize ?? { w: 1, h: 1 };
}
