// The robot's rosbags: those of a folder, the newest first, with what their
// metadata says (ros2 bag info: when, how long, how big, their storage and
// compression, each topic's type, count and rate), each downloaded (folders
// as .tar.gz), deleted or played on the robot (ros2 bag play: paused, sought,
// sped up, looped, some topics only), repaired if their recording did not
// end (their metadata.yaml written from their files). New ones recorded (ros2
// bag record): chosen topics or all of them, with rosbag2's options (storage
// and preset, files split by size or duration, compression of each file or
// message).
// The recordings and the playback are the robot's: every page sees them,
// those of the behavior tree inspectors too (see src/server/rosbags.ts).

import { useEffect, useMemo, useRef, useState } from 'react';

import type { BagsUpdate } from '../../../shared/protocol.ts';
import type { BagInfo, Playback, Recording } from '../../../shared/rosbag.ts';
import type { useDialogs } from '../../dialogs.tsx';
import { FilmIcon } from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { notify } from '../../notifications.tsx';
import { useApi, useConnection, useServerNow } from '../../target.tsx';
import { copyText, errorMessage, startDownload } from '../file_manager/folders.ts';
import { formatDate, formatFullDate, formatSize } from '../file_manager/model.ts';
import type { WidgetBase } from '../types.ts';
import { baseName, elapsed, filterBags, formatDuration, recordingWhat, repairSummary, storageLabel } from './model.ts';
import { act } from './playback.ts';

export interface RosbagsConfig {
  folder: string;
  topics: string;
  readOnly: boolean;
}

function copy(text: string, what: string): void {
  copyText(text).then(
    () => notify(`Copied ${what}`),
    (e: unknown) => notify(`Could not copy ${what}: ${errorMessage(e)}`, 'error'),
  );
}

// ros2 bag play's command, to run it elsewhere
function playCommand(path: string): string {
  return `ros2 bag play ${/^[\w./~-]+$/.test(path) ? path : `'${path.replace(/'/g, "'\\''")}'`}`;
}

// Of one file, sent as it is
function lone(bag: BagInfo): boolean {
  return bag.path.endsWith('.mcap') || bag.path.endsWith('.db3');
}

// What its details say, but for its files and topics
export function bagFacts(bag: BagInfo): { name: string; value: string; prose?: boolean }[] {
  const end = bag.start !== null && bag.duration !== null ? bag.start + bag.duration : null;
  return [
    { name: 'Path', value: bag.path },
    ...(bag.start !== null
      ? [{ name: 'Recorded', value: `${formatFullDate(bag.start)}${end !== null ? ` to ${formatFullDate(end)}` : ''}`, prose: true }]
      : []),
    { name: 'Duration', value: formatDuration(bag.duration) },
    { name: 'Messages', value: String(bag.messages ?? '?') },
    {
      name: 'Storage',
      value: `${storageLabel(bag.storage)}${bag.compression ? `, ${bag.compression.format} compressed by ${bag.compression.mode}` : ''}`,
    },
  ];
}

