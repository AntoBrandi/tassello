// The page's StatusReadout (src/client/widgets/status/StatusReadout.tsx), of
// as much as fits the status widget's width: its icon or its value, both, the
// label too, then the rest

import { createContext, useContext, type ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { StatusTone } from '../../../src/client/widgets/status/model.ts';
import { drawn } from '../svg.tsx';
import { useTheme, type Theme } from '../theme.ts';

export interface StatusReadoutProps {
  // As an icon of the page's: <WifiIcon width={16} height={16} />
  icon?: ReactNode;
  value?: string;
  label?: string;
  tone?: StatusTone;
  // Told by screen readers
  title?: string;
  // What it keeps when there is room for one
  narrow?: 'icon' | 'value';
  // After the label, in the colour given
  children?: (color: string) => ReactNode;
}

// The status widget's
export const StatusWidth = createContext(Infinity);

function toneColor(theme: Theme, tone: StatusTone, otherwise: string): string {
  return tone === 'warn' ? theme.warning : tone === 'critical' ? theme.danger : otherwise;
}

export function StatusReadout({ icon, value, label, tone = 'ok', title, narrow = 'icon', children }: StatusReadoutProps) {
  const theme = useTheme();
  const width = useContext(StatusWidth);
  const one = width <= 50 && !!icon && value !== undefined;
  return (
    <View
      style={[styles.readout, width <= 50 && styles.narrow]}
      accessible
      accessibilityLabel={title ?? [value, label].filter(Boolean).join(' ')}
    >
      {icon && !(one && narrow === 'value') && drawn(icon, toneColor(theme, tone, theme.textMuted))}
      {value !== undefined && !(one && narrow === 'icon') && (
        <Text
          numberOfLines={1}
          style={[
            styles.value,
            width <= 50 && styles.small,
            { color: toneColor(theme, tone, tone === 'off' ? theme.textMuted : theme.text) },
          ]}
        >
          {value}
        </Text>
      )}
      {label && width > 96 && (
        <Text numberOfLines={1} style={[styles.label, { color: theme.textMuted }]}>
          {label}
        </Text>
      )}
      {children && width > 130 && <View style={styles.extra}>{children(toneColor(theme, tone, theme.accent))}</View>}
    </View>
  );
}

const styles = StyleSheet.create({
  readout: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 7, overflow: 'hidden' },
  narrow: { justifyContent: 'center', paddingHorizontal: 0 },
  value: { fontSize: 12.5, fontWeight: '700', fontVariant: ['tabular-nums'] },
  small: { fontSize: 11 },
  label: { flexShrink: 1, fontSize: 12.5 },
  extra: { flex: 1, minWidth: 24, height: 18, justifyContent: 'center' },
});
