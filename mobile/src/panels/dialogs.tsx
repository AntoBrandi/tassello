// Questions over the panels, one at a time: useDialogs().confirm(...) and
// .prompt(...), as the page's (src/client/dialogs.tsx)

import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Field } from '../fields.tsx';
import { Button } from '../parts.tsx';
import { MONO, RADIUS, useTheme } from '../theme.ts';

export interface ConfirmOptions {
  title: string;
  // Text
  message?: ReactNode;
  // Below the message, as it is written: a command
  code?: string;
  confirmLabel?: string;
  danger?: boolean;
}

export interface PromptOptions {
  title: string;
  label: string;
  initial?: string;
  confirmLabel?: string;
}

export interface Dialogs {
  // false: cancelled, or left with the phone's back button
  confirm: (options: ConfirmOptions) => Promise<boolean>;
  // null if cancelled
  prompt: (options: PromptOptions) => Promise<string | null>;
}

type Asked = ({ kind: 'confirm' } & ConfirmOptions) | ({ kind: 'prompt' } & PromptOptions);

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
  const [asked, setAsked] = useState<Asked | null>(null);
  const [text, setText] = useState('');
  // null: cancelled
  const answerRef = useRef<((text: string | null) => void) | null>(null);

  const answer = useCallback((value: string | null) => {
    answerRef.current?.(value);
    answerRef.current = null;
    setAsked(null);
  }, []);
  const dialogs = useMemo<Dialogs>(() => {
    const ask = (question: Asked) =>
      new Promise<string | null>((resolve) => {
        // Another's question, not answered yet
        answerRef.current?.(null);
        answerRef.current = resolve;
        setText(question.kind === 'prompt' ? (question.initial ?? '') : '');
        setAsked(question);
      });
    return {
      confirm: (options) => ask({ kind: 'confirm', ...options }).then((given) => given !== null),
      prompt: (options) => ask({ kind: 'prompt', ...options }),
    };
  }, []);

  return (
    <DialogsContext.Provider value={dialogs}>
      {children}
      <Modal visible={asked !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={() => answer(null)}>
        <KeyboardAvoidingView behavior="padding" style={styles.whole}>
          <Pressable style={styles.backdrop} onPress={() => answer(null)} accessible={false}>
            {asked && (
              // Its own touches do not cancel
              <Pressable style={[styles.dialog, { backgroundColor: theme.surface }]} accessible={false}>
                <Text style={[styles.title, { color: theme.text }]} accessibilityRole="header">
                  {asked.title}
                </Text>
                {asked.kind === 'prompt' && (
                  <Field label={asked.label} value={text} onChange={setText} mono autoFocus selected onSubmit={() => answer(text)} />
                )}
                {asked.kind === 'confirm' && asked.message && <Text style={{ color: theme.textMuted }}>{asked.message}</Text>}
                {asked.kind === 'confirm' && asked.code && (
                  <ScrollView style={[styles.code, { backgroundColor: theme.bg }]}>
                    <Text style={{ color: theme.text, fontFamily: MONO, fontSize: 12 }}>{asked.code}</Text>
                  </ScrollView>
                )}
                <View style={styles.buttons}>
                  <Button label="Cancel" style={styles.button} onPress={() => answer(null)} />
                  <Button
                    label={asked.confirmLabel ?? 'OK'}
                    kind={asked.kind === 'confirm' && asked.danger ? 'danger' : 'primary'}
                    style={styles.button}
                    onPress={() => answer(text)}
                  />
                </View>
              </Pressable>
            )}
          </Pressable>
        </KeyboardAvoidingView>
      </Modal>
    </DialogsContext.Provider>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: 'rgba(0, 0, 0, 0.55)' },
  dialog: { width: '100%', maxWidth: 420, gap: 12, padding: 20, borderRadius: RADIUS + 4 },
  title: { fontSize: 17, fontWeight: '600' },
  code: { maxHeight: 200, padding: 10, borderRadius: 6 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 4 },
  button: { minWidth: 84, minHeight: 44 },
});
