// What the File Manager opens over the panels: its places, an entry's
// details, what takes the space, and its questions

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { FsDetails, FsDisk } from '../../../../src/shared/file_manager.ts';
import {
  BookmarkIcon,
  CheckIcon,
  CloseIcon,
  FolderIcon,
  HardDriveIcon,
  PencilIcon,
  PieChartIcon,
  RefreshIcon,
} from '../../../../src/client/icons.tsx';
import { useApi } from '../../../../src/client/target.tsx';
import { readDisksNow, useDisks } from '../../../../src/client/widgets/disks.ts';
import {
  entryFacts,
  openLabel,
  permissionBits,
  PERMISSIONS,
  severalFacts,
  type DetailFact,
} from '../../../../src/client/widgets/file_manager/details.ts';
import { useSaveAs, type ReadTab } from '../../../../src/client/widgets/file_manager/documents.ts';
import type { FileManager } from '../../../../src/client/widgets/file_manager/file_manager.ts';
import { ago, baseName, displayPath, items, parentOf, typeLabel, usageTone } from '../../../../src/client/widgets/file_manager/model.ts';
import { conflictTexts, type ConflictQuestion } from '../../../../src/client/widgets/file_manager/operations.ts';
import {
  analysisSummary,
  diskTexts,
  largestFiles,
  largestInside,
  latestFiles,
  sizeByType,
  type Bar,
  type FoundFile,
} from '../../../../src/client/widgets/file_manager/overview.ts';
import { PLACE_ICONS, placeOf, placeSections } from '../../../../src/client/widgets/file_manager/places.ts';
import { useAnalysis, useDetails, useFolderSize } from '../../../../src/client/widgets/file_manager/readings.ts';
import type { FileManagerAction } from '../../../../src/client/widgets/file_manager/session.ts';
import type { Banner } from '../../../../src/client/widgets/file_manager/status.ts';
import { Meter } from '../../charts.tsx';
import { Field, Item } from '../../fields.tsx';
import { Button, Fact, IconButton, Scroll, Words } from '../../parts.tsx';
import { RobotFiles } from '../../robot_files.tsx';
import { Sheet } from '../../sheet.tsx';
import { Icon, type PageIcon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';
import { EntryIcon, USAGE_TONES } from './parts.tsx';

export function Banners({ list, dispatch }: { list: Banner[]; dispatch: (action: FileManagerAction) => void }) {
  const theme = useTheme();
  return list.map(({ text, tone, actions }) => (
    <View key={text} style={[styles.banner, { backgroundColor: theme.surface2, borderColor: tone === 'error' ? theme.danger : theme.warning }]}>
      <Words size={12.5} tone={tone === 'error' ? 'danger' : 'plain'} style={styles.fills}>
        {text}
      </Words>
      {actions?.map(({ label, does }) => (
        <Button key={label} label={label} style={styles.small} onPress={() => dispatch(does)} />
      ))}
    </View>
  ));
}

function Heading({ text, children }: { text: string; children?: React.ReactNode }) {
  return (
    <View style={styles.heading}>
      <Words bold size={12} tone="muted" style={styles.fills}>
        {text}
      </Words>
      {children}
    </View>
  );
}

// ── Where to go ──

function DiskMeter({ disk }: { disk: FsDisk }) {
  const total = disk.used + disk.free;
  return <Meter share={total > 0 ? disk.used / total : 0} tone={USAGE_TONES[usageTone(disk.used, total)]} label={`${disk.mount}: used`} />;
}

export function PlacesSheet({ files, onType, onClose }: { files: FileManager; onType: () => void; onClose: () => void }) {
  const theme = useTheme();
  const { folder, home, places } = files;
  const { disks } = useDisks(!files.confine);
  const here = placeOf(places, folder);
  const go = (path: string) => {
    onClose();
    files.go(path);
  };
  const icon = (of: PageIcon) => <Icon of={of} size={20} color={theme.accent} />;
  return (
    <Sheet title="Places" open onClose={onClose}>
      <Words mono size={12.5} tone="muted" selectable style={styles.path}>
        {displayPath(folder, home)}
      </Words>
      <View>
        <Item
          label="Type a path…"
          icon={icon(PencilIcon)}
          onPress={() => {
            onClose();
            onType();
          }}
        />
        <Item label="Bookmark this folder" icon={icon(BookmarkIcon)} disabled={!files.canBookmark} onPress={files.bookmark} />
      </View>
      {placeSections(places).map(({ key, title, list }) => (
        <View key={key}>
          <Heading text={title} />
          {list.map((place) => (
            <View key={place.path} style={styles.row}>
              <View style={styles.fills}>
                <Item
                  label={place.name}
                  help={displayPath(place.path, home)}
                  icon={icon(PLACE_ICONS[place.kind])}
                  chosen={place === here ? true : undefined}
                  onPress={() => go(place.path)}
                />
              </View>
              {place.removable && <IconButton icon={CloseIcon} label={`Remove the bookmark ${place.name}`} onPress={() => files.removeBookmark(place.path)} />}
            </View>
          ))}
        </View>
      ))}
      {disks && disks.length > 0 && (
        <View>
          <Heading text="Disks" />
          {disks.map((disk) => {
            const { free, of } = diskTexts(disk);
            return (
              <Pressable
                key={disk.mount}
                accessibilityRole="button"
                accessibilityLabel={`${disk.mount}: ${free}${of}`}
                style={({ pressed }) => [styles.disk, pressed && { backgroundColor: theme.surface3 }]}
                onPress={() => go(disk.mount)}
              >
                <View style={styles.row}>
                  {icon(HardDriveIcon)}
                  <Words size={15} lines={1} style={styles.fills}>
                    {disk.mount}
                  </Words>
                  <Words size={12} tone="muted">
                    {free} free
                  </Words>
                </View>
                <DiskMeter disk={disk} />
              </Pressable>
            );
          })}
        </View>
      )}
    </Sheet>
  );
}

// ── Details ──

function FolderSize({ path }: { path: string }) {
  const { busy, text, partial, error, compute } = useFolderSize(path);
  return text ? (
    <Fact name="Size" value={partial ? `${text} (${partial})` : text} />
  ) : (
    <>
      <Button label={busy ? 'Computing…' : 'Compute its size'} disabled={busy} onPress={compute} />
      {error && <Words tone="danger">{error}</Words>}
    </>
  );
}

function Facts({ facts, path }: { facts: DetailFact[]; path: string }) {
  return facts.map(({ name, value, note = '', title, mono, measured }) =>
    measured ? <FolderSize key={name} path={path} /> : <Fact key={name} name={name} value={title ? `${value}, ${title}` : value + note} mono={mono} />,
  );
}

function Permissions({ details, disabled, onChange }: { details: FsDetails; disabled: boolean; onChange: (mode: number) => void }) {
  const theme = useTheme();
  return PERMISSIONS.map(({ who, shift }) => (
    <View key={who} style={styles.row}>
      <Words style={styles.who}>{who}</Words>
      {permissionBits(details.kind === 'dir').map(({ label, bit }) => {
        const mask = bit << shift;
        const on = (details.mode & mask) !== 0;
        return (
          <Pressable
            key={label}
            accessibilityRole="checkbox"
            accessibilityLabel={`${who}: ${label}`}
            accessibilityState={{ checked: on, disabled }}
            disabled={disabled}
            style={({ pressed }) => [
              styles.permission,
              { borderColor: on ? theme.accent : theme.borderStrong, backgroundColor: on ? theme.accentSoft : 'transparent', opacity: disabled || pressed ? 0.6 : 1 },
            ]}
            onPress={() => onChange(details.mode ^ mask)}
          >
            {on && <Icon of={CheckIcon} size={14} color={theme.accent} />}
            <Words size={12.5} tone={on ? 'accent' : 'muted'}>
              {label}
            </Words>
          </Pressable>
        );
      })}
    </View>
  ));
}

// paths: none, of the folder shown
export function DetailsSheet({ files, paths, onOpen, onClose }: {
  files: FileManager;
  paths: string[];
  onOpen: (path: string) => void;
  onClose: () => void;
}) {
  const { entries, folder, home, listing, now, readOnly } = files;
  const single = paths.length > 1 ? null : (paths[0] ?? folder);
  const { details, error, refresh } = useDetails(single, listing?.version ?? '');
  const [changing, setChanging] = useState(false);
  if (!single) {
    const { where, facts } = severalFacts(paths, entries, home);
    return (
      <Sheet title={`${items(paths.length)} selected`} open onClose={onClose}>
        <Words tone="muted">{where}</Words>
        <Facts facts={facts} path="" />
      </Sheet>
    );
  }
  const entry = details ?? entries.get(single);
  return (
    <Sheet
      title={baseName(single)}
      open
      onClose={onClose}
      footer={
        entry &&
        entry.kind !== 'other' && (
          <>
            <Button label="Download" onPress={() => files.download([single])} />
            {single !== folder && (
              <Button
                kind="primary"
                label={openLabel(entry, 'Open as text')}
                onPress={() => {
                  onClose();
                  onOpen(single);
                }}
              />
            )}
          </>
        )
      }
    >
      {entry && (
        <View style={styles.row}>
          <EntryIcon entry={entry} />
          <Words tone="muted">{typeLabel(entry)}</Words>
        </View>
      )}
      {error && <Words tone="danger">{error}</Words>}
      {details && <Facts facts={entryFacts(details, home, now)} path={single} />}
      {details && details.kind !== 'other' && (
        <>
          <Heading text="Permissions" />
          <Permissions
            details={details}
            disabled={readOnly || changing}
            onChange={(mode) => {
              setChanging(true);
              void files.changeMode(single, mode).then(() => {
                setChanging(false);
                refresh();
              });
            }}
          />
        </>
      )}
    </Sheet>
  );
}

// ── What takes the space ──

function Bars({ title, bars, onPick }: { title: string; bars: Bar[]; onPick?: (bar: Bar) => void }) {
  return (
    bars.length > 0 && (
      <View>
        <Heading text={title} />
        {bars.map((bar) => (
          <Pressable
            key={bar.key}
            accessibilityRole={onPick && 'button'}
            accessibilityLabel={`${bar.label}: ${bar.size}`}
            disabled={!onPick}
            style={({ pressed }) => [styles.bar, pressed && styles.pressed]}
            onPress={() => onPick?.(bar)}
          >
            <View style={styles.row}>
              <Words lines={1} style={styles.fills}>
                {bar.label}
              </Words>
              <Words size={12} tone="muted">
                {bar.note}
              </Words>
              <Words size={12.5}>{bar.size}</Words>
            </View>
            <Meter share={bar.share} label={bar.label} />
          </Pressable>
        ))}
      </View>
    )
  );
}

function Files({ title, found, onPick }: { title: string; found: FoundFile[]; onPick: (path: string) => void }) {
  return (
    found.length > 0 && (
      <View>
        <Heading text={title} />
        {found.map(({ path, name, where, value }) => (
          <Item key={path} label={name} help={where || undefined} onPress={() => onPick(path)}>
            <Words size={12.5} tone="muted">
              {value}
            </Words>
          </Item>
        ))}
      </View>
    )
  );
}

export function OverviewSheet({ files }: { files: FileManager }) {
  const theme = useTheme();
  const api = useApi();
  const { folder, home, now } = files;
  const { disks } = useDisks(!files.confine);
  const { result, at, busy, error, analyze, label } = useAnalysis(folder);
  const summary = result && analysisSummary(result);
  const go = (path: string) => {
    files.setView('list');
    files.go(path);
  };
  return (
    <Sheet title="What takes the space" open tall onClose={() => files.setView('list')}>
      <Scroll contentContainerStyle={styles.overview}>
        <Heading text="This folder" />
        <Words mono size={12.5} selectable>
          {displayPath(folder, home)}
        </Words>
        {!result && <Words tone="muted">Its largest entries, its files by type, the largest and the latest files under it.</Words>}
        <View style={styles.row}>
          <Button icon={PieChartIcon} label={label} kind={result ? 'plain' : 'primary'} disabled={busy} onPress={analyze} />
          {result && !busy && (
            <Words size={12} tone="muted">
              Analyzed {ago(at, now)}
            </Words>
          )}
        </View>
        {error && <Words tone="danger">{error}</Words>}
        {result && summary && (
          <>
            <Words>
              <Words bold>{summary.size}</Words>
              {summary.what}
              <Words tone="muted">{summary.note}</Words>
            </Words>
            {summary.partial && <Words tone="danger">{summary.partial}</Words>}
            <Bars title="Largest inside" bars={largestInside(result)} onPick={({ path, folder: inside }) => (inside ? go : files.showEntry)(path!)} />
            <Bars title="By type" bars={sizeByType(result)} />
            <Files title="Largest files" found={largestFiles(result)} onPick={files.showEntry} />
            <Files title="Latest changes" found={latestFiles(result, now)} onPick={files.showEntry} />
          </>
        )}
        {disks && (
          <View>
            <Heading text="Disks">
              <IconButton icon={RefreshIcon} size={32} label="Read the disks again" onPress={() => readDisksNow(api.base)} />
            </Heading>
            {disks.map((disk) => {
              const { about, free, of, used, inodes } = diskTexts(disk);
              return (
                <Pressable
                  key={disk.mount}
                  accessibilityRole="button"
                  accessibilityLabel={`Go to ${disk.mount}`}
                  style={({ pressed }) => [styles.card, { borderColor: theme.border, opacity: pressed ? 0.6 : 1 }]}
                  onPress={() => go(disk.mount)}
                >
                  <View style={styles.row}>
                    <Words bold>{disk.mount}</Words>
                    <Words size={12} tone="muted" lines={1} style={styles.fills}>
                      {about}
                    </Words>
                  </View>
                  <DiskMeter disk={disk} />
                  <View style={styles.row}>
                    <Words size={12.5} style={styles.fills}>
                      <Words bold size={12.5}>
                        {free}
                      </Words>
                      {of}
                    </Words>
                    <Words size={12.5} tone="muted">
                      {used}
                    </Words>
                  </View>
                  {inodes && (
                    <Words size={12.5} tone="danger">
                      {inodes}
                    </Words>
                  )}
                </Pressable>
              );
            })}
          </View>
        )}
      </Scroll>
    </Sheet>
  );
}

// ── Its questions ──

export function ConflictSheet({ question }: { question: ConflictQuestion }) {
  const { title, message, choices } = conflictTexts(question);
  return (
    <Sheet title={title} open onClose={() => question.resolve(null)}>
      <Words tone="muted">
        {message.there} <Words>{message.names}</Words> in <Words>{message.folder}</Words>
        {message.end}
      </Words>
      <View>
        {choices.map(({ value, label, help }) => (
          <Item key={value} label={label} help={help[0].toUpperCase() + help.slice(1)} danger={value === 'replace'} onPress={() => question.resolve(value)} />
        ))}
      </View>
    </Sheet>
  );
}

export function SaveAsSheet({ tab, files }: { tab: ReadTab; files: FileManager }) {
  const [browsing, setBrowsing] = useState(false);
  const close = () => files.setSaveAs(null);
  const { path, setPath, setFolder, valid, saving, error, save } = useSaveAs(tab, files.home, (saved) => {
    close();
    files.dispatch(saved);
    files.refresh();
  });
  return (
    <Sheet
      title="Save as"
      open
      onClose={close}
      footer={
        <>
          <Button icon={FolderIcon} label="Folder…" onPress={() => setBrowsing(true)} />
          {error?.exists && <Button kind="danger" label="Replace it" disabled={saving} onPress={() => void save(true)} />}
          <Button kind="primary" label={saving ? 'Saving…' : 'Save'} disabled={saving || !valid} onPress={() => void save(false)} />
        </>
      }
    >
      <Field
        label="File on the robot"
        value={path}
        mono
        autoFocus
        problem={error?.message}
        help="/…, ~/…: its folder must exist"
        onChange={setPath}
        onSubmit={() => valid && !saving && void save(false)}
      />
      {browsing && (
        <RobotFiles
          kind="folder"
          start={parentOf(path.trim()) ?? '~'}
          onChoose={(folder) => {
            setBrowsing(false);
            setFolder(folder);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 6, paddingVertical: 5, borderLeftWidth: 3 },
  small: { minHeight: 34, paddingHorizontal: 10 },
  heading: { flexDirection: 'row', alignItems: 'center', minHeight: 32, paddingTop: 6 },
  path: { paddingHorizontal: 4 },
  disk: { gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 8 },
  who: { width: 62 },
  permission: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 38, borderWidth: 1, borderRadius: 8 },
  bar: { gap: 4, paddingVertical: 7 },
  pressed: { opacity: 0.6 },
  overview: { gap: 8, paddingHorizontal: 16, paddingBottom: 24 },
  card: { gap: 7, marginBottom: 8, padding: 12, borderWidth: 1, borderRadius: 10 },
});
