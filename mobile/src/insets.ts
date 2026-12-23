// What the phone's own bar takes at the bottom of what covers the panels: a
// modal's window goes under it on some versions of Android, the panels' never

import { useEffect, useState } from 'react';
import { Keyboard, useWindowDimensions } from 'react-native';

// Where the panels end, by the window's width: held upright, or on its side.
// The lowest seen: they end higher while the keyboard is there.
const ends = new Map<number, number>();

export function panelsEnd(windowWidth: number, y: number): void {
  const key = Math.round(windowWidth);
  ends.set(key, Math.max(ends.get(key) ?? 0, y));
}

// height: of the modal's window
export function useBottomInset(height: number): number {
  const width = Math.round(useWindowDimensions().width);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const listeners = [
      Keyboard.addListener('keyboardDidShow', () => setTyping(true)),
      Keyboard.addListener('keyboardDidHide', () => setTyping(false)),
    ];
    return () => listeners.forEach((listener) => listener.remove());
  }, []);
  return typing ? 0 : Math.max(0, height - (ends.get(width) ?? height));
}
