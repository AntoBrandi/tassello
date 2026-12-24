// The page's side of the plugin: its widgets, and its status widgets (of the
// panels' status bars, above their boards). A widget is a React component and
// its definition (src/shared/hello.ts): name, icon, size, and the properties
// edited in the side panel, whose values it gets as its config.

import {
  definePlugin,
  defineStatusWidget,
  defineWidget,
  StatusReadout,
  TerminalIcon,
  type StatusWidgetProps,
  type WidgetProps,
} from 'tassello/sdk';

import { hello, helloStatus, useHello, useHelloStatus, type HelloConfig } from '../shared/hello.ts';
import './style.css';

function HelloWidget({ config, editing }: WidgetProps<HelloConfig>) {
  const { text, time, publish, greet } = useHello(config);
  return (
    <div className="hello">
      <p className="hello-message">{text}</p>
      <p className="hello-time">{time}</p>
      <div className="hello-actions">
        <button type="button" className="button" disabled={editing} onClick={publish}>
          Publish
        </button>
        <button type="button" className="button primary" disabled={editing} onClick={greet}>
          Ask the robot
        </button>
      </div>
    </div>
  );
}

// StatusReadout shows what fits its width: the icon, the value, the label
function HelloStatus({ config }: StatusWidgetProps<HelloConfig>) {
  return <StatusReadout icon={<TerminalIcon />} {...useHelloStatus(config)} />;
}

export default definePlugin({
  widgets: [defineWidget<HelloConfig>({ ...hello, component: HelloWidget })],
  statusWidgets: [defineStatusWidget<HelloConfig>({ ...helloStatus, component: HelloStatus })],
  // New defaults for any widget's properties, e.g. this robot's velocity topic
  // (on phones too: src/mobile/index.tsx):
  // defaults: { teleop: { topic: '/my_robot/cmd_vel', maxLinear: 0.3 } },
});
