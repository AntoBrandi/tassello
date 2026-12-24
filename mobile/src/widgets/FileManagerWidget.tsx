// The page's File Manager (src/client/widgets/file_manager), drawn natively:
// a touch opens an entry, a long one selects several; the places, the details
// and the files opened cover the panel

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Pressable, StyleSheet, View, type FlatList } from 'react-native';
import { host } from 'tassello/host';

import type { FsConflict, FsResult } from '../../../src/shared/file_manager.ts';
import type { MobileFile } from '../../../src/shared/mobile.ts';
import {
  ArrowUpIcon,
  CheckCircleIcon,
  ClipboardIcon,
  CloseIcon,
  FolderIcon,
  LinkIcon,
  MoreIcon,
  SearchIcon,
} from '../../../src/client/icons.tsx';
import { notify } from '../../../src/client/notifications.tsx';
import { useApi } from '../../../src/client/target.tsx';
import { clip } from '../../../src/client/widgets/file_manager/entry_clipboard.ts';
import { fileManager, useFileManager, type FileManagerConfig, type MenuActions } from '../../../src/client/widgets/file_manager/file_manager.ts';
import { errorMessage } from '../../../src/client/widgets/file_manager/folders.ts';
import { baseName, displayPath, formatDate, formatSize, listNames, SORTS, typedPath, type Row } from '../../../src/client/widgets/file_manager/model.ts';
import type { Sent } from '../../../src/client/widgets/file_manager/operations.ts';
import { banners, folderStatus, spaceLeft } from '../../../src/client/widgets/file_manager/status.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Menu, SearchField } from '../fields.tsx';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, IconButton, List, Toolbar, Words } from '../parts.tsx';
import { RobotFiles } from '../robot_files.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';
import { refusal, upload } from '../transfers.ts';
import { Banners, ConflictSheet, DetailsSheet, OverviewSheet, PlacesSheet } from './file_manager/FileSheets.tsx';
import { ImageSheet } from './file_manager/ImageSheet.tsx';
import { EntryIcon } from './file_manager/parts.tsx';
import { TextSheet } from './file_manager/TextSheet.tsx';

const ROW = 54;

type EntryRowData = Extract<Row, { type: 'entry' }>;

interface RowHandlers {
  press: (path: string) => void;
  hold: (path: string) => void;
  more: (path: string) => void;
}

const EntryRow = memo(function EntryRow({ row, lit, picked, picking, cut, now, handlers }: {
  row: EntryRowData;
  // Shown by what was just done
  lit: boolean;
  // Among several being selected
  picked: boolean;
  picking: boolean;
  cut: boolean;
  now: number;
  handlers: RowHandlers;
}) {
  const theme = useTheme();
  const { entry, path } = row;
  const folder = entry.kind === 'dir';
  return (
    <View style={[styles.row, { borderColor: theme.border, backgroundColor: picked || lit ? theme.accentSoft : 'transparent', opacity: cut ? 0.5 : 1 }]}>
      <Pressable
        accessibilityRole={picking ? 'checkbox' : 'button'}
        accessibilityLabel={entry.name}
        accessibilityState={picking ? { checked: picked } : undefined}
        style={({ pressed }) => [styles.entry, pressed && { backgroundColor: theme.surface3 }]}
        onPress={() => handlers.press(path)}
        onLongPress={() => handlers.hold(path)}
      >
        {picked ? <Icon of={CheckCircleIcon} size={22} color={theme.accent} /> : <EntryIcon entry={entry} />}
        <View style={styles.fills}>
          <View style={styles.name}>
            <Words size={14.5} lines={1} style={styles.shrinks}>
              {entry.name}
            </Words>
            {entry.link !== null && <Icon of={LinkIcon} size={12} color={theme.textMuted} />}
          </View>
          <Words size={12} tone="muted" lines={1}>
            {folder ? formatDate(entry.modified, now) : `${formatSize(entry.size)} · ${formatDate(entry.modified, now)}`}
          </Words>
        </View>
      </Pressable>
      {!picking && <IconButton icon={MoreIcon} label={`What to do with ${entry.name}`} onPress={() => handlers.more(path)} />}
    </View>
  );
});