export function useRosbags(config: RosbagsConfig, dialogs: ReturnType<typeof useDialogs>) {
  const connection = useConnection();
  const api = useApi();
  const [folder, setFolder] = useState(config.folder);
  useEffect(() => setFolder(config.folder), [config.folder]);
  const [update, setUpdate] = useState<BagsUpdate | null>(null);
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const lastPlayback = useRef<Playback | null>(null);

  useEffect(() => {
    setUpdate(null);
    return connection.subscribeBags(folder.trim() || '~', setUpdate);
  }, [connection, folder]);

  const playback = update?.playback ?? null;
  if (playback) {
    lastPlayback.current = playback;
  }
  const now = useServerNow(playback?.state === 'playing' ? 250 : 1000);
  const editable = !config.readOnly;
  const all = update?.bags ?? null;
  const bags = useMemo(() => filterBags(all ?? [], filter), [all, filter]);
  const playing = playback !== null && playback.state !== 'ended';
  // One bag at a time
  const repairing = (all ?? []).some((bag) => bag.repair !== null);
  const defaultTopics = useMemo(
    () =>
      config.topics
        .split(/[;,\s]+/)
        .map((topic) => topic.trim())
        .filter(Boolean),
    [config.topics],
  );

  const withBusy = async (path: string, run: () => Promise<unknown>) => {
    setBusy((current) => new Set(current).add(path));
    try {
      await run();
    } finally {
      setBusy((current) => new Set([...current].filter((p) => p !== path)));
    }
  };

  const stopRecording = (path: string) =>
    withBusy(path, async () => {
      if (await act(connection, { action: 'stop', path }, `Could not stop recording into ${path}`)) {
        notify(`Recorded into ${path}`);
      }
    });

  const play = (bag: BagInfo) =>
    withBusy(bag.path, async () => {
      if (
        await act(
          connection,
          { action: 'play', path: bag.path, rate: 1, loop: false, topics: [], startOffset: 0, clock: false, startPaused: false },
          `Could not play ${bag.name}`,
        )
      ) {
        notify(`Playing ${bag.name}`);
      }
    });

  const remove = async (bag: BagInfo) => {
    const confirmed = await dialogs.confirm({
      title: `Delete ${bag.name}?`,
      message: `${bag.files.length === 1 ? 'Its file' : `Its ${bag.files.length} files`}, ${formatSize(bag.size)}, ${bag.files.length === 1 ? 'is' : 'are'} deleted from the robot. This cannot be undone.`,
      confirmLabel: 'Delete',
      danger: true,
    });
    if (confirmed) {
      await withBusy(bag.path, async () => {
        if (await act(connection, { action: 'delete', paths: [bag.path] }, `Could not delete ${bag.name}`)) {
          notify(`Deleted ${bag.name}`);
        }
      });
    }
  };

  const download = (bag: BagInfo) =>
    startDownload(api.fs.downloadUrl([bag.path]), `${baseName(bag.path)}${lone(bag) ? '' : '.tar.gz'}`);

  // Its metadata.yaml written from its files: the server's work, its progress
  // with the bags, every page seeing it
  const repair = async (bag: BagInfo) => {
    const files = bag.files.length === 1 ? 'its file' : `its ${bag.files.length} files`;
    const confirmed = await dialogs.confirm({
      title: `Repair ${bag.name}?`,
      message:
        `Its recording did not end, so rosbag2 did not write its metadata.yaml, without which ros2 bag does not play it. ` +
        `The robot reads ${files} (${formatSize(bag.size)}) and writes it, as ros2 bag reindex does, compressed bags too. ` +
        `The files are left as they are, but for the one being recorded when the recording stopped, compressed if the others are. ` +
        `Repair it only once it is no longer being recorded.`,
      confirmLabel: 'Repair',
    });
    if (!confirmed) {
      return;
    }
    try {
      notify(repairSummary(await connection.bagsAction({ action: 'repair', path: bag.path })));
    } catch (e) {
      const text = errorMessage(e);
      const cancelled = /was cancelled$/.test(text);
      notify(cancelled ? text : `Could not repair ${bag.name}: ${text}`, cancelled ? 'info' : 'error');
    }
  };

  const blocked = (bag: BagInfo) => bag.recording || bag.repair !== null || busy.has(bag.path);

  let missing: string | null = null;
  if (!all) {
    missing = update?.error ?? `Reading ${folder}…`;
  } else if (all.length === 0) {
    missing = `No rosbag in ${update?.folder} yet${editable ? ': record one, it goes there' : ''}`;
  } else if (bags.length === 0) {
    missing = 'No rosbag matches the filter';
  }
  let status: { text: string; tone: string };
  if (!update) {
    status = { text: `Reading ${folder}…`, tone: 'idle' };
  } else if (update.error) {
    status = { text: update.error, tone: 'failed' };
  } else {
    const count = all?.length ?? 0;
    const size = (all ?? []).reduce((sum, bag) => sum + bag.size, 0);
    status = { text: [update.folder, `${count} bag${count === 1 ? '' : 's'}`, formatSize(size)].join(' · '), tone: 'idle' };
  }

  return {
    // As given, and as the robot reads it
    folder,
    path: update?.folder ?? folder,
    setFolder,
    filter,
    setFilter,
    editable,
    bags,
    // Instead of the list
    missing,
    status,
    now,
    capabilities: update?.capabilities ?? null,
    defaultTopics,
    recordings: update?.recordings ?? [],
    playback,
    lastPlayback: lastPlayback.current,
    playing,
    repairing,
    isBusy: (path: string) => busy.has(path),
    blocked,
    stopRecording,
    play,
    download,
    repair,
    cancelRepair: () => void act(connection, { action: 'cancel-repair' }, 'Could not cancel the repair'),
    // Under its name
    meta: (bag: BagInfo): string =>
      [
        formatDate(bag.start ?? bag.modified, now),
        bag.recording ? null : formatDuration(bag.duration),
        `${bag.topics.length} topic${bag.topics.length === 1 ? '' : 's'}`,
        bag.messages !== null && !bag.recording ? `${bag.messages} messages` : null,
      ]
        .filter(Boolean)
        .join(' · '),
    isPlayed: (bag: BagInfo) => playing && playback?.path === bag.path,
    // What a recording records, and how far it is
    recordingTexts: (recording: Recording) => ({
      what: [recordingWhat(recording), recording.by === 'behavior-tree' ? 'by a behavior tree inspector' : null].filter(Boolean).join(' · '),
      figures: `${elapsed(now - recording.since)} · ${formatSize(recording.size)}`,
    }),
    // onPlay: with its options asked
    menu: (bag: BagInfo, onPlay: () => void, details: MenuItem[] = []): MenuItem[] => [
      { label: 'Play…', run: onPlay, disabled: !editable || blocked(bag) || playing },
      ...details,
      { label: lone(bag) ? 'Download' : 'Download as .tar.gz', run: () => download(bag), separated: true },
      { label: 'Copy the path', run: () => copy(bag.path, 'the path') },
      { label: 'Copy ros2 bag play', run: () => copy(playCommand(bag.path), 'the command') },
      ...(bag.repairable || bag.repair
        ? [{ label: 'Repair…', run: () => void repair(bag), disabled: !editable || blocked(bag) || repairing, separated: true }]
        : []),
      { label: 'Delete…', run: () => void remove(bag), disabled: !editable || blocked(bag), danger: true, separated: true },
    ],
  };
}

export const rosbags: WidgetBase<RosbagsConfig> = {
  type: 'rosbags',
  name: 'Rosbags',
  description: 'The robot’s rosbags: recorded with rosbag2’s options, listed with their topics, downloaded, deleted, played back, and repaired if their recording did not end.',
  icon: FilmIcon,
  defaultSize: { w: 8, h: 7 },
  minSize: { w: 3, h: 4 },
  roomy: true,
  properties: [
    {
      key: 'folder',
      label: 'Folder',
      kind: 'string',
      default: '~/bags',
      placeholder: '~/bags',
      help: 'Where the rosbags are listed and recorded into: /…, ~/…. The toolbar changes it for the page',
    },
    {
      key: 'topics',
      label: 'Topics to record',
      kind: 'string',
      default: '',
      placeholder: '/scan; /odom; /tf',
      help: 'Chosen first when recording, separated by ;',
    },
    {
      key: 'readOnly',
      label: 'View only',
      kind: 'boolean',
      default: false,
      help: 'Lists and downloads the bags, without recording, playing, repairing or deleting: the page’s choice, not a protection',
    },
  ],
};
