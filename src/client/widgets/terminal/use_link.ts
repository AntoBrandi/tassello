// The widget's terminal on the robot (link.ts), for the emulator that shows it

import { useMemo, useSyncExternalStore } from 'react';

import { useConnection, useConnectionStatus } from '../../target.tsx';
import { TerminalLink, type LinkState } from './link.ts';

// The name of the widget's terminal on the robot: kept for as long as the
// browser's tab, so that the tab finds its terminal again after a reload. One
// for each target it reaches (scopedKey), as a terminal opened by its name on
// another ROS domain would start again on it.
function terminalName(key: string): string {
  try {
    const known = sessionStorage.getItem(key);
    if (known && /^[\w-]{1,64}$/.test(known)) {
      return known;
    }
  } catch {
    // Storage disabled: a terminal per page
  }
  // Not crypto.randomUUID: for secure pages only, and the dashboard is mostly
  // served over http
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  const name = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    sessionStorage.setItem(key, name);
  } catch {
    // As above
  }
  return name;
}

// key: of the widget, for the target it reaches
export function useTerminalLink(key: string): { link: TerminalLink; state: LinkState; connected: boolean } {
  const connection = useConnection();
  const link = useMemo(() => new TerminalLink(connection, terminalName(key)), [connection, key]);
  const state = useSyncExternalStore(link.subscribe, () => link.state);
  return { link, state, connected: useConnectionStatus() === 'open' };
}
