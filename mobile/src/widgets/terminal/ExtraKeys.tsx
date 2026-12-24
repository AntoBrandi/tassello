// The keys phones lack, above their keyboard, Termux's (key_press.ts)

import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import type { TerminalColors } from '../../../../src/client/widgets/terminal/colours.ts';
import { keyTitle, useKeyPress, type KeyHandlers } from '../../../../src/client/widgets/terminal/key_press.ts';
import type { ExtraKey } from '../../../../src/client/widgets/terminal/keys.ts';
import type { ModifierState, ModifierStates } from '../../../../src/client/widgets/terminal/modifiers.ts';
import { usePointers } from '../../pointers.ts';
import { faded, useTheme } from '../../theme.ts';

function KeyButton({ extraKey, state, colors, ...handlers }: { extraKey: ExtraKey; state: ModifierState; colors: TerminalColors } & KeyHandlers) {
  const theme = useTheme();
  const { pressed, popup, down, move, up, cancel } = useKeyPress(extraKey, handlers);
  const gesture = usePointers({
    down: (id, { y }) => void down(id, y),
    move: (id, { y }) => move(id, y),
    up: (id, cancelled) => (cancelled ? cancel() : up(id)),
  });
  const lit = state !== 'off';
  const color = lit ? theme.accent : colors.foreground;
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={keyTitle(extraKey)}
        accessibilityState={extraKey.modifier ? { selected: lit } : undefined}
        accessibilityActions={ACTIVATE}
        onAccessibilityAction={() => (extraKey.modifier ? handlers.onModifier(extraKey.modifier, false) : handlers.onKey(extraKey))}
        style={[styles.key, (pressed || lit) && { backgroundColor: faded(lit ? theme.accent : colors.foreground, 0.16) }]}
      >
        <Text numberOfLines={1} style={[styles.label, extraKey.label.length > 2 && styles.word, { color }]}>
          {extraKey.label}
        </Text>
        {extraKey.popup && <Text style={[styles.corner, { color: colors.brightBlack }]}>{extraKey.popup.label}</Text>}
        {state === 'locked' && <View style={[styles.lock, { backgroundColor: theme.accent }]} />}
        {popup && extraKey.popup && (
          <View style={[styles.bubble, { backgroundColor: theme.accent }]}>
            <Text style={styles.bubbleText}>{extraKey.popup.label}</Text>
          </View>
        )}
      </View>
    </GestureDetector>
  );
}

const ACTIVATE = [{ name: 'activate' }];

export function ExtraKeys({ rows, modifiers, colors, ...handlers }: { rows: ExtraKey[][]; modifiers: ModifierStates; colors: TerminalColors } & KeyHandlers) {
  return (
    <View accessibilityLabel="Extra keys" style={[styles.keys, { borderColor: faded(colors.foreground, 0.14) }]}>
      {rows.map((row, index) => (
        <View key={index} style={styles.row}>
          {row.map((key, column) => (
            <KeyButton key={column} extraKey={key} state={key.modifier ? modifiers[key.modifier] : 'off'} colors={colors} {...handlers} />
          ))}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  keys: { borderTopWidth: 1, paddingVertical: 2, paddingHorizontal: 2 },
  row: { flexDirection: 'row' },
  key: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 6 },
  label: { fontSize: 16, fontWeight: '500' },
  word: { fontSize: 13 },
  corner: { position: 'absolute', top: 1, right: 4, fontSize: 10 },
  lock: { position: 'absolute', bottom: 4, width: 14, height: 2, borderRadius: 1 },
  bubble: { position: 'absolute', top: -38, minWidth: 40, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  bubbleText: { fontSize: 18, fontWeight: '600', color: '#fff' },
});
