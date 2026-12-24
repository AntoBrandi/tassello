// The lines of a text file edited on a phone, in its own field, with its
// keyboard, its selection and its clipboard: all of a file, or, of a long one,
// those around the caret, for the keyboard to keep up.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, TextInput } from 'react-native';

import { linesAround, rangeOf } from '../../../../src/client/widgets/file_manager/code_view.ts';
import type { ReadTab } from '../../../../src/client/widgets/file_manager/documents.ts';
import type { FileManagerAction } from '../../../../src/client/widgets/file_manager/session.ts';
import { applyChange, diffText, lineAt, newLine, typedAt, type EditKind, type Selection } from '../../../../src/client/widgets/file_manager/text_edit.ts';
import { Button, Words } from '../../parts.tsx';
import { MONO, useTheme } from '../../theme.ts';
import { FONT, LINE } from './CodeView.tsx';

// While the field takes a selection, it tells others: not the finger's
const PLACING_MS = 300;

interface Shown {
  // Of all the text, what is before and after the lines shown: it stays as
  // they are edited
  before: number;
  after: number;
  // As the field has it; any other was made by a tool, or read again
  text: string;
  // Set by a tool, not by the finger: given to the field, once
  placed?: Selection;
}

function around(text: string, starts: readonly number[], selection: Selection): Shown {
  const { from, to } = rangeOf(linesAround(starts, text.length, lineAt(starts, selection.end)), starts, text.length);
  return { before: from, after: text.length - to, text, placed: selection };
}

export interface EditFieldProps {
  tab: ReadTab;
  starts: readonly number[];
  dispatch: (action: FileManagerAction) => void;
}

export function EditField({ tab, starts, dispatch }: EditFieldProps) {
  const theme = useTheme();
  const { id, text, selection } = tab;
  const [state, setState] = useState(() => around(text, starts, selection));
  let field = state;
  if (field.text !== text) {
    const change = diffText(field.text, text);
    const within = change !== null && change.from >= field.before && change.from + change.removed.length <= field.text.length - field.after;
    field = within ? { ...field, text, placed: selection } : around(text, starts, selection);
    setState(field);
  }
  const { before, after, placed } = field;
  const shown = text.slice(before, text.length - after);

  // The latest, for what the field tells before this is drawn again
  const latest = useRef({ text, selection });
  const placing = useRef<{ at: Selection; since: number } | null>(null);
  useLayoutEffect(() => {
    latest.current = { text, selection };
  }, [text, selection]);
  useLayoutEffect(() => {
    if (placed) {
      placing.current = { at: placed, since: Date.now() };
    }
  }, [placed]);

  const onChange = (next: string) => {
    const { text: was, selection: at } = latest.current;
    const differs = diffText(was.slice(before, was.length - after), next);
    if (!differs) {
      return;
    }
    const change = typedAt(was, { ...differs, from: before + differs.from }, at.start);
    const { from, removed } = change;
    const end = from + removed.length;
    // A new line indented as the one it breaks
    const inserted = change.inserted === '\n' ? newLine(was, from) : change.inserted;
    const all = applyChange(was, { from, removed, inserted });
    const caret = { start: from + inserted.length, end: from + inserted.length };
    const kind: EditKind =
      removed === '' && inserted.length <= 2 && !inserted.includes('\n') ? 'type' : inserted === '' && removed.length <= 2 ? 'delete' : 'other';
    latest.current = { text: all, selection: caret };
    if (inserted === change.inserted) {
      placing.current = null;
      setState({ before, after, text: all });
    } else {
      // Given back to the field, which tells where its own caret was first
      placing.current = { at: caret, since: Date.now() };
    }
    dispatch({
      type: 'edit',
      id,
      text: all,
      step: { change: { from, removed, inserted }, before: { start: kind === 'delete' ? end : from, end }, after: caret },
      kind,
      time: Date.now(),
    });
  };

  const onSelect = (at: Selection) => {
    const next = { start: before + at.start, end: before + at.end };
    const { current: waited } = placing;
    if (waited && Date.now() - waited.since < PLACING_MS) {
      if (next.start !== waited.at.start || next.end !== waited.at.end) {
        return;
      }
    }
    placing.current = null;
    if (placed) {
      setState((now) => ({ ...now, placed: undefined }));
    }
    const { selection: was } = latest.current;
    if (next.start !== was.start || next.end !== was.end) {
      latest.current = { ...latest.current, selection: next };
      dispatch({ type: 'view', id, selection: next });
    }
  };

  const linesBefore = useMemo(() => lineAt(starts, before), [starts, before]);
  const linesAfter = useMemo(() => starts.length - 1 - lineAt(starts, text.length - after), [starts, text, after]);
  // The lines around the first, or the last, of those shown
  const moveTo = (offset: number) => {
    const at = { start: offset, end: offset };
    dispatch({ type: 'view', id, selection: at });
    setState(around(text, starts, at));
  };
  const within = (offset: number) => Math.min(shown.length, Math.max(0, offset - before));

  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <>
      {linesBefore > 0 && <Button label={`${linesBefore.toLocaleString()} lines above`} style={styles.more} onPress={() => moveTo(before - 1)} />}
      <TextInput
        ref={input}
        multiline
        value={shown}
        selection={placed && { start: within(placed.start), end: within(placed.end) }}
        onChangeText={onChange}
        onSelectionChange={({ nativeEvent }) => onSelect(nativeEvent.selection)}
        accessibilityLabel={`The text of ${tab.path}`}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        autoComplete="off"
        importantForAutofill="no"
        textAlignVertical="top"
        style={[styles.field, { color: theme.text, backgroundColor: theme.bg }]}
      />
      {linesAfter > 0 && (
        <Button label={`${linesAfter.toLocaleString()} lines below`} style={styles.more} onPress={() => moveTo(text.length - after + 1)} />
      )}
      {(linesBefore > 0 || linesAfter > 0) && (
        <Words size={11.5} tone="muted" style={styles.note}>
          A long file, edited a part at a time
        </Words>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  field: { flex: 1, padding: 10, fontFamily: MONO, fontSize: FONT, lineHeight: LINE },
  more: { minHeight: 34, borderRadius: 0 },
  note: { paddingHorizontal: 12, paddingTop: 4 },
});
