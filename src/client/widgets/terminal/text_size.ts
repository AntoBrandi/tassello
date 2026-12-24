// The size of the terminal's text on this device, from the widget's until
// changed here

import { useCallback, useEffect, useState } from 'react';

export const TEXT_SIZES = { min: 7, max: 32 };

export function useTextSize(panelId: string, widgetId: string, base: number): readonly [number, (size: number) => void] {
  const key = `tassello.terminal.fontSize:${panelId}/${widgetId}`;
  const read = () => {
    try {
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as { base: number; size: number } | null;
      return saved?.base === base ? saved.size : base;
    } catch {
      return base;
    }
  };
  const [size, setSize] = useState(read);
  useEffect(() => setSize(read()), [key, base]);
  const change = useCallback(
    (next: number) => {
      const clamped = Math.min(TEXT_SIZES.max, Math.max(TEXT_SIZES.min, Math.round(next)));
      setSize(clamped);
      try {
        localStorage.setItem(key, JSON.stringify({ base, size: clamped }));
      } catch {
        // Not kept
      }
    },
    [key, base],
  );
  return [size, change];
}
