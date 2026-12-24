// The nodes to pick one from: to add, to wrap a node in, to replace it with

import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { BtNodeKind } from '../../../../src/shared/protocol.ts';
import { CloseIcon, PlusIcon } from '../../../../src/client/icons.tsx';
import { groupItems, portsText, type PaletteItem } from '../../../../src/client/widgets/behavior_tree/palette.ts';
import { baseName } from '../../../../src/client/widgets/rosbags/model.ts';
import { Item, SearchField } from '../../fields.tsx';
import { Button, IconButton, List, Words } from '../../parts.tsx';
import { Sheet } from '../../sheet.tsx';
import { useTheme } from '../../theme.ts';
import { KindIcon } from './parts.tsx';

export interface Libraries {
  all: { path: string; removable: boolean }[];
  warnings: string[];
  onLoad: () => void;
  onRemove: (path: string) => void;
}

export function NodeList({ title, items, kinds, libraries, onPick, onClose }: {
  title: string;
  items: PaletteItem[];
  // These only
  kinds?: BtNodeKind[];
  // To add: where more come from
  libraries?: Libraries;
  onPick: (item: PaletteItem) => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  const [query, setQuery] = useState('');
  const rows = useMemo(
    () => groupItems(items, query, kinds).flatMap((group): (string | PaletteItem)[] => [group.title, ...group.items]),
    [items, query, kinds?.join()],
  );
  return (
    <Sheet title={title} open tall onClose={onClose}>
      <SearchField value={query} onChange={setQuery} placeholder="Search the nodes" style={styles.search} />
      <List
        data={rows}
        keyExtractor={(row) => (typeof row === 'string' ? row : `${row.library}/${row.model.kind}/${row.model.id}`)}
        initialNumToRender={14}
        ListEmptyComponent={
          <Words tone="muted" style={styles.words}>
            No node {query ? 'matches' : 'known'}
          </Words>
        }
        renderItem={({ item: row }) =>
          typeof row === 'string' ? (
            <Words size={11} bold tone="muted" style={styles.heading}>
              {row.toUpperCase()}
            </Words>
          ) : (
            <Item
              label={row.model.id}
              help={[row.model.description, portsText(row.model)].filter(Boolean).join('\n') || undefined}
              icon={<KindIcon node={{ kind: row.model.kind, type: row.model.id }} size={18} color={theme.accent} />}
              onPress={() => onPick(row)}
            >
              <Words size={11} tone="muted" style={styles.library}>
                {row.library}
              </Words>
            </Item>
          )
        }
        ListFooterComponent={
          libraries && query === '' ? (
            <View style={styles.footer}>
              <Words size={11} bold tone="muted">
                LIBRARIES
              </Words>
              {libraries.warnings.map((warning) => (
                <Words key={warning} size={12} tone="danger">
                  {warning}
                </Words>
              ))}
              {libraries.all.map(({ path, removable }) => (
                <View key={path} style={styles.file}>
                  <Words lines={1} title={path} style={styles.fills}>
                    {baseName(path)}
                  </Words>
                  {removable && <IconButton icon={CloseIcon} label={`Remove the library ${path}`} onPress={() => libraries.onRemove(path)} />}
                </View>
              ))}
              <Button icon={PlusIcon} label="Load a library…" onPress={libraries.onLoad} />
            </View>
          ) : undefined
        }
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  search: { marginHorizontal: 12, marginBottom: 6 },
  words: { padding: 16 },
  heading: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, letterSpacing: 0.6 },
  library: { maxWidth: 110, textAlign: 'right' },
  footer: { gap: 10, padding: 16 },
  file: { flexDirection: 'row', alignItems: 'center', minHeight: 40 },
});
