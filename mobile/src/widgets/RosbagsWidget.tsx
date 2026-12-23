// The page's Rosbags (src/client/widgets/rosbags), drawn natively: a bag's
// details are in a sheet, with what is done with it

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { BagInfo } from '../../../src/shared/rosbag.ts';
import { FolderIcon, MoreIcon, PlayIcon, RecordIcon, StopIcon, WrenchIcon } from '../../../src/client/icons.tsx';
import { formatSize } from '../../../src/client/widgets/file_manager/model.ts';
import { baseName, repairPercent, repairStatus, storageLabel, topicRate } from '../../../src/client/widgets/rosbags/model.ts';
import { bagFacts, rosbags as base, useRosbags, type RosbagsConfig } from '../../../src/client/widgets/rosbags/rosbags.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Menu, SearchField } from '../fields.tsx';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, Dot, Fact, IconButton, List, Tag, Toolbar, Words } from '../parts.tsx';
import { RobotFiles } from '../robot_files.tsx';
import { Sheet } from '../sheet.tsx';
import { Icon } from '../svg.tsx';
import { useTheme } from '../theme.ts';
import { PlaySheet, RecordSheet } from './rosbags/BagSheets.tsx';
import { PlaybackBar } from './rosbags/Playback.tsx';

type Rosbags = ReturnType<typeof useRosbags>;

function BagDetails({ bag, onMenu, onClose }: { bag: BagInfo; onMenu: () => void; onClose: () => void }) {
  const theme = useTheme();
  return (
    <Sheet title={bag.name} open tall onClose={onClose} tools={<IconButton icon={MoreIcon} label="What to do with it" onPress={onMenu} />}>
      <List
        data={bag.topics}
        keyExtractor={(topic) => topic.name}
        ListHeaderComponent={
          <View style={styles.facts}>
            {bagFacts(bag).map(({ name, value, prose }) => (
              <Fact key={name} name={name} value={value} mono={!prose} />
            ))}
            {bag.files.map((file, i) => (
              <Fact key={file.name} name={i === 0 ? 'Files' : ''} value={`${file.name}  ${formatSize(file.size)}`} mono />
            ))}
            <Words bold style={styles.heading}>
              Topics
            </Words>
          </View>
        }
        renderItem={({ item }) => (
          <View style={[styles.topic, { borderColor: theme.border }]}>
            <View style={styles.fills}>
              <Words selectable>{item.name}</Words>
              <Words size={12} tone="muted">
                {item.type}
              </Words>
            </View>
            <View style={styles.counts}>
              <Words size={12.5}>{item.count ?? '?'}</Words>
              <Words size={12} tone="muted">
                {topicRate(item, bag.duration)}
              </Words>
            </View>
          </View>
        )}
      />
    </Sheet>
  );
}

