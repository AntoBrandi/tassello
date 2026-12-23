// A button over a widget's content, e.g. a map's tools

import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { Icon, type PageIcon } from '../svg.tsx';
import { useTheme } from '../theme.ts';

export interface OverlayButtonProps {
  icon: PageIcon;
  // Said by screen readers
  label: string;
  // A switch, on or off
  on?: boolean;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

export function OverlayButton({ icon, label, on, disabled = false, onPress, style }: OverlayButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: on }}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.button,
        { backgroundColor: on ? theme.accent : pressed ? theme.surface3 : 'transparent', opacity: disabled ? 0.4 : 1 },
        style,
      ]}
      onPress={onPress}
    >
      <Icon of={icon} size={20} color={on ? '#fff' : theme.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
});
