// ros2 bag record's options, and where a new bag goes: the page's
// (src/client/widgets/rosbags/parts.tsx), drawn natively

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { BagCapabilities, CompressionMode, RecordOptions } from '../../../../src/shared/rosbag.ts';
import { ChevronDownIcon, ChevronRightIcon, FolderIcon } from '../../../../src/client/icons.tsx';
import { baseName, DURATION_UNITS, optionsSummary, SIZE_UNITS, storageLabel } from '../../../../src/client/widgets/rosbags/model.ts';
import { FALLBACK_CAPABILITIES, useAmount, useRecordOptions } from '../../../../src/client/widgets/rosbags/options.ts';
import { Field, Select, Toggle } from '../../fields.tsx';
import { IconButton, Words } from '../../parts.tsx';
import { RobotFiles } from '../../robot_files.tsx';
import { Icon } from '../../svg.tsx';
import { useTheme } from '../../theme.ts';

// A new bag's folder, typed or browsed for (its parent)
export function BagPathField({ path, onChange }: { path: string; onChange: (path: string) => void }) {
  const [browsing, setBrowsing] = useState(false);
  return (
    <View>
      <View style={styles.beside}>
        <Field mono label="Into" value={path} onChange={onChange} style={styles.fills} />
        <IconButton icon={FolderIcon} label="Browse the robot’s folders" onPress={() => setBrowsing(true)} />
      </View>
      <Words size={12} tone="muted">
        A new folder, which the recording makes: /…, ~/…
      </Words>
      {browsing && (
        <RobotFiles
          kind="folder"
          start={path.replace(/\/[^/]*$/, '') || '~'}
          onChoose={(chosen) => {
            setBrowsing(false);
            onChange(`${chosen.replace(/\/+$/, '')}/${baseName(path)}`);
          }}
          onClose={() => setBrowsing(false)}
        />
      )}
    </View>
  );
}

// A number in a unit: 0 for none
function AmountField({ label, value, units, placeholder, help, onChange }: {
  label: string;
  value: number;
  units: readonly { label: string; factor: number }[];
  // What empty means
  placeholder: string;
  help?: string;
  onChange: (value: number) => void;
}) {
  const { text, factor, setText, setFactor } = useAmount(value, units, onChange);
  return (
    <View>
      <View style={styles.beside}>
        <Field label={label} keyboard="numeric" placeholder={placeholder} value={text} onChange={setText} style={styles.fills} />
        <Select
          title={`${label}: unit`}
          style={styles.unit}
          value={String(factor)}
          options={units.map((unit) => ({ value: String(unit.factor), label: unit.label }))}
          onChange={(next) => setFactor(Number(next))}
        />
      </View>
      {help && (
        <Words size={12} tone="muted">
          {help}
        </Words>
      )}
    </View>
  );
}

interface RecordOptionsProps {
  options: RecordOptions;
  // null: not told
  capabilities: BagCapabilities | null;
  onChange: (options: RecordOptions) => void;
}

// In a line, unfolded when pressed
export function AdvancedOptions(props: RecordOptionsProps) {
  const theme = useTheme();
  const [open, setOpen] = useState(false);
  const { defaultStorage } = props.capabilities ?? FALLBACK_CAPABILITIES;
  return (
    <>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.advanced} onPress={() => setOpen(!open)}>
        <Icon of={open ? ChevronDownIcon : ChevronRightIcon} size={14} color={theme.textMuted} />
        <Words bold>Advanced</Words>
        <Words size={12} tone="muted" lines={1} style={styles.fills}>
          {optionsSummary(props.options, defaultStorage)}
        </Words>
      </Pressable>
      {open && <RecordOptionsFields {...props} />}
    </>
  );
}

function RecordOptionsFields({ options, capabilities, onChange }: RecordOptionsProps) {
  const { known, mcap, presets, storages, compressors, help, set } = useRecordOptions(options, capabilities, onChange);
  return (
    <>
      <View style={styles.beside}>
        <Select
          label="Storage"
          style={styles.fills}
          value={options.storage}
          options={[{ value: '', label: `Default (${storageLabel(known.defaultStorage)})` }, ...storages.map((s) => ({ value: s, label: storageLabel(s) }))]}
          onChange={(storage) => set({ storage })}
        />
        <Select
          label="Preset"
          style={styles.fills}
          disabled={presets.length === 0}
          value={options.preset}
          options={[{ value: '', label: 'None' }, ...presets.map((preset) => ({ value: preset, label: preset }))]}
          onChange={(preset) => set({ preset })}
        />
      </View>
      <AmountField label="New file at" value={options.maxBagSize} units={SIZE_UNITS} placeholder="never" onChange={(maxBagSize) => set({ maxBagSize })} />
      <AmountField label="Or after" value={options.maxBagDuration} units={DURATION_UNITS} placeholder="never" onChange={(maxBagDuration) => set({ maxBagDuration })} />
      <View style={styles.beside}>
        <Select<CompressionMode>
          label="Compression"
          style={styles.fills}
          value={options.compressionMode}
          options={[
            { value: 'none', label: 'None' },
            { value: 'file', label: 'Each file' },
            // Not MCAP's
            ...(mcap ? [] : [{ value: 'message' as const, label: 'Each message' }]),
          ]}
          onChange={(compressionMode) => set({ compressionMode })}
        />
        <Select
          label="Format"
          style={styles.fills}
          disabled={options.compressionMode === 'none'}
          value={options.compressionFormat}
          options={compressors.map((format) => ({ value: format, label: format }))}
          onChange={(compressionFormat) => set({ compressionFormat })}
        />
      </View>
      {help && (
        <Words size={12} tone="muted">
          {help}
        </Words>
      )}
      <AmountField
        label="Cache"
        value={options.maxCacheSize}
        units={SIZE_UNITS.slice(0, 1)}
        placeholder="100"
        help="Of messages held before written: rosbag2’s 100 MiB if empty"
        onChange={(maxCacheSize) => set({ maxCacheSize })}
      />
      <Toggle label="Hidden topics" on={options.includeHidden} onChange={(includeHidden) => set({ includeHidden })} />
      <Toggle label="Sim time" help="The messages’ times from /clock" on={options.useSimTime} onChange={(useSimTime) => set({ useSimTime })} />
    </>
  );
}

const styles = StyleSheet.create({
  advanced: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 },
  fills: { flex: 1 },
  beside: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  unit: { width: 96 },
});
