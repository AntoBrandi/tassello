// The Wi-Fi network the robot is on, and its signal: the Networking widget's
// follower of NetworkManager (see src/server/networking.ts), without its
// scans, which may slow the network down.

import { useMemo } from 'react';

import { WifiIcon, WifiOffIcon } from '../../icons.tsx';
import { useNetwork } from '../../target.tsx';
import { SignalIcon } from '../networking/parts.tsx';
import { defineStatusWidget, type StatusWidgetProps } from '../types.ts';
import { wifiReading } from './model.ts';
import { StatusReadout } from './StatusReadout.tsx';
import { wifiStatus, type WifiStatusConfig } from './status_widgets.ts';

function WifiStatus({ config }: StatusWidgetProps<WifiStatusConfig>) {
  const state = useNetwork();
  const reading = useMemo(
    () => wifiReading(state, config.device, config.warnBelow, config.criticalBelow),
    [state, config.device, config.warnBelow, config.criticalBelow],
  );
  const icon =
    reading.signal !== null ? (
      <SignalIcon signal={reading.signal} size={16} />
    ) : reading.tone === 'ok' ? (
      <WifiIcon width={16} height={16} />
    ) : (
      <WifiOffIcon width={16} height={16} />
    );
  return <StatusReadout icon={icon} value={reading.value} label={reading.label} tone={reading.tone} title={reading.title} />;
}

export const wifiStatusWidget = defineStatusWidget<WifiStatusConfig>({ ...wifiStatus, component: WifiStatus });
