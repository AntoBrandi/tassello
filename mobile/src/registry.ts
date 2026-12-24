// The widgets phones draw: Tassello's own, then those of the plugins' modules
// for phones, whose types are the page's. To add one: its component, and the
// page's definition of it (a WidgetBase), listed here.

import type { ComponentType, SVGProps } from 'react';

import type { MobilePluginModule } from '../../src/shared/mobile.ts';
import {
  ArmIcon,
  FolderIcon,
  NetworkIcon,
  ShellIcon,
  TreeEditIcon,
  TreeIcon,
  TwistMuxIcon,
} from '../../src/client/icons.tsx';
import { CORE_DISPLAYS } from '../../src/client/widgets/robot_viewer/displays/index.ts';
import type { TasselloClientPlugin } from '../../src/client/widgets/types.ts';
import { DisplayRegistry, StatusWidgetRegistry, WidgetRegistry } from '../../src/client/widgets/widget_registry.ts';
import { applicationsWidget } from './widgets/ApplicationsWidget.tsx';
import { buttonWidget } from './widgets/ButtonWidget.tsx';
import { cameraWidget } from './widgets/CameraWidget.tsx';
import { diagnosticsWidget } from './widgets/DiagnosticsWidget.tsx';
import { fleetWidget } from './widgets/FleetWidget.tsx';
import { imageWidget } from './widgets/ImageWidget.tsx';
import { logsWidget } from './widgets/LogsWidget.tsx';
import { monitorWidget } from './widgets/MonitorWidget.tsx';
import { navigationWidget } from './widgets/NavigationWidget.tsx';
import { parametersWidget } from './widgets/ParametersWidget.tsx';
import { plotWidget } from './widgets/PlotWidget.tsx';
import { robotViewerWidget } from './widgets/RobotViewerWidget.tsx';
import { rosbagsWidget } from './widgets/RosbagsWidget.tsx';
import { speedometerWidget } from './widgets/SpeedometerWidget.tsx';
import { cpuStatusWidget, diskStatusWidget, rosDomainStatusWidget, wifiStatusWidget } from './widgets/status.tsx';
import { systemMonitorWidget } from './widgets/SystemMonitorWidget.tsx';
import { teleopWidget } from './widgets/TeleopWidget.tsx';
import { webPageWidget } from './widgets/WebPageWidget.tsx';

const registry = new WidgetRegistry(
  [
    teleopWidget,
    cameraWidget,
    navigationWidget,
    speedometerWidget,
    buttonWidget,
    diagnosticsWidget,
    logsWidget,
    systemMonitorWidget,
    plotWidget,
    parametersWidget,
    monitorWidget,
    rosbagsWidget,
    robotViewerWidget,
    applicationsWidget,
    imageWidget,
    fleetWidget,
    webPageWidget,
  ],
  (type) => statusRegistry.owner(type) ?? displayRegistry.owner(type),
);
const statusRegistry = new StatusWidgetRegistry(
  [wifiStatusWidget, cpuStatusWidget, diskStatusWidget, rosDomainStatusWidget],
  (type) => registry.owner(type) ?? displayRegistry.owner(type),
);
const displayRegistry = new DisplayRegistry(CORE_DISPLAYS, (type) => registry.owner(type) ?? statusRegistry.owner(type));

export const widgetDefinition = (type: string) => registry.definition(type);
export const statusWidgetDefinition = (type: string) => statusRegistry.definition(type);
export const displayDefinition = (type: string) => displayRegistry.definition(type);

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
    return [registry, statusRegistry, displayRegistry]
      .flatMap((each) => each.registerPlugin(name, client))
      .map((problem) => `Plugin ${name}: ${problem}`);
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
  'arm-teleop': { name: 'Arm Teleop', icon: ArmIcon, minSize: { w: 3, h: 3 } },
  'behavior-tree': { name: 'Behavior Tree Inspector', icon: TreeIcon, minSize: { w: 3, h: 3 } },
  'behavior-tree-editor': { name: 'Behavior Tree Editor', icon: TreeEditIcon, minSize: { w: 4, h: 4 } },
  'file-manager': { name: 'File Manager', icon: FolderIcon, minSize: { w: 4, h: 4 } },
  networking: { name: 'Networking', icon: NetworkIcon, minSize: { w: 3, h: 3 } },
  terminal: { name: 'Terminal', icon: ShellIcon, minSize: { w: 3, h: 3 } },
  'twist-mux': { name: 'Twist Mux', icon: TwistMuxIcon, minSize: { w: 4, h: 3 } },
};

export function pageWidget(type: string): PageWidget | null {
  return Object.hasOwn(PAGE_ONLY, type) ? PAGE_ONLY[type] : null;
}

export function minSize(type: string): { w: number; h: number } {
  return widgetDefinition(type)?.minSize ?? pageWidget(type)?.minSize ?? { w: 1, h: 1 };
}
