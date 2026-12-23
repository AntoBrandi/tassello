// Short messages over the panels, and over the sheets, which cover those of
// the panels: notify(…)

import { StyleSheet, Text, View } from 'react-native';

import { useNotifications } from '../../src/client/notifications.tsx';
import { RADIUS, useTheme } from './theme.ts';

// bottom: what the phone's bar takes
export function Notes({ bottom = 0 }: { bottom?: number }) {
  const theme = useTheme();
  const notes = useNotifications();
  return (
    <View pointerEvents="none" style={[styles.notes, { bottom: bottom + 16 }]} accessibilityLiveRegion="polite">
      {notes.map(({ id, message, kind }) => (
        <Text
          key={id}
          style={[
            styles.note,
            {
              color: theme.text,
              backgroundColor: theme.surface3,
              borderColor: kind === 'error' ? theme.danger : theme.borderStrong,
            },
          ]}
        >
          {message}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  notes: { position: 'absolute', left: 12, right: 12, gap: 8 },
  note: { paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, borderRadius: RADIUS, fontSize: 14 },
});
