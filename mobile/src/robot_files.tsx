// The robot's directories and files of a kind, to choose one from: the page's
// FileBrowser (src/client/editor/FileInput.tsx)

import { StyleSheet, View } from 'react-native';

import type { FileKind } from '../../src/client/api.ts';
import { KINDS, useRobotFiles } from '../../src/client/editor/robot_files.ts';
import { ArrowUpIcon, FileIcon, FolderIcon } from '../../src/client/icons.tsx';
import { Item } from './fields.tsx';
import { Button, IconButton, List, Words } from './parts.tsx';
import { Sheet } from './sheet.tsx';
import { Icon } from './svg.tsx';
import { useTheme } from './theme.ts';

export interface RobotFilesProps {
  kind: FileKind;
  // A directory of the robot, or a file in it; else its home
  start: string;
  onChoose: (path: string) => void;
  onClose: () => void;
}

// A file is chosen by touching it, a folder by going into it
export function RobotFiles({ kind, start, onChoose, onClose }: RobotFilesProps) {
  const theme = useTheme();
  const { dir, entries, error, join, enter, up, chosen } = useRobotFiles(kind, start);
  return (
    <Sheet
      title={KINDS[kind].title}
      open
      tall
      onClose={onClose}
      footer={kind === 'folder' && <Button label="Choose this folder" kind="primary" disabled={!chosen} onPress={() => chosen && onChoose(chosen)} />}
    >
      <View style={[styles.path, { borderColor: theme.border }]}>
        <IconButton icon={ArrowUpIcon} label="Up" disabled={!up} onPress={() => up?.()} />
        <Words mono size={12.5} style={styles.dir}>
          {dir}
        </Words>
      </View>
      {error && (
        <Words tone="danger" style={styles.words}>
          {error}
        </Words>
      )}
      <List
        data={entries ?? []}
        keyExtractor={(entry) => entry.name}
        ListEmptyComponent={
          <Words tone="muted" style={styles.words}>
            {entries ? KINDS[kind].none : 'Reading…'}
          </Words>
        }
        renderItem={({ item }) => (
          <Item
            label={item.name}
            icon={<Icon of={item.kind === 'dir' ? FolderIcon : FileIcon} size={20} color={item.kind === 'dir' ? theme.accent : theme.textMuted} />}
            onPress={() => (item.kind === 'dir' ? enter(item.name) : onChoose(join(item.name)))}
          />
        )}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  path: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, paddingBottom: 6, borderBottomWidth: 1 },
  dir: { flex: 1 },
  words: { padding: 16 },
});
