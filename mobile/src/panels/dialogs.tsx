// Questions over the panels, one at a time: useDialogs().confirm(...), as the
// page's (src/client/dialogs.tsx)

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { MONO, RADIUS, useTheme } from '../theme.ts';

export interface ConfirmOptions {
  title: string;
  message?: string;
  // Below the message, as it is written: a command
  code?: string;
  confirmLabel?: string;
  danger?: boolean;
}

export interface Dialogs {
  // false: cancelled, or left with the phone's back button
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const DialogsContext = createContext<Dialogs | null>(null);

export function useDialogs(): Dialogs {
  const dialogs = useContext(DialogsContext);
  if (!dialogs) {
    throw new Error('No dialogs outside the panels');
  }
  return dialogs;
}

export function DialogsProvider({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const [asked, setAsked] = useState<ConfirmOptions | null>(null);
  const answerRef = useRef<((answer: boolean) => void) | null>(null);

  const answer = useCallback((value: boolean) => {
    answerRef.current?.(value);
    answerRef.current = null;
    setAsked(null);
  }, []);
  const dialogs = useMemo<Dialogs>(
    () => ({
      confirm: (options) =>
        new Promise((resolve) => {
          // Another's question, not answered yet
          answerRef.current?.(false);
          answerRef.current = resolve;
          setAsked(options);
        }),
    }),
    [],
  );

  return (
    <DialogsContext.Provider value={dialogs}>
      {children}
      <Modal visible={asked !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={() => answer(false)}>
        <Pressable style={styles.backdrop} onPress={() => answer(false)} accessible={false}>
          {asked && (
            // Its own touches do not cancel
            <Pressable style={[styles.dialog, { backgroundColor: theme.surface }]} accessible={false}>
              <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
                {asked.title}
              </Text>
              {asked.message && <Text style={{ color: theme.textMuted }}>{asked.message}</Text>}
              {asked.code && (
                <ScrollView style={[styles.code, { backgroundColor: theme.bg }]}>
                  <Text style={{ color: theme.text, fontFamily: MONO, fontSize: 12 }}>{asked.code}</Text>
                </ScrollView>
              )}
              <View style={styles.buttons}>
                <DialogButton label="Cancel" color={theme.text} background={theme.surface3} onPress={() => answer(false)} />
                <DialogButton
                  label={asked.confirmLabel ?? 'OK'}
                  color="#fff"
                  background={asked.danger ? '#c93434' : theme.accentStrong}
                  onPress={() => answer(true)}
                />
              </View>
            </Pressable>
          )}
        </Pressable>
      </Modal>
    </DialogsContext.Provider>
  );
}

function DialogButton(props: { label: string; color: string; background: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, { backgroundColor: props.background, opacity: pressed ? 0.7 : 1 }]}
      onPress={props.onPress}
    >
      <Text style={[styles.buttonText, { color: props.color }]}>{props.label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  dialog: { width: '100%', maxWidth: 420, gap: 12, padding: 20, borderRadius: RADIUS + 4 },
  title: { fontSize: 17, fontWeight: '600' },
  code: { maxHeight: 200, padding: 10, borderRadius: 6 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  button: { minWidth: 84, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 8 },
  buttonText: { fontSize: 15, fontWeight: '600' },
});
