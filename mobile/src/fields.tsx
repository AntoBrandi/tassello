// What is filled in and chosen on phones

import { useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { CheckIcon, ChevronDownIcon, CloseIcon, SearchIcon } from '../../src/client/icons.tsx';
import type { MenuItem } from '../../src/client/menu.ts';
import { useAutoFocus } from './keyboard.ts';
import { IconButton, Words } from './parts.tsx';
import { usePointers } from './pointers.ts';
import { Sheet } from './sheet.tsx';
import { Icon, type PageIcon } from './svg.tsx';
import { MONO, useTheme } from './theme.ts';

// Of a slider
const KNOB = 22;

export interface FieldProps {
  value: string;
  onChange: (value: string) => void;
  // Above it; told by screen readers
  label?: string;
  placeholder?: string;
  help?: string;
  // What is wrong with it
  problem?: string | null;
  // As it is written, without the keyboard's corrections: a path, a number
  mono?: boolean;
  lines?: number;
  secret?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
  // Its text selected as it is focused, to be typed over
  selected?: boolean;
  keyboard?: TextInputProps['keyboardType'];
  // The keyboard's "done"
  onSubmit?: () => void;
  onBlur?: () => void;
  style?: StyleProp<ViewStyle>;
}

export function Field({ value, onChange, label, help, problem, mono = false, lines = 1, secret = false, ...props }: FieldProps) {
  const theme = useTheme();
  const { placeholder, disabled = false, autoFocus, selected, keyboard, onSubmit, onBlur, style } = props;
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const asking = useAutoFocus(input, autoFocus);
  return (
    <View style={[styles.field, style]}>
      {label !== undefined && (
        <Words tone="muted" size={12}>
          {label}
        </Words>
      )}
      <TextInput
        ref={input}
        value={value}
        onChangeText={onChange}
        accessibilityLabel={label ?? placeholder}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        editable={!disabled}
        selectTextOnFocus={selected}
        multiline={lines > 1}
        secureTextEntry={secret}
        keyboardType={keyboard}
        autoCapitalize="none"
        autoCorrect={!mono && !secret}
        spellCheck={!mono && !secret}
        onSubmitEditing={onSubmit}
        onBlur={() => {
          if (!asking.current) {
            onBlur?.();
          }
        }}
        style={[
          styles.input,
          mono && styles.mono,
          lines > 1 && { minHeight: 20 * lines + 16, textAlignVertical: 'top' },
          { color: theme.text, backgroundColor: theme.surface2, borderColor: problem ? theme.danger : theme.borderStrong },
          disabled && styles.disabled,
        ]}
      />
      {(problem || help) && (
        <Words tone={problem ? 'danger' : 'muted'} size={12}>
          {problem || help}
        </Words>
      )}
    </View>
  );
}

export function SearchField({ icon = SearchIcon, value, onChange, placeholder = 'Search', problem = false, style }: {
  icon?: PageIcon;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  // Not a search it can make
  problem?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.search, { backgroundColor: theme.surface2, borderColor: problem ? theme.danger : theme.border }, style]}>
      <Icon of={icon} size={15} color={theme.textMuted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={theme.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        style={[styles.searchInput, { color: theme.text }]}
      />
      {value !== '' && <IconButton icon={CloseIcon} size={28} label="Clear" onPress={() => onChange('')} />}
    </View>
  );
}

export interface Option<Value extends string> {
  value: Value;
  label: string;
  // Under it, when they are listed
  help?: string;
  disabled?: boolean;
}

// One of several, listed when pressed
export function Select<Value extends string>({ value, options, onChange, label, title, disabled = false, style }: {
  value: Value;
  options: Option<Value>[];
  onChange: (value: Value) => void;
  // Above it
  label?: string;
  // Of the list; told by screen readers
  title?: string;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const shown = options.find((option) => option.value === value)?.label ?? value;
  const name = title ?? label ?? 'Choose';
  return (
    <View style={[styles.field, style]}>
      {label !== undefined && (
        <Words tone="muted" size={12}>
          {label}
        </Words>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}: ${shown}`}
        disabled={disabled}
        style={({ pressed }) => [
          styles.select,
          { backgroundColor: theme.surface2, borderColor: theme.borderStrong, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 },
        ]}
        onPress={() => setOpen(true)}
      >
        <Words lines={1} style={styles.selected}>
          {shown}
        </Words>
        <Icon of={ChevronDownIcon} size={14} color={theme.textMuted} />
      </Pressable>
      <Sheet title={name} open={open} onClose={() => setOpen(false)}>
        {options.map((option) => (
          <Item
            key={option.value}
            label={option.label}
            help={option.help}
            disabled={option.disabled}
            chosen={option.value === value}
            onPress={() => {
              setOpen(false);
              onChange(option.value);
            }}
          />
        ))}
      </Sheet>
    </View>
  );
}

// A row of a sheet to press: one of a list, or something to do
export function Item({ label, help, icon, chosen, danger = false, disabled = false, onPress, children }: {
  label: string;
  help?: string;
  icon?: ReactNode;
  // Of a list, one or several of which may be
  chosen?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onPress: () => void;
  // At its end
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole={chosen === undefined ? 'button' : 'radio'}
      accessibilityLabel={label}
      accessibilityState={{ checked: chosen, disabled }}
      disabled={disabled}
      style={({ pressed }) => [styles.item, { backgroundColor: pressed ? theme.surface3 : 'transparent', opacity: disabled ? 0.45 : 1 }]}
      onPress={onPress}
    >
      {icon}
      <View style={styles.itemText}>
        <Words size={15} tone={danger ? 'danger' : chosen ? 'accent' : 'plain'}>
          {label}
        </Words>
        {help !== undefined && (
          <Words size={12} tone="muted">
            {help}
          </Words>
        )}
      </View>
      {children}
      {chosen && <Icon of={CheckIcon} size={18} color={theme.accent} />}
    </Pressable>
  );
}

// What a widget offers to do, where the page has a menu
export function Menu({ title, items, open, onClose }: { title: string; items: MenuItem[]; open: boolean; onClose: () => void }) {
  return (
    <Sheet title={title} open={open} onClose={onClose}>
      <View>
        {items.map(({ label, run, disabled, danger }) => (
          <Item
            key={label}
            label={label}
            disabled={disabled}
            danger={danger}
            onPress={() => {
              onClose();
              run();
            }}
          />
        ))}
      </View>
    </Sheet>
  );
}

// A number between two, slid to; onDone once it is let go
export function Slider({ value, from, to, step, label, disabled = false, onChange, onDone, style }: {
  value: number;
  from: number;
  to: number;
  step: number;
  label: string;
  disabled?: boolean;
  onChange: (value: number) => void;
  onDone?: (value: number) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  const [width, setWidth] = useState(0);
  const latest = useRef(value);
  const before = useRef(value);
  const room = Math.max(1, width - KNOB);
  const at = (x: number) => {
    const share = Math.min(1, Math.max(0, (x - KNOB / 2) / room));
    const steps = Math.round((share * (to - from)) / step);
    // Without the binary fractions' tail
    return Number(Math.min(to, from + steps * step).toPrecision(12));
  };
  const slide = (x: number) => {
    if (!disabled) {
      latest.current = at(x);
      onChange(latest.current);
    }
  };
  const gesture = usePointers(
    {
      down: () => {
        latest.current = before.current = value;
      },
      move: (_, point) => slide(point.x),
      up: (_, cancelled) => !cancelled && !disabled && latest.current !== before.current && onDone?.(latest.current),
    },
    true,
  );
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: String(value) }}
        style={[styles.slider, disabled && styles.sliderOff, style]}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
        <View style={[styles.sliderTrack, { backgroundColor: theme.surface3 }]}>
          <View style={{ width: `${share * 100}%`, height: '100%', backgroundColor: theme.accent }} />
        </View>
        <View style={[styles.sliderKnob, { left: share * room, backgroundColor: theme.accent, borderColor: theme.surface }]} />
      </View>
    </GestureDetector>
  );
}

// One of a few, all of them seen: a widget's views
export function Tabs<Value extends string>({ value, options, onChange, style }: {
  value: Value;
  options: Option<Value>[];
  onChange: (value: Value) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <ScrollView
      horizontal
      nestedScrollEnabled
      showsHorizontalScrollIndicator={false}
      style={[styles.tabs, style]}
      contentContainerStyle={styles.tabsRow}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.tab,
              { backgroundColor: selected ? theme.accentSoft : 'transparent', opacity: pressed ? 0.6 : 1 },
            ]}
            onPress={() => onChange(option.value)}
          >
            <Words bold tone={selected ? 'accent' : 'muted'} lines={1}>
              {option.label}
            </Words>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Toggle({ label, help, on, disabled = false, onChange, style }: {
  label: string;
  help?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = useTheme();
  return (
    <View style={[styles.toggle, style]}>
      <View style={styles.itemText}>
        <Words size={14}>{label}</Words>
        {help !== undefined && (
          <Words size={12} tone="muted">
            {help}
          </Words>
        )}
      </View>
      <Switch
        accessibilityLabel={label}
        value={on}
        disabled={disabled}
        trackColor={{ false: theme.borderStrong, true: theme.accent }}
        thumbColor="#fff"
        onValueChange={onChange}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  input: { minHeight: 42, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderRadius: 8, fontSize: 14 },
  mono: { fontFamily: MONO, fontSize: 13 },
  disabled: { opacity: 0.55 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingLeft: 9, borderWidth: 1, borderRadius: 8 },
  searchInput: { flex: 1, paddingVertical: 0, fontSize: 13.5 },
  select: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderRadius: 8,
  },
  selected: { flex: 1 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  itemText: { flex: 1, gap: 2 },
  tabs: { flexGrow: 0, flexShrink: 0 },
  tabsRow: { alignItems: 'center', gap: 2, paddingHorizontal: 8 },
  tab: { minHeight: 34, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 17 },
  slider: { height: 36, justifyContent: 'center' },
  sliderOff: { opacity: 0.45 },
  sliderTrack: { height: 5, borderRadius: 3, overflow: 'hidden' },
  sliderKnob: { position: 'absolute', width: KNOB, height: KNOB, borderWidth: 2, borderRadius: KNOB / 2 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
});
