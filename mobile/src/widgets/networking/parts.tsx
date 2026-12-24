// The colours of the Networking widget's states, and its signals' icons

import type { Tone as NetworkTone } from '../../../../src/client/widgets/networking/model.ts';
import { SignalIcon } from '../../../../src/client/widgets/networking/parts.tsx';
import type { Tone } from '../../parts.tsx';
import { drawn, Icon, type PageIcon } from '../../svg.tsx';

export const TONES: Record<NetworkTone, Tone> = {
  on: 'success',
  busy: 'warning',
  off: 'muted',
  warn: 'warning',
  failed: 'danger',
};

// signal: of a Wi-Fi network, instead of the icon
export function NetworkIcon({ signal, icon, size, color }: { signal: number | null; icon: PageIcon | null; size: number; color: string }) {
  if (signal !== null) {
    return drawn(<SignalIcon signal={signal} />, color, size);
  }
  return icon && <Icon of={icon} size={size} color={color} />;
}
