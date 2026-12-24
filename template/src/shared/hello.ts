// What the page's widgets (src/client) and the phones' (src/mobile) share: all
// but their drawing. In the build for phones, tassello/sdk is tassello/native.

import { useEffect, useState } from 'react';
import {
  notify,
  TerminalIcon,
  useConnection,
  useTopic,
  type PropertySchema,
  type StatusWidgetBase,
  type WidgetBase,
} from 'tassello/sdk';

// The package's name: what the widgets address the server's side by
const PLUGIN = '__PLUGIN_NAME__';

export interface HelloConfig {
  topic: string;
}

export function useHello(config: HelloConfig) {
  // To the widget's robot: ROS topics, services and TF, the server's side
  const connection = useConnection();
  // The latest message of the topic, as JSON
  const { message, status, error } = useTopic<{ data: string }>(config.topic);

  // A stream of the server's side (ctx.stream in src/server/index.ts)
  const [serverTime, setServerTime] = useState<number | null>(null);
  useEffect(
    () => connection.subscribePlugin(PLUGIN, 'clock', null, { data: (time) => setServerTime(time as number) }),
    [connection],
  );

  return {
    text: message ? message.data : status === 'error' ? error : `Waiting for ${config.topic}…`,
    time: serverTime === null ? '' : `The robot's clock: ${new Date(serverTime).toLocaleTimeString()}`,

    publish: () =>
      connection.publish(config.topic, 'std_msgs/msg/String', { data: `Hello at ${new Date().toLocaleTimeString()}` }),

    // A request to the server's side (ctx.handle)
    greet: async () => {
      try {
        notify(await connection.request<string>(PLUGIN, 'greet', { name: 'Tassello' }));
      } catch (e) {
        notify(`No greeting: ${(e as Error).message}`, 'error');
      }
    },
  };
}

// Edited in the side panel; the config has their values
const HELLO_PROPERTIES: PropertySchema<HelloConfig>[] = [
  {
    key: 'topic',
    label: 'Topic',
    kind: 'topic',
    default: '/chatter',
    topicTypes: ['std_msgs/msg/String'],
  },
];

export const hello: WidgetBase<HelloConfig> = {
  // Stored in the panels: prefixed with the plugin's name, never changed
  type: `${PLUGIN}.hello`,
  name: 'Hello',
  description: 'Shows and publishes the messages of a String topic, and greets the robot.',
  icon: TerminalIcon,
  // In grid cells
  defaultSize: { w: 4, h: 3 },
  minSize: { w: 3, h: 2 },
  properties: HELLO_PROPERTIES,
  // It reaches the robot by useConnection()
  robotAware: true,
};

// A status widget: the latest message of the topic, at a glance
export function useHelloStatus(config: HelloConfig) {
  const { message } = useTopic<{ data: string }>(config.topic);
  return {
    value: message ? message.data : '…',
    tone: message ? ('ok' as const) : ('off' as const),
    title: message ? `${config.topic}: ${message.data}` : `Waiting for ${config.topic}…`,
  };
}

export const helloStatus: StatusWidgetBase<HelloConfig> = {
  // Stored in the panels' status bars: prefixed with the plugin's name, never
  // changed, and not a widget's type
  type: `${PLUGIN}.hello-status`,
  name: 'Hello',
  description: 'The latest message of a String topic.',
  icon: TerminalIcon,
  // In the status bar's columns (24 across it)
  defaultWidth: 3,
  minWidth: 2,
  properties: HELLO_PROPERTIES,
  robotAware: true,
};
