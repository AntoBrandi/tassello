// What widgets are made of on phones: the page's buttons and the like, of a
// size for fingers

import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type PageIcon } from './svg.tsx';
import { useTheme } from './theme.ts';

export interface ButtonProps {
  label: string;
  onPress: () => void;
  kind?: 'plain' | 'primary' | 'danger';
  icon?: PageIcon;
  disabled?: boolean;
  // Told by screen readers instead of the label
  title?: string;
  style?: StyleProp<ViewStyle>;
  children?: ReactNode;
}

export function Button({ label, onPress, kind = 'plain', icon, disabled = false, title, style, children }: ButtonProps) {
  const theme = useTheme();
  const background = kind === 'primary' ? theme.accentStrong : kind === 'danger' ? theme.dangerStrong : theme.surface3;
  const color = kind === 'plain' ? theme.text : '#fff';
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      style={({ pressed }) => [styles.button, { backgroundColor: background, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 }, style]}
      onPress={onPress}
    >
      {icon && <Icon of={icon} size={16} color={color} />}
      {label !== '' && (
        <Text numberOfLines={1} style={[styles.buttonText, { color }]}>
          {label}
        </Text>
      )}
      {children}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  buttonText: { flexShrink: 1, fontSize: 14, fontWeight: '600' },
});
