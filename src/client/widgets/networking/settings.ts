// What the Networking widget's dialogs start from, offer and show: see forms.ts

import {
  defaultSettings,
  needsPassword,
  SECURITY_LABELS,
  settingsOf,
  type EditableKind,
  type NetworkConnection,
  type NetworkSecrets,
  type NetworkSettings,
  type WifiNetwork,
} from '../../../shared/networking.ts';
import { uniqueName, type PageState, type Self } from './model.ts';
import { wifiQrText } from './qr.ts';

export type JoinRequest =
  // A network in range, not saved
  | { kind: 'join'; network: WifiNetwork }
  // A saved one, whose password was found wrong
  | { kind: 'password'; connection: NetworkConnection; device: string | null; error: string };

export type ConnectionRequest =
  | { kind: 'create'; settings: EditableKind; device: string | null }
  | { kind: 'edit'; connection: NetworkConnection };

export type DialogRequest = JoinRequest | ConnectionRequest | { kind: 'share'; connection: NetworkConnection };

// 12 characters, none that read alike (0 O, 1 l I)
export function randomPassword(): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const values = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(values, (value) => alphabet[value % alphabet.length]).join('');
}

// hostname: the robot's, for a new access point's name
export function initialSettings(
  state: PageState,
  request: ConnectionRequest,
  hostname: string,
): NetworkSettings {
  if (request.kind === 'edit') {
    return settingsOf(request.connection)!;
  }
  const kind = request.settings;
  const settings = defaultSettings(kind);
  if (kind === 'hotspot') {
    // An interface that can, the page's last
    const capable = state.devices.filter((d) => d.type === 'wifi' && d.accessPoint);
    const device =
      capable.find((d) => d.name === request.device) ?? capable.find((d) => d.name !== state.via) ?? capable[0];
    const ssid = (hostname || 'robot').slice(0, 32);
    return {
      ...settings,
      interface: device?.name ?? '',
      ssid,
      name: uniqueName(ssid, state.connections),
      password: randomPassword(),
      autoconnect: false,
    };
  }
  if (kind === 'ethernet') {
    return { ...settings, interface: request.device ?? '', name: uniqueName('Wired connection', state.connections) };
  }
  return { ...settings, hidden: true, interface: request.device ?? '' };
}

// An interface to choose for a connection of the kind, the one set even if it
// is not there
export function interfaceOptions(
  settings: Pick<NetworkSettings, 'kind' | 'interface'>,
  { devices, via }: Pick<PageState, 'devices' | 'via'>,
  self: Self,
): { value: string; label: string }[] {
  const { kind, interface: chosen } = settings;
  const options: { value: string; label: string }[] = [];
  if (kind !== 'hotspot') {
    options.push({ value: '', label: kind === 'wifi' ? 'Any Wi-Fi interface' : 'Any wired interface' });
  } else if (!chosen) {
    options.push({ value: '', label: 'Choose one' });
  }
  for (const device of devices) {
    if (device.type !== (kind === 'ethernet' ? 'ethernet' : 'wifi') || (kind === 'hotspot' && !device.accessPoint)) {
      continue;
    }
    const made = device.product || device.vendor;
    options.push({
      value: device.name,
      label: `${device.name}${made ? ` (${made})` : ''}${device.name === via ? ` · this ${self}` : ''}`,
    });
  }
  if (chosen && !options.some((option) => option.value === chosen)) {
    const here = devices.some((device) => device.name === chosen);
    options.push({ value: chosen, label: here ? chosen : `${chosen} (not here)` });
  }
  return options;
}

export interface SharedNetwork {
  ssid: string;
  security: string;
  // null: it has none
  password: string | null;
  // Why it cannot be read
  unreadable: string | null;
  // What phones' cameras read; null if they could not join by it
  qr: string | null;
}

export function sharedNetwork(connection: NetworkConnection, secrets: NetworkSecrets): SharedNetwork {
  const ssid = secrets.ssid || connection.ssid;
  const security = secrets.security ?? connection.security ?? 'open';
  const open = !needsPassword(security);
  const readable = open || secrets.password !== '';
  return {
    ssid,
    security: SECURITY_LABELS[security],
    password: open ? null : secrets.password,
    unreadable: readable
      ? null
      : 'Not readable: the server’s user may not read NetworkManager’s secrets, or they are kept by a desktop’s keyring',
    // Phones join WPA (any version) and WEP networks by QR code, not
    // enterprise ones
    qr:
      readable && security !== 'wpa-eap'
        ? wifiQrText(ssid, secrets.password, open ? 'nopass' : security === 'wep' ? 'WEP' : 'WPA', secrets.hidden)
        : null,
  };
}