function FileManagerWidget({ config, instance, panelId }: WidgetProps<FileManagerConfig>) {
  const theme = useTheme();
  const api = useApi();
  const dialogs = useDialogs();
  const files = useFileManager(config, `${panelId}/${instance.id}`, dialogs);
  const { activeTab, clipped, entries, error, folder, home, listing, now, offline, paths, picker, readOnly, reveal, rows, selected, sort } = files;
  // Several selected, by a long touch; null: none are
  const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
  const [searching, setSearching] = useState(false);
  const [opened, setOpened] = useState<'places' | 'folder' | 'sort' | null>(null);
  // Entries whose menu is open, and whose details are (none: the folder's)
  const [asked, setAsked] = useState<string[] | null>(null);
  const [detailed, setDetailed] = useState<string[] | null>(null);
  const list = useRef<FlatList<Row>>(null);

  useEffect(() => {
    setPicked(null);
    setSearching(false);
  }, [folder]);
  // Those gone
  const chosen = useMemo(() => picked && [...picked].filter((path) => entries.has(path)), [picked, entries]);

  const picking = chosen !== null;
  useEffect(() => {
    if (!picking) {
      return;
    }
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setPicked(null);
      return true;
    });
    return () => back.remove();
  }, [picking]);

  // Once it is listed
  const revealed = useRef(0);
  useEffect(() => {
    const index = reveal && reveal.seq !== revealed.current ? rows.findIndex((row) => row.path === reveal.path) : -1;
    if (index >= 0) {
      revealed.current = reveal!.seq;
      list.current?.scrollToIndex({ index, viewPosition: 0.5, animated: false });
    }
  }, [reveal, rows]);

  const send = (file: MobileFile): Sent => ({
    name: file.name,
    size: Math.max(0, file.size),
    // Followed, and stopped, under the panels (transfers.ts)
    send: (into, name, conflict: FsConflict) => ({
      result: upload(file, api.fs.uploadUrl(into, name, conflict)).then((answer) => {
        const problem = answer && refusal(answer);
        if (!answer || problem) {
          throw Object.assign(new Error(problem ?? 'Cancelled'), answer ? {} : { name: 'AbortError' });
        }
        return JSON.parse(answer.body) as FsResult;
      }),
      abort: () => {},
    }),
  });

  const details = (path: string) => setDetailed([path]);
  const open = (path: string) => files.openEntry(path, details);
  const actions: MenuActions = {
    rename: (path) =>
      void dialogs
        .prompt({ title: `Rename ${baseName(path)}`, label: 'Its new name', initial: baseName(path), confirmLabel: 'Rename' })
        .then((name) => files.rename(path, name?.trim() ?? null)),
    details: setDetailed,
    chooseFiles: () =>
      void host.pick().then(
        (sent) => files.upload(sent.map(send), folder),
        (e: unknown) => notify(errorMessage(e), 'error'),
      ),
    selectAll: () => setPicked(new Set(paths)),
  };

  const latest = useRef<RowHandlers>(null!);
  latest.current = {
    press: (path) => {
      if (!picked) {
        open(path);
        return;
      }
      const next = new Set(chosen);
      if (!next.delete(path)) {
        next.add(path);
      }
      setPicked(next.size > 0 ? next : null);
    },
    hold: (path) => setPicked(new Set([...(chosen ?? []), path])),
    more: (path) => setAsked([path]),
  };
  // The same for every render, for the rows to be drawn again only when they
  // change
  const handlers = useMemo<RowHandlers>(
    () => ({
      press: (path) => latest.current.press(path),
      hold: (path) => latest.current.hold(path),
      more: (path) => latest.current.more(path),
    }),
    [],
  );

  const goToTyped = async () => {
    const typed = await dialogs.prompt({ title: 'Go to', label: 'A folder, or a file', initial: displayPath(folder, home), confirmLabel: 'Go' });
    if (typed?.trim()) {
      await files.goTyped(typed, details);
    }
  };

  const held = clipped && clipped.robot === files.robot ? clipped : null;
  const cut = useMemo(() => new Set(held?.cut ? held.paths : []), [held]);
  const space = spaceLeft(listing);
  const status = folderStatus({
    path: folder,
    listing,
    error,
    offline,
    shown: paths.length,
    showHidden: files.showHidden,
    selected: 0,
    entries: [],
  });
  const close = () => setOpened(null);

  return (
    <View style={styles.fills}>
      {chosen ? (
        <Toolbar style={styles.toolbar}>
          <IconButton icon={CloseIcon} label="Select none" onPress={() => setPicked(null)} />
          <Words bold size={14.5} lines={1} style={styles.fills}>
            {chosen.length.toLocaleString()} selected
          </Words>
          <Button label="All" title="Select all" onPress={actions.selectAll} />
          <Button icon={MoreIcon} label="Actions" kind="primary" disabled={chosen.length === 0} onPress={() => setAsked(chosen)} />
        </Toolbar>
      ) : (
        <Toolbar style={styles.toolbar}>
          <IconButton icon={ArrowUpIcon} label="Up" disabled={!files.above} onPress={() => files.above && files.go(files.above)} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${displayPath(folder, home)}: go elsewhere`}
            style={({ pressed }) => [styles.folder, { backgroundColor: theme.surface3, opacity: pressed ? 0.7 : 1 }]}
            onPress={() => setOpened('places')}
          >
            <Icon of={FolderIcon} size={16} color={theme.accent} />
            <Words cutStart size={13.5} style={styles.shrinks}>
              {folder ? displayPath(folder, home) : files.state.folder}
            </Words>
          </Pressable>
          <IconButton
            icon={SearchIcon}
            label="Filter by name"
            on={searching}
            onPress={() => {
              files.setFilterText('');
              setSearching(!searching);
            }}
          />
          <IconButton icon={MoreIcon} label="What to do here" disabled={!folder} onPress={() => setOpened('folder')} />
        </Toolbar>
      )}
      {searching && <SearchField value={files.filterText} placeholder="Names containing…" onChange={files.setFilterText} style={styles.filter} />}
      <Banners list={banners({ tab: null, listing, offline })} dispatch={files.dispatch} />
      <View style={[styles.status, { borderColor: theme.border }]}>
        <Words size={12} lines={1} tone={error ? 'danger' : 'muted'} style={styles.fills}>
          {error ? '' : status.text}
          {space && !error && (
            <Words size={12} tone={space.tone === 'ok' ? 'muted' : space.tone === 'warn' ? 'warning' : 'danger'}>
              {' · '}
              {space.text}
            </Words>
          )}
        </Words>
        <Pressable accessibilityRole="button" accessibilityLabel="Sort by" hitSlop={10} onPress={() => setOpened('sort')}>
          <Words size={12} bold tone="muted">
            {SORTS.find(({ key }) => key === sort.key)!.label} {sort.descending ? '↓' : '↑'}
          </Words>
        </Pressable>
      </View>
      {held && !readOnly && (
        <View style={[styles.held, { borderColor: theme.border, backgroundColor: theme.surface2 }]}>
          <Icon of={ClipboardIcon} size={18} color={theme.textMuted} />
          <Words size={12.5} lines={1} style={styles.fills}>
            {held.cut ? 'Cut' : 'Copied'}: {listNames(held.paths.map(baseName), 2)}
          </Words>
          <Button label="Paste here" kind="primary" disabled={!folder} style={styles.paste} onPress={() => files.paste(folder)} />
          <IconButton icon={CloseIcon} label="Forget them" onPress={() => clip(null)} />
        </View>
      )}
      {rows.length === 0 ? (
        <View style={styles.fills}>
          <Message text={error ?? files.emptyText({ hidden: '', empty: '' })} error={error !== null} />
          {error && (files.above || home) && (
            <Button label={files.above ? 'Go up' : 'Go home'} style={styles.away} onPress={() => files.go(files.above ?? home)} />
          )}
        </View>
      ) : (
        <List<Row>
          // Another folder: from its top
          key={folder}
          ref={list}
          data={rows}
          extraData={[selected, chosen, cut, now]}
          keyExtractor={(row) => row.path}
          getItemLayout={(_, index) => ({ length: ROW, offset: ROW * index, index })}
          initialNumToRender={14}
          renderItem={({ item }) =>
            item.type === 'entry' ? (
              <EntryRow
                row={item}
                lit={selected.has(item.path)}
                picked={picked?.has(item.path) ?? false}
                picking={picking}
                cut={cut.has(item.path)}
                now={now}
                handlers={handlers}
              />
            ) : null
          }
        />
      )}

      {opened === 'places' && <PlacesSheet files={files} onType={() => void goToTyped()} onClose={close} />}
      {opened === 'folder' && <Menu title={folder === '/' ? 'The root' : baseName(folder)} open items={files.folderMenu(actions)} onClose={close} />}
      {opened === 'sort' && (
        <Menu
          title="Sort by"
          open
          items={SORTS.map(({ key, label }) => ({
            label: key === sort.key ? `${label}, the other way round` : label,
            run: () => files.sortBy(key),
          }))}
          onClose={close}
        />
      )}
      {asked && (
        <Menu
          title={asked.length === 1 ? baseName(asked[0]) : `${asked.length.toLocaleString()} selected`}
          open
          items={files.entryMenu(asked, actions).map((item) => ({
            ...item,
            // Done with them
            run: () => {
              setPicked(null);
              item.run();
            },
          }))}
          onClose={() => setAsked(null)}
        />
      )}
      {detailed && <DetailsSheet files={files} paths={detailed} onOpen={files.openDetailed} onClose={() => setDetailed(null)} />}
      {files.view === 'overview' && folder !== '' && <OverviewSheet files={files} />}
      {files.conflict && <ConflictSheet question={files.conflict} />}
      {picker && (
        <RobotFiles
          kind="folder"
          start={folder || '~'}
          onChoose={(to) => {
            files.setPicker(null);
            void files.transfer(picker.copy ? 'copy' : 'move', picker.paths, typedPath(to, '/', home));
          }}
          onClose={() => files.setPicker(null)}
        />
      )}
      {activeTab?.kind === 'text' && <TextSheet files={files} tab={activeTab} />}
      {activeTab?.kind === 'image' && <ImageSheet files={files} tab={activeTab} />}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  shrinks: { flexShrink: 1 },
  toolbar: { flexWrap: 'nowrap' },
  folder: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, borderRadius: 8 },
  filter: { marginHorizontal: 6, marginTop: 6 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { height: ROW, flexDirection: 'row', alignItems: 'center', paddingRight: 4, borderBottomWidth: StyleSheet.hairlineWidth },
  entry: { flex: 1, height: '100%', flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 14, paddingRight: 4 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  away: { alignSelf: 'center', marginBottom: 24 },
  held: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 4, paddingVertical: 4, borderBottomWidth: 1 },
  paste: { minHeight: 36 },
});

export const fileManagerWidget = defineWidget<FileManagerConfig>({ ...fileManager, component: FileManagerWidget });
