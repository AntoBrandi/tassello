// The phones' side of the plugin: the page's widgets, drawn natively in the
// Tassello app, with React Native's components and those of tassello/native.
// The robot gives it to the app: a change needs no new app.

import { StyleSheet, Text, View } from 'react-native';
import {
  Button,
  definePlugin,
  defineStatusWidget,
  defineWidget,
  StatusReadout,
  TerminalIcon,
  useTheme,
  type StatusWidgetProps,
  type WidgetProps,
} from 'tassello/native';

import { hello, helloStatus, useHello, useHelloStatus, type HelloConfig } from '../shared/hello.ts';

function HelloWidget({ config }: WidgetProps<HelloConfig>) {
  const { text, time, publish, greet } = useHello(config);
  // The page's colours, light or dark as the phone is
  const theme = useTheme();
  return (
    <View style={styles.hello}>
      <Text style={[styles.message, { color: theme.text }]}>{text}</Text>
      <Text style={[styles.time, { color: theme.textMuted }]}>{time}</Text>
      <View style={styles.actions}>
        <Button label="Publish" onPress={publish} />
        <Button label="Ask the robot" kind="primary" onPress={greet} />
      </View>
    </View>
  );
}

function HelloStatus({ config }: StatusWidgetProps<HelloConfig>) {
  return <StatusReadout icon={<TerminalIcon width={16} height={16} />} {...useHelloStatus(config)} />;
}

const styles = StyleSheet.create({
  hello: { flex: 1, gap: 8, padding: 12 },
  message: { flex: 1, fontSize: 18 },
  time: { fontSize: 13 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export default definePlugin({
  widgets: [defineWidget<HelloConfig>({ ...hello, component: HelloWidget })],
  statusWidgets: [defineStatusWidget<HelloConfig>({ ...helloStatus, component: HelloStatus })],
  // The page's defaults, if it has some: phones do not run src/client
});
