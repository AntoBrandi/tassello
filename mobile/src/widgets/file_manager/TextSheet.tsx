// A text file on a phone, over the panels: read highlighted, with its search,
// and edited where it was touched (EditField.tsx), undone and saved

import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CloseIcon,
  MoreIcon,
  PencilIcon,
  RedoIcon,
  SaveIcon,
  SearchIcon,
  UndoIcon,
} from '../../../../src/client/icons.tsx';
import type { MenuItem } from '../../../../src/client/menu.ts';
import { isRead, type ReadTab } from '../../../../src/client/widgets/file_manager/documents.ts';
import type { FileManager } from '../../../../src/client/widgets/file_manager/file_manager.ts';
import { FIND_OPTIONS, useFind, type Finder } from '../../../../src/client/widgets/file_manager/find.ts';
import { copyText } from '../../../../src/client/widgets/file_manager/folders.ts';
import { commentOf, LANGUAGES, type Language } from '../../../../src/client/widgets/file_manager/highlight.ts';
import { baseName } from '../../../../src/client/widgets/file_manager/model.ts';
import { isDirty, type TextTab } from '../../../../src/client/widgets/file_manager/session.ts';
import { banners, caretText, INDENTS, textStatus } from '../../../../src/client/widgets/file_manager/status.ts';
import {
  diffText,
  indentLines,
  lineStarts,
  toggleComment,
  type Edit,
  type Indent,
  type Selection,
} from '../../../../src/client/widgets/file_manager/text_edit.ts';
import { notify } from '../../../../src/client/notifications.tsx';
import { Field, Menu, SearchField, Select } from '../../fields.tsx';
import { Message } from '../../panels/Reached.tsx';
import { Button, IconButton, Toolbar, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { useTheme } from '../../theme.ts';
import { CodeView, type CodeViewHandle } from './CodeView.tsx';
import { EditField } from './EditField.tsx';
import { Banners, SaveAsSheet } from './FileSheets.tsx';
import { IndentIcon, OutdentIcon } from './parts.tsx';

const TONES = { idle: 'muted', running: 'muted', success: 'muted', changed: 'warning', error: 'danger' } as const;

function FindBar({ finder, readOnly }: { finder: Finder; readOnly: boolean }) {
  const theme = useTheme();
  const { find, setFind, matches, error, status, step } = finder;
  const none = matches.length === 0;
  return (
    <View style={[styles.find, { borderColor: theme.border }]}>
      <View style={styles.row}>
        <SearchField value={find.query} placeholder="Find" problem={error !== null} style={styles.fills} onChange={(query) => setFind({ ...find, query })} />
        <IconButton icon={ArrowUpIcon} label="Previous" disabled={none} onPress={() => step(-1)} />
        <IconButton icon={ArrowDownIcon} label="Next" disabled={none} onPress={() => step(1)} />
        <IconButton icon={CloseIcon} label="Close the search" onPress={finder.stop} />
      </View>
      <View style={styles.row}>
        {FIND_OPTIONS.map(({ key, label, title }) => (
          <Button
            key={key}
            label={label}
            title={title}
            kind={find.options[key] ? 'primary' : 'plain'}
            style={styles.option}
            onPress={() => setFind({ ...find, options: { ...find.options, [key]: !find.options[key] } })}
          />
        ))}
        {!readOnly && (
          <Button label="Replace" kind={find.replace ? 'primary' : 'plain'} style={styles.option} onPress={() => setFind({ ...find, replace: !find.replace })} />
        )}
        <Words size={12.5} tone={error || (none && find.query) ? 'danger' : 'muted'} style={styles.count}>
          {status}
        </Words>
      </View>
      {find.replace && !readOnly && (
        <View style={styles.row}>
          <Field
            value={find.replacement}
            mono
            placeholder={find.options.regex ? 'Replace with ($1: a group)' : 'Replace with'}
            style={styles.fills}
            onChange={(replacement) => setFind({ ...find, replacement })}
          />
          <Button label="This" title="Replace this one" disabled={none} onPress={finder.replaceOne} />
          <Button label="All" title="Replace them all" disabled={none} onPress={finder.replaceEvery} />
        </View>
      )}
    </View>
  );
}

// How it is highlighted, indented and written
function SettingsSheet({ tab, files, onClose }: { tab: ReadTab; files: FileManager; onClose: () => void }) {
  const set = (settings: { language?: Language; indent?: Indent; eol?: '\n' | '\r\n' }) => files.dispatch({ type: 'settings', id: tab.id, ...settings });
  return (
    <Sheet title={baseName(tab.path)} open onClose={onClose}>
      <Select<Language>
        label="Highlighting"
        value={tab.language}
        options={LANGUAGES.map(({ id, label }) => ({ value: id, label }))}
        onChange={(language) => set({ language })}
      />
      <Select
        label="Indentation"
        value={String(tab.indent)}
        options={INDENTS.map(({ value, label }) => ({ value: String(value), label }))}
        onChange={(value) => set({ indent: value === 'tab' ? 'tab' : (Number(value) as Indent) })}
      />
      <Select
        label="Line ends"
        value={tab.eol}
        disabled={files.readOnly}
        options={[
          { value: '\n', label: 'LF', help: 'Linux’s' },
          { value: '\r\n', label: 'CRLF', help: 'Windows’' },
        ]}
        onChange={(eol) => set({ eol })}
      />
    </Sheet>
  );
}

function TextFile({ files, tab }: { files: FileManager; tab: ReadTab }) {
  const theme = useTheme();
  const { dispatch, readOnly } = files;
  const { id, text, language, indent } = tab;
  const [editing, setEditing] = useState(false);
  // On a phone, unless asked not to
  const [wrap, setWrap] = useState(true);
  const [opened, setOpened] = useState<'menu' | 'settings' | null>(null);
  const view = useRef<CodeViewHandle>(null);
  const lines = useMemo(() => text.split('\n'), [text]);
  const starts = useMemo(() => lineStarts(text), [text]);
  const saving = files.saving === id;

  const edit = (next: string, after: Selection) => {
    const change = diffText(text, next);
    if (change && !readOnly) {
      dispatch({ type: 'edit', id, text: next, step: { change, before: tab.selection, after }, kind: 'other', time: Date.now() });
    }
  };
  const use = (tool: (text: string, selection: Selection) => Edit) => {
    const done = tool(text, tab.selection);
    edit(done.text, done.selection);
  };
  const finder = useFind({
    text,
    readOnly,
    selection: () => tab.selection,
    select: (selection) => {
      dispatch({ type: 'view', id, selection });
      view.current?.reveal(selection.start);
    },
    reveal: (offset) => view.current?.reveal(offset),
    edit,
  });
  const { find } = finder;

  // Undone or replaced while it is read: seen
  const seen = useRef(text);
  useEffect(() => {
    if (seen.current !== text) {
      seen.current = text;
      view.current?.reveal(tab.selection.start);
    }
  }, [text, tab.selection]);

  const goToLine = async () => {
    const line = await files.askLine(tab);
    if (line !== null) {
      const at = starts[line - 1];
      setEditing(false);
      dispatch({ type: 'view', id, selection: { start: at, end: at } });
      view.current?.reveal(at);
    }
  };
  const comment = commentOf(language);
  const dirty = isDirty(tab);
  const menu: MenuItem[] = [
    { label: 'Save as…', disabled: readOnly, run: () => files.setSaveAs(id) },
    { label: 'Download', run: () => files.download([tab.path]) },
    { label: 'Copy the text', run: () => void copyText(text).then(() => notify(`Copied the text of ${baseName(tab.path)}`)) },
    { label: 'Go to line…', run: () => void goToLine() },
    { label: wrap ? 'Do not wrap the lines' : 'Wrap long lines', run: () => setWrap(!wrap) },
    { label: 'Highlighting, indentation, line ends…', run: () => setOpened('settings') },
    { label: dirty ? 'Discard the changes' : 'Read it again', danger: dirty, run: () => void files.reload(tab) },
    ...files.tabMenu(tab),
  ];
  const status = textStatus(tab, saving, false);
  return (
    <View style={styles.fills}>
      <Toolbar style={styles.toolbar}>
        {!readOnly && (
          <Button
            icon={editing ? CheckIcon : PencilIcon}
            label={editing ? 'Done' : 'Edit'}
            style={styles.edit}
            onPress={() => {
              finder.stop();
              setEditing(!editing);
            }}
          />
        )}
        {!readOnly && <IconButton icon={SaveIcon} label="Save" tone="accent" disabled={!files.canSave(tab)} onPress={() => void files.save(tab)} />}
        {!readOnly && <IconButton icon={UndoIcon} label="Undo" disabled={tab.history.past.length === 0} onPress={() => dispatch({ type: 'undo', id })} />}
        {!readOnly && <IconButton icon={RedoIcon} label="Redo" disabled={tab.history.future.length === 0} onPress={() => dispatch({ type: 'redo', id })} />}
        {editing ? (
          <>
            <IconButton icon={OutdentIcon} label="Indent less" onPress={() => use((all, at) => indentLines(all, at, indent, true))} />
            <IconButton icon={IndentIcon} label="Indent" onPress={() => use((all, at) => indentLines(all, at, indent, false))} />
            {comment !== null && (
              <Button label={comment} title="Comment out" style={styles.option} onPress={() => use((all, at) => toggleComment(all, at, comment))} />
            )}
          </>
        ) : (
          <>
            <View style={styles.fills} />
            <IconButton icon={SearchIcon} label="Find" on={find.open} onPress={() => (find.open ? finder.stop() : finder.start('', false))} />
            <IconButton icon={MoreIcon} label="More on the file" onPress={() => setOpened('menu')} />
          </>
        )}
      </Toolbar>
      <Banners list={banners({ tab, listing: null, offline: files.offline })} dispatch={dispatch} />
      {editing ? (
        <EditField tab={tab} starts={starts} dispatch={dispatch} />
      ) : (
        <>
          {find.open && <FindBar finder={finder} readOnly={readOnly} />}
          <CodeView
            ref={view}
            text={text}
            lines={lines}
            starts={starts}
            language={language}
            wrap={wrap}
            matches={finder.matches}
            current={finder.current}
            caret={tab.selection.end}
            onTouch={(offset) => dispatch({ type: 'view', id, selection: { start: offset, end: offset } })}
          />
        </>
      )}
      <View style={[styles.status, { borderColor: theme.border }]}>
        <Words size={12} lines={1} tone={TONES[status.tone]} style={styles.fills}>
          {status.text}
        </Words>
        <Words size={12} lines={1} tone="muted">
          {caretText(tab)}
        </Words>
      </View>
      {opened === 'menu' && <Menu title={baseName(tab.path)} open items={menu} onClose={() => setOpened(null)} />}
      {opened === 'settings' && <SettingsSheet tab={tab} files={files} onClose={() => setOpened(null)} />}
      {files.saveAs === id && <SaveAsSheet tab={tab} files={files} />}
    </View>
  );
}

export function TextSheet({ files, tab }: { files: FileManager; tab: TextTab }) {
  return (
    <Sheet
      title={baseName(tab.path)}
      open
      tall
      onClose={() => void files.close(tab)}
      footer={tab.error !== null && !isRead(tab) && <Button label="Download it" onPress={() => files.download([tab.path])} />}
    >
      {isRead(tab) ? <TextFile key={tab.id} files={files} tab={tab} /> : <Message text={tab.error ?? 'Reading…'} error={tab.error !== null} />}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  toolbar: { flexWrap: 'nowrap', gap: 2 },
  edit: { minHeight: 36, paddingHorizontal: 12, marginRight: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  find: { gap: 6, padding: 8, borderBottomWidth: 1 },
  option: { minHeight: 34, minWidth: 40, paddingHorizontal: 10 },
  count: { flex: 1, textAlign: 'right' },
  status: { flexDirection: 'row', gap: 10, paddingHorizontal: 12, paddingVertical: 5, borderTopWidth: 1 },
});
