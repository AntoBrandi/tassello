// A playback's controls (src/client/widgets/rosbags/parts.tsx), of the
// robot's bags and of the behavior tree inspector's

import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Playback } from '../../../../src/shared/rosbag.ts';
import { CloseIcon, PauseIcon, PlayIcon, StopIcon } from '../../../../src/client/icons.tsx';
import { elapsed } from '../../../../src/client/widgets/rosbags/model.ts';
import { ratesWith, useRobotPlayback, useSeek } from '../../../../src/client/widgets/rosbags/playback.ts';
import { Select, Slider } from '../../fields.tsx';
import { Button, IconButton, Tag, Words } from '../../parts.tsx';
import { useTheme } from '../../theme.ts';

export interface PlaybackControlsProps {
  playing: boolean;
  // ms from the bag's start
  position: number;
  duration: number;
  rate: number;
  disabled?: boolean;
  // Shown instead of where it is
  error?: string | null;
  onPlay: (playing: boolean) => void;
  onSeek: (position: number) => void;
  onRate: (rate: number) => void;
  // At their end, e.g. a close button
  children?: ReactNode;
}

export function PlaybackControls({
  playing,
  position,
  duration,
  rate,
  disabled = false,
  error = null,
  onPlay,
  onSeek,
  onRate,
  children,
}: PlaybackControlsProps) {
  const { shown, seek, release } = useSeek(position, onSeek);
  return (
    <View>
      {error ? (
        <Words tone="danger">{error}</Words>
      ) : (
        <Slider
          label="Where the playback is"
          value={Math.min(shown, Math.max(duration, 1))}
          from={0}
          to={Math.max(duration, 1)}
          step={1}
          disabled={disabled}
          onChange={seek}
          onDone={release}
        />
      )}
      <View style={styles.row}>
        <IconButton icon={playing ? PauseIcon : PlayIcon} label={playing ? 'Pause' : 'Play'} disabled={disabled} onPress={() => onPlay(!playing)} />
        <Words size={12.5} style={styles.time}>
          {elapsed(shown)} / {elapsed(duration)}
        </Words>
        <Select
          title="Rate"
          style={styles.rate}
          value={String(rate)}
          disabled={disabled}
          options={ratesWith(rate).map((each) => ({ value: String(each), label: `${each}×` }))}
          onChange={(value) => onRate(Number(value))}
        />
        {children}
      </View>
    </View>
  );
}

// ros2 bag play on the robot
export function PlaybackBar({ playback, now, editable }: { playback: Playback; now: number; editable: boolean }) {
  const theme = useTheme();
  const { name, ended, note, stop, again, ...controls } = useRobotPlayback(playback, now);
  const end = <IconButton icon={ended ? CloseIcon : StopIcon} label={ended ? 'Close' : 'Stop playing'} disabled={!editable && !ended} onPress={stop} />;
  return (
    <View style={[styles.bar, { borderColor: theme.border, backgroundColor: theme.surface2 }]}>
      {note === null && (
        <View style={styles.row}>
          <Words bold lines={1} style={styles.name}>
            {name}
          </Words>
          {playback.loop && <Tag text="loop" />}
          {playback.clock && <Tag text="/clock" />}
        </View>
      )}
      {note !== null ? (
        <View style={styles.row}>
          <Words tone={playback.error ? 'danger' : 'muted'} style={styles.name}>
            {note}
          </Words>
          {ended && editable && <Button icon={PlayIcon} label="Again" onPress={again} />}
          {end}
        </View>
      ) : (
        <PlaybackControls {...controls} duration={playback.duration} disabled={!editable}>
          {end}
        </PlaybackControls>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { paddingHorizontal: 12, paddingVertical: 6, borderBottomWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1 },
  time: { flex: 1, fontVariant: ['tabular-nums'] },
  rate: { width: 86 },
});
