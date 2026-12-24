// Over the panel, from the bottom: what is chosen from, filled in, or read in
// full, where the page has a menu, a dialog or a pane beside

import { useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { CloseIcon } from '../../src/client/icons.tsx';
import { useBottomInset, useTopInset } from './insets.ts';
import { Notes } from './notes.tsx';
import { IconButton, Words } from './parts.tsx';
import { useTheme } from './theme.ts';

// The height of its buttons, which the notes leave in sight
const FOOTER = 64;

export interface SheetProps {
  title: string;
  // Beside the title, e.g. buttons
  tools?: ReactNode;
  open: boolean;
  // Also with the phone's back button, or a touch outside it
  onClose: () => void;
  // As tall as the phone: a list, a text. What it holds scrolls by itself.
  tall?: boolean;
  // Below what scrolls: its buttons
  footer?: ReactNode;
  children: ReactNode;
}

export function Sheet({ title, tools, open, onClose, tall = false, footer, children }: SheetProps) {
  const theme = useTheme();
  const [height, setHeight] = useState(0);
  const inset = useBottomInset(height);
  return (
    <Modal visible={open} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fills}>
        <KeyboardAvoidingView
          behavior="padding"
          style={styles.whole}
          onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
        >
          <Pressable style={styles.outside} onPress={onClose} accessible={false} />
          <View
            style={[
              styles.sheet,
              tall && styles.tall,
              { paddingBottom: inset, backgroundColor: theme.surface, borderColor: theme.borderStrong },
            ]}
          >
            <View style={styles.header}>
              <Words bold size={16} lines={1} style={styles.title}>
                {title}
              </Words>
              {tools}
              <IconButton icon={CloseIcon} label="Close" onPress={onClose} />
            </View>
            {tall ? (
              <View style={styles.body}>{children}</View>
            ) : (
              <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
                {children}
              </ScrollView>
            )}
            {footer && <View style={[styles.footer, { borderColor: theme.border }]}>{footer}</View>}
          </View>
          <Notes bottom={inset + (footer ? FOOTER : 0)} />
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

// The whole of the phone, for what is worked in at length, as a terminal: it
// has its own buttons, one of which closes it
export function Cover({ background, onClose, children }: { background: string; onClose: () => void; children: ReactNode }) {
  const [height, setHeight] = useState(0);
  const [top, bottom] = [useTopInset(), useBottomInset(height)];
  return (
    <Modal visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.fills}>
        <KeyboardAvoidingView
          behavior="padding"
          style={[styles.fills, { backgroundColor: background }]}
          onLayout={({ nativeEvent }) => setHeight(nativeEvent.layout.height)}
        >
          <View style={[styles.fills, { paddingTop: top, paddingBottom: bottom }]}>{children}</View>
          <Notes top={top + FOOTER} />
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  whole: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.5)' },
  outside: { flex: 1, minHeight: 64 },
  sheet: { flexShrink: 1, borderTopWidth: 1, borderTopLeftRadius: 16, borderTopRightRadius: 16 },
  tall: { height: '100%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingLeft: 16, paddingRight: 6, paddingTop: 4 },
  title: { flex: 1 },
  body: { flex: 1 },
  content: { gap: 10, paddingHorizontal: 12, paddingBottom: 16 },
  footer: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, padding: 12, borderTopWidth: 1 },
});
