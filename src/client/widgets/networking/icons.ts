// The icons of the kinds of connection, and of interface (deviceKind)

import type { ConnectionKind } from '../../../shared/networking.ts';
import { EthernetIcon, HotspotIcon, NetworkIcon, ShieldIcon, WifiIcon } from '../../icons.tsx';

export function kindIcon(kind: ConnectionKind): typeof WifiIcon {
  switch (kind) {
    case 'wifi':
      return WifiIcon;
    case 'hotspot':
      return HotspotIcon;
    case 'ethernet':
      return EthernetIcon;
    case 'vpn':
      return ShieldIcon;
    default:
      return NetworkIcon;
  }
}
