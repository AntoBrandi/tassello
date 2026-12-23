// The page's Button (src/client/widgets/button.ts), drawn natively

import { useEffect, useRef, type ComponentRef } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { notify } from '../../../src/client/notifications.tsx';
import { button, textColorOn, useCommandButton, type ButtonConfig } from '../../../src/client/widgets/button.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { useDialogs } from '../panels/dialogs.tsx';
import { MONO, useTheme } from '../theme.ts';

// Over the button while its command runs
function Pulse() {
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const step = (toValue: number) => Animated.timing(opacity, { toValue, duration: 700, useNativeDriver: true });
    const pulse = Animated.loop(Animated.sequence([step(0.22), step(0)]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity]);
  return <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: '#fff', opacity }]} />;
}

function ButtonWidget(props: WidgetProps<ButtonConfig>) {
  const { config } = props;
  const theme = useTheme();
  const dialogs = useDialogs();
  const { label, busy, status, output, press } = useCommandButton(
    props,
    ({ command, ...question }) => dialogs.confirm({ ...question, code: command }),
    (problem) => notify(problem, 'error'),
  );
  const outputRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const background = busy ? config.runningColor : config.color;
  const color = textColorOn(background);
  return (
    <View style={styles.widget}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ busy }}
        style={({ pressed }) => [
          styles.face,
          config.showOutput ? styles.faceWithOutput : styles.faceAlone,
          { backgroundColor: background, opacity: pressed ? 0.75 : 1 },
        ]}
        onPress={() => void press()}
      >
        {busy && <Pulse />}
        <Text numberOfLines={1} style={[styles.label, { color }]}>
          {label}
        </Text>
        {status && (
          <Text numberOfLines={1} style={[styles.status, { color }]}>
            {status.text}
          </Text>
        )}
      </Pressable>
      {config.showOutput && (
        <ScrollView
          ref={outputRef}
          nestedScrollEnabled
          style={[styles.output, { backgroundColor: theme.bg, borderColor: theme.border }]}
          onContentSizeChange={() => outputRef.current?.scrollToEnd({ animated: false })}
        >
          <Text style={[styles.outputText, { color: theme.textMuted }]}>{output || (busy ? '' : 'No output yet')}</Text>
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  widget: { flex: 1, gap: 6, padding: 5 },
  face: { alignItems: 'center', justifyContent: 'center', gap: 1, overflow: 'hidden', paddingHorizontal: 10, borderRadius: 7 },
  faceAlone: { flex: 1 },
  faceWithOutput: { minHeight: 46 },
  label: { fontSize: 15, fontWeight: '600' },
  status: { fontSize: 11, fontWeight: '500', opacity: 0.85 },
  output: { flex: 1, borderWidth: 1, borderRadius: 6 },
  outputText: { paddingHorizontal: 8, paddingVertical: 6, fontFamily: MONO, fontSize: 11 },
});

export const buttonWidget = defineWidget<ButtonConfig>({ ...button, component: ButtonWidget });
