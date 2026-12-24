// The behavior tree editor's file as text, and where a new one or a copy goes

import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { FolderIcon } from '../../../../src/client/icons.tsx';
import { FORMATS, useNewFile, useXmlDraft, type NewFileProps } from '../../../../src/client/widgets/behavior_tree/editor_files.ts';
import type { XmlDocument } from '../../../../src/client/widgets/behavior_tree/xml_document.ts';
import { Field, Select } from '../../fields.tsx';
import { Button, Words } from '../../parts.tsx';
import { RobotFiles } from '../../robot_files.tsx';
import { Sheet } from '../../sheet.tsx';
import { MONO, useTheme } from '../../theme.ts';

export function NewFileSheet(props: NewFileProps) {
  const [browsing, setBrowsing] = useState(false);
  const file = useNewFile(props);
  const { saving, valid, error } = file;
  return (
    <Sheet
      title={file.title}
      open
      onClose={props.onClose}
      footer={
        <>
          <Button icon={FolderIcon} label="Folder…" onPress={() => setBrowsing(true)} />
          {error?.exists && <Button kind="danger" label="Replace it" disabled={saving} onPress={() => void file.save(true)} />}
          <Button kind="primary" label={file.confirmLabel} disabled={saving || !valid} onPress={() => void file.save(false)} />
        </>
      }
    >
      <Field
        label="File on the robot"
        value={file.path}
        mono
        autoFocus
        problem={error?.message}
        help="An XML file: /…, ~/…"
        onChange={file.setPath}
        onSubmit={() => valid && !saving && void file.save(false)}
      />
      {props.mode === 'new' && <Select label="Format" value={file.format} options={FORMATS} onChange={file.setFormat} />}
      {browsing && (
        <RobotFiles
          kind="folder"
          start={file.folder}
          onChoose={(folder) => {
            setBrowsing(false);
            file.setFolder(folder);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </Sheet>
  );
}

// What is typed becomes the tree once it is XML again
export function XmlSheet({ name, text, onDocument, onDone, onClose }: {
  name: string;
  text: string;
  onDocument: (document: XmlDocument) => void;
  onDone: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const { draft, error, type, done } = useXmlDraft(text, onDocument, onDone);
  // From its start, where a field shows its end; its own once touched
  const [start, setStart] = useState<{ start: number; end: number } | undefined>({ start: 0, end: 0 });
  return (
    <Sheet title={name} open tall onClose={onClose}>
      <TextInput
        accessibilityLabel="The file’s XML"
        multiline
        value={draft}
        onChangeText={type}
        selection={start}
        onFocus={() => setStart(undefined)}
        onBlur={done}
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        style={[styles.xml, { color: theme.text, backgroundColor: theme.bg }]}
      />
      {error && (
        <View style={[styles.error, { borderColor: theme.danger }]}>
          <Words size={12} tone="danger">
            {error}
          </Words>
        </View>
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  xml: { flex: 1, padding: 12, fontFamily: MONO, fontSize: 12, textAlignVertical: 'top' },
  error: { padding: 12, borderTopWidth: 1 },
});
