// What widgets are made of on phones: the page's text, buttons, tags and the
// like, of a size for fingers. What is filled in is in fields.tsx, what covers
// the panel in sheet.tsx.

import { useRef, type ComponentProps, type ComponentRef, type ReactNode, type Ref } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

import { Icon, type PageIcon } from './svg.tsx';
import { MONO, useTheme, type Theme } from './theme.ts';

export type Tone = 'plain' | 'muted' | 'accent' | 'success' | 'warning' | 'danger';

export function toneColor(theme: Theme, tone: Tone): string {
  return tone === 'plain' ? theme.text : tone === 'muted' ? theme.textMuted : theme[tone];
}

export interface WordsProps {
  children: ReactNode;
  tone?: Tone;
  size?: number;
  bold?: boolean;
  // Of one width, e.g. a message's or a path's
  mono?: boolean;
  // At most, then "…"; of one, at its start instead: a path, whose end tells
  lines?: number;
  cutStart?: boolean;
  // Can be selected and copied
  selectable?: boolean;
  title?: string;
  style?: StyleProp<TextStyle>;
}

// Text in the panel's colours
export function Words({ children, tone = 'plain', size = 13, bold, mono, lines, cutStart, selectable, title, style }: WordsProps) {
  const theme = useTheme();
  return (
    <Text
      numberOfLines={cutStart ? 1 : lines}
      ellipsizeMode={cutStart ? 'head' : 'tail'}
      selectable={selectable}
      accessibilityLabel={title}
      style={[{ color: toneColor(theme, tone), fontSize: size }, bold && styles.bold, mono && styles.mono, style]}
    >
      {children}
    </Text>
  );
}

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

export interface IconButtonProps {
  icon: PageIcon;
  // Said by screen readers
  label: string;
  // A switch, on or off
  on?: boolean;
  tone?: Tone;
  size?: number;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}

// A button of a widget's tools, or over a map
export function IconButton({ icon, label, on, tone = 'muted', size = 40, disabled = false, onPress, style }: IconButtonProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected: on }}
      disabled={disabled}
      hitSlop={4}
      style={({ pressed }) => [
        styles.iconButton,
        { width: size, height: size, opacity: disabled ? 0.4 : 1 },
        { backgroundColor: on ? theme.accent : pressed ? theme.surface3 : 'transparent' },
        style,
      ]}
      onPress={onPress}
    >
      <Icon of={icon} size={Math.round(size / 2)} color={on ? '#fff' : toneColor(theme, tone)} />
    </Pressable>
  );
}

// A word about something: "at boot", "3 errors"
export function Tag({ text, tone = 'muted', title }: { text: string; tone?: Tone; title?: string }) {
  const theme = useTheme();
  return (
    <Text
      numberOfLines={1}
      accessibilityLabel={title}
      style={[styles.tag, { color: toneColor(theme, tone), backgroundColor: theme.surface3 }]}
    >
      {text}
    </Text>
  );
}

export function Dot({ tone, size = 9 }: { tone: Tone; size?: number }) {
  const theme = useTheme();
  return <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: toneColor(theme, tone) }} />;
}

// A name and what it is, which can be copied
export function Fact({ name, value, mono, tone }: { name: string; value: string; mono?: boolean; tone?: Tone }) {
  return (
    <View style={styles.fact}>
      <Words size={12.5} tone="muted" style={styles.factName}>
        {name}
      </Words>
      <Words size={mono ? 12 : 12.5} mono={mono} tone={tone} selectable style={styles.factValue}>
        {value}
      </Words>
    </View>
  );
}

// Tools, wrapped to as many rows as they need
export function Toolbar({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  return <View style={[styles.toolbar, { borderColor: theme.border }, style]}>{children}</View>;
}

// Those of a widget scroll within the panel, which scrolls too
export function Scroll(props: ComponentProps<typeof ScrollView>) {
  return <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" {...props} />;
}

// What a program writes, its end in view as it grows, unless scrolled away
export function Output({ text, size = 11.5, style }: { text: string; size?: number; style?: StyleProp<ViewStyle> }) {
  const theme = useTheme();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const atEnd = useRef(true);
  return (
    <Scroll
      ref={scroll}
      style={[{ backgroundColor: theme.bg }, style]}
      contentContainerStyle={styles.output}
      scrollEventThrottle={50}
      onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
        atEnd.current = contentOffset.y + layoutMeasurement.height > contentSize.height - 24;
      }}
      onContentSizeChange={() => atEnd.current && scroll.current?.scrollToEnd({ animated: false })}
    >
      <Words mono size={size} selectable>
        {text}
      </Words>
    </Scroll>
  );
}

// Of many rows: only those seen are drawn
export function List<Item>(props: ComponentProps<typeof FlatList<Item>> & { ref?: Ref<FlatList<Item>> }) {
  return <FlatList nestedScrollEnabled keyboardShouldPersistTaps="handled" {...props} />;
}

const styles = StyleSheet.create({
  bold: { fontWeight: '600' },
  mono: { fontFamily: MONO },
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
  iconButton: { alignItems: 'center', justifyContent: 'center', borderRadius: 7 },
  output: { padding: 10 },
  tag: { overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, fontSize: 10.5, fontWeight: '600' },
  fact: { flexDirection: 'row', gap: 10 },
  factName: { flex: 2 },
  factValue: { flex: 3 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingVertical: 4, borderBottomWidth: 1 },
});
