// ros2 bag record's options, apart from their fields' markup, remembered by
// the page for the next recording

import { useEffect, useState } from 'react';

import { DEFAULT_RECORD_OPTIONS, STORAGE_PRESETS, type BagCapabilities, type RecordOptions } from '../../../shared/rosbag.ts';
import { inUnit } from './model.ts';

const OPTIONS_KEY = 'tassello.rosbags.recordOptions';

// What the robot's rosbag2 offers, until it says
export const FALLBACK_CAPABILITIES: BagCapabilities = {
  storages: ['mcap', 'sqlite3'],
  compressors: ['zstd'],
  defaultStorage: 'mcap',
  distro: '',
};

// Those saved where nothing else keeps them, e.g. on a phone
let kept: Partial<RecordOptions> | null = null;

// The options of the last recording on this device
export function loadRecordOptions(): RecordOptions {
  let saved = kept;
  try {
    saved = JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? 'null') as Partial<RecordOptions> | null;
  } catch {
    // Those kept here
  }
  return { ...DEFAULT_RECORD_OPTIONS, ...(saved && typeof saved === 'object' ? saved : {}) };
}

export function saveRecordOptions(options: RecordOptions): void {
  kept = options;
  try {
    localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
  } catch {
    // Only here
  }
}

type Units = readonly { label: string; factor: number }[];

// A number typed in a unit, 0 for none; the value in the first unit's base:
// bytes, seconds
export function useAmount(value: number, units: Units, onChange: (value: number) => void) {
  const initial = inUnit(value, units);
  const [factor, setFactor] = useState(initial.factor);
  const [text, setText] = useState(value > 0 ? String(initial.amount) : '');
  useEffect(() => {
    // Set elsewhere (reset): follow it
    if (Math.round((Number(text) || 0) * factor) !== Math.round(value)) {
      const next = inUnit(value, units);
      setFactor(next.factor);
      setText(value > 0 ? String(next.amount) : '');
    }
  }, [value]);
  const commit = (nextText: string, nextFactor: number) => {
    setText(nextText);
    setFactor(nextFactor);
    const amount = Number(nextText);
    onChange(Number.isFinite(amount) && amount > 0 ? amount * nextFactor : 0);
  };
  return { text, factor, setText: (next: string) => commit(next, factor), setFactor: (next: number) => commit(text, next) };
}

// What the robot offers for them, and their changes
export function useRecordOptions(
  options: RecordOptions,
  capabilities: BagCapabilities | null,
  onChange: (options: RecordOptions) => void,
) {
  const known = capabilities ?? FALLBACK_CAPABILITIES;
  const storage = options.storage || known.defaultStorage;
  const mcap = storage === 'mcap';
  let help: string | null = null;
  if (mcap && options.compressionMode === 'none' && !options.preset.startsWith('zstd')) {
    help = 'MCAP compresses its chunks with the zstd_fast or zstd_small preset.';
  } else if (options.compressionMode === 'file') {
    help = 'Each file is compressed once complete: rosbag2 decompresses it to play it.';
  }
  return {
    known,
    mcap,
    presets: STORAGE_PRESETS[storage] ?? [],
    storages: known.storages.includes(options.storage) || !options.storage ? known.storages : [...known.storages, options.storage],
    compressors: known.compressors.includes(options.compressionFormat)
      ? known.compressors
      : [...known.compressors, options.compressionFormat],
    // About the compression
    help,
    set: (changes: Partial<RecordOptions>) => {
      const next = { ...options, ...changes };
      const nextStorage = next.storage || known.defaultStorage;
      // What the storage chosen does not take
      if (next.preset && STORAGE_PRESETS[nextStorage] && !STORAGE_PRESETS[nextStorage].includes(next.preset)) {
        next.preset = '';
      }
      if (nextStorage === 'mcap' && next.compressionMode === 'message') {
        next.compressionMode = 'none';
      }
      onChange(next);
    },
  };
}