function Bag({ bag, rosbags, onOpen, onMenu }: { bag: BagInfo; rosbags: Rosbags; onOpen: () => void; onMenu: () => void }) {
  const theme = useTheme();
  const { editable, playing, repairing } = rosbags;
  const blocked = rosbags.blocked(bag);
  return (
    <View style={[styles.bag, { borderColor: theme.border, opacity: rosbags.isBusy(bag.path) ? 0.6 : 1 }]}>
      <View style={styles.row}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${bag.name}: details`} style={styles.bagText} onPress={onOpen} onLongPress={onMenu}>
          <View style={styles.title}>
            <Words size={14} lines={1} style={styles.name}>
              {bag.name}
            </Words>
            {bag.recording && <Tag text="REC" tone="danger" />}
            {rosbags.isPlayed(bag) && <Tag text="playing" tone="accent" />}
            {bag.repair && <Tag text="repairing" />}
          </View>
          <Words size={12} tone="muted">
            {[rosbags.meta(bag), formatSize(bag.size), storageLabel(bag.storage)].join(' · ')}
          </Words>
        </Pressable>
        {editable && (
          <IconButton icon={PlayIcon} tone="accent" label={`Play ${bag.name}`} disabled={blocked || playing} onPress={() => void rosbags.play(bag)} />
        )}
        <IconButton icon={MoreIcon} label={`More on ${bag.name}`} onPress={onMenu} />
      </View>
      {bag.repair ? (
        <View style={styles.row}>
          <View style={styles.fills}>
            <Words size={12} tone="muted">
              {repairStatus(bag.repair)}
            </Words>
            <View style={[styles.meter, { backgroundColor: theme.surface3 }]}>
              <View style={{ width: `${repairPercent(bag.repair)}%`, height: 4, backgroundColor: theme.accent }} />
            </View>
          </View>
          {editable && <Button label="Cancel" onPress={rosbags.cancelRepair} />}
        </View>
      ) : (
        bag.problem && (
          <View style={styles.row}>
            <Words size={12} tone="warning" style={styles.fills}>
              {bag.problem}
            </Words>
            {bag.repairable && editable && (
              <Button icon={WrenchIcon} label="Repair" disabled={blocked || repairing} onPress={() => void rosbags.repair(bag)} />
            )}
          </View>
        )
      )}
    </View>
  );
}

function RosbagsWidget({ config }: WidgetProps<RosbagsConfig>) {
  const theme = useTheme();
  const rosbags = useRosbags(config, useDialogs());
  const { folder, path, filter, editable, bags, missing, status, now, recordings, playback } = rosbags;
  const [sheet, setSheet] = useState<'record' | 'folder' | null>(null);
  // By its path: it changes, e.g. as it is repaired
  const [opened, setOpened] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [played, setPlayed] = useState<BagInfo | null>(null);
  const find = (wanted: string | null) => bags.find((bag) => bag.path === wanted);
  const [open, menu] = [find(opened), find(asked)];
  const close = () => setSheet(null);
  return (
    <View style={styles.fills}>
      <Toolbar>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${path}: choose another folder`}
          style={[styles.folder, { backgroundColor: theme.surface3 }]}
          onPress={() => setSheet('folder')}
        >
          <Icon of={FolderIcon} size={16} color={theme.textMuted} />
          <Words cutStart style={styles.name}>
            {folder}
          </Words>
        </Pressable>
        {editable && <Button icon={RecordIcon} label="Record" onPress={() => setSheet('record')} />}
      </Toolbar>
      {recordings.map((recording) => {
        const { what, figures } = rosbags.recordingTexts(recording);
        return (
          <View key={recording.path} style={[styles.recording, { borderColor: theme.border, backgroundColor: theme.surface2 }]}>
            <Dot tone="danger" />
            <View style={styles.fills}>
              <Words bold lines={1}>
                {baseName(recording.path)}
              </Words>
              <Words size={12} tone="muted" lines={2}>
                {what}
              </Words>
              <Words size={12.5}>{figures}</Words>
            </View>
            {editable && (
              <Button
                icon={StopIcon}
                kind="danger"
                label="Stop"
                title="Stop recording"
                disabled={rosbags.isBusy(recording.path)}
                onPress={() => void rosbags.stopRecording(recording.path)}
              />
            )}
          </View>
        );
      })}
      {playback && <PlaybackBar playback={playback} now={now} editable={editable} />}
      <SearchField value={filter} placeholder="Filter by name or topic…" onChange={rosbags.setFilter} style={styles.filter} />
      {missing ? (
        <Message text={missing} />
      ) : (
        <List
          data={bags}
          extraData={rosbags}
          keyExtractor={(bag) => bag.path}
          renderItem={({ item }) => <Bag bag={item} rosbags={rosbags} onOpen={() => setOpened(item.path)} onMenu={() => setAsked(item.path)} />}
        />
      )}
      <Words size={12} lines={1} tone={status.tone === 'failed' ? 'danger' : 'muted'} style={[styles.status, { borderColor: theme.border }]}>
        {status.text}
      </Words>
      {open && <BagDetails bag={open} onMenu={() => { setOpened(null); setAsked(open.path); }} onClose={() => setOpened(null)} />}
      {menu && <Menu title={menu.name} open items={rosbags.menu(menu, () => setPlayed(menu))} onClose={() => setAsked(null)} />}
      {played && <PlaySheet bag={played} last={rosbags.lastPlayback} onClose={() => setPlayed(null)} />}
      {sheet === 'record' && <RecordSheet folder={path} topics={rosbags.defaultTopics} capabilities={rosbags.capabilities} onClose={close} />}
      {sheet === 'folder' && (
        <RobotFiles
          kind="folder"
          start={path}
          onChoose={(chosen) => {
            close();
            rosbags.setFolder(chosen);
          }}
          onClose={close}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  folder: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, paddingHorizontal: 12, borderRadius: 8 },
  name: { flexShrink: 1 },
  recording: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderBottomWidth: 1 },
  filter: { margin: 6 },
  bag: { gap: 6, paddingLeft: 12, paddingRight: 4, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bagText: { flex: 1, minHeight: 44, justifyContent: 'center', gap: 2 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  meter: { height: 4, marginTop: 4, borderRadius: 2, overflow: 'hidden' },
  status: { paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: 1 },
  facts: { gap: 6, paddingHorizontal: 16 },
  heading: { marginTop: 10 },
  topic: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  counts: { alignItems: 'flex-end' },
});

export const rosbagsWidget = defineWidget<RosbagsConfig>({ ...base, component: RosbagsWidget });
