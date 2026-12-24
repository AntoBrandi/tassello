// The rows of the Networking widget's lists, the page's and the phones': the
// Wi-Fi networks in range of an interface (and the robot's access points), the
// connections saved, the interfaces. A row says how it is doing and has its
// main action.

import {
  DEVICE_ACTIVATED,
  type EditableKind,
  type NetworkConnection,
  type NetworkDevice,
  type WifiNetwork,
} from '../../../shared/networking.ts';
import {
  activityFor,
  bandOf,
  deviceKindLabel,
  deviceStatus,
  hotspotsFor,
  lastUsedText,
  networkRows,
  type NetworkRow,
  type PageState,
  type Selection,
  type Tone,
} from './model.ts';

export interface Actions {
  // Why the page may not change the networks; null if it may
  blocked: string | null;
  // The widget only shows them
  readOnly: boolean;
  connect: (connection: NetworkConnection, device: string | null) => void;
  disconnect: (connection: NetworkConnection) => void;
  forget: (connection: NetworkConnection) => void;
  // A network in range, not saved
  join: (network: WifiNetwork) => void;
  create: (kind: EditableKind, device: string | null) => void;
  edit: (connection: NetworkConnection) => void;
  share: (connection: NetworkConnection) => void;
  setWifi: (enabled: boolean) => void;
}

export interface RowAction {
  label: string;
  // Under way: not asked again
  busy: boolean;
  primary: boolean;
  run: (actions: Actions) => void;
}

export interface Row {
  selection: Selection;
  name: string;
  sub: string;
  // '': nothing to say of it
  tone: Tone | '';
  // The page reaches the robot through it
  via: boolean;
  // Needs a password
  locked: boolean;
  // The interface it is bound to, if the robot has others of its kind
  bound: string;
  // Beside its name
  detail: string;
  action: RowAction | null;
}

function address(device: NetworkDevice | undefined): string {
  return device?.ipv4[0]?.split('/')[0] ?? '';
}

function joined(...parts: string[]): string {
  return parts.filter(Boolean).join(' · ');
}

export function connectionRow(connection: NetworkConnection, state: PageState, now: number): Row {
  const device = state.devices.find((d) => d.name === connection.device);
  const { running, failed } = activityFor(
    state.activity,
    { uuid: connection.uuid, ssid: connection.ssid || null, device: connection.device },
    now,
  );
  const hotspot = connection.kind === 'hotspot';
  let sub: string;
  let tone: Tone | '' = '';
  if (running) {
    sub = `${running.label}…`;
    tone = 'busy';
  } else if (connection.activeState === 'activated') {
    sub = joined(hotspot ? `On, on ${connection.device}` : `Connected on ${connection.device}`, address(device));
    tone = 'on';
  } else if (connection.activeState === 'activating') {
    sub = device ? deviceStatus(device, state.wifi).text : 'Connecting…';
    tone = 'busy';
  } else if (connection.activeState === 'deactivating') {
    sub = 'Disconnecting…';
    tone = 'busy';
  } else if (failed) {
    sub = failed.error ?? '';
    tone = 'failed';
  } else {
    let detail = '';
    if (connection.kind === 'ethernet' && connection.ipv4Method === 'manual') {
      detail = connection.addresses.join(', ');
    } else if (hotspot && connection.ssid !== connection.name) {
      detail = connection.ssid;
    }
    sub = joined(detail, lastUsedText(connection.lastUsed, now), connection.autoconnect ? '' : 'not automatic');
  }
  const bound = state.devices.find((d) => d.name === connection.interface);
  const busy = running !== null;
  let action: RowAction | null = null;
  if (!connection.external) {
    action =
      connection.activeState !== null
        ? { label: hotspot ? 'Stop' : 'Disconnect', busy, primary: false, run: (actions) => actions.disconnect(connection) }
        : { label: hotspot ? 'Start' : 'Connect', busy, primary: true, run: (actions) => actions.connect(connection, null) };
  }
  return {
    selection: { type: 'connection', uuid: connection.uuid },
    name: connection.name,
    sub,
    tone,
    via: connection.device !== null && connection.device === state.via,
    locked: false,
    bound: bound && state.devices.filter((d) => d.type === bound.type).length > 1 ? bound.name : '',
    detail: '',
    action,
  };
}

export function networkRow({ network, saved }: NetworkRow, device: NetworkDevice, state: PageState, now: number): Row {
  const { running, failed } = activityFor(
    state.activity,
    { uuid: saved?.uuid ?? null, ssid: network.ssid, device: device.name },
    now,
  );
  const active = network.active && device.connection !== null;
  const activeConnection = active ? state.connections.find((c) => c.uuid === device.connection) : undefined;
  const band = bandOf(network.frequency);
  let sub: string;
  let tone: Tone | '' = '';
  if (running) {
    sub = `${running.label}…`;
    tone = 'busy';
  } else if (active) {
    const status = deviceStatus(device, state.wifi);
    sub = device.state === DEVICE_ACTIVATED ? joined('Connected', address(device), band) : status.text;
    tone = status.tone;
  } else if (failed) {
    sub = failed.error ?? '';
    tone = 'failed';
  } else {
    sub = joined(saved ? 'Saved' : '', network.securityText || 'Open', band);
  }
  let action: RowAction | null = null;
  if (activeConnection) {
    action = { label: 'Disconnect', busy: false, primary: false, run: (actions) => actions.disconnect(activeConnection) };
  } else if (!active) {
    action = {
      label: saved ? 'Connect' : 'Join',
      busy: running !== null,
      primary: true,
      run: (actions) => (saved ? actions.connect(saved, device.name) : actions.join(network)),
    };
  }
  return {
    selection: { type: 'network', device: device.name, ssid: network.ssid },
    name: network.ssid,
    sub,
    tone,
    via: active && device.name === state.via,
    locked: network.security !== 'open' && network.security !== 'owe',
    bound: '',
    detail: '',
    action,
  };
}

export function deviceRow(device: NetworkDevice, state: PageState): Row {
  const status = deviceStatus(device, state.wifi);
  const connection = device.connection ? state.connections.find((c) => c.uuid === device.connection) : undefined;
  return {
    selection: { type: 'device', name: device.name },
    name: device.name,
    sub: joined(status.text, address(device)),
    tone: status.tone,
    via: device.name === state.via,
    locked: false,
    bound: '',
    detail: device.product || device.vendor || deviceKindLabel(device),
    action:
      connection && !device.external && device.state === DEVICE_ACTIVATED
        ? {
            label: connection.kind === 'hotspot' ? 'Stop' : 'Disconnect',
            busy: false,
            primary: false,
            run: (actions) => actions.disconnect(connection),
          }
        : null,
  };
}

// What an interface sees and may be
export interface WifiSection {
  // Its access point, on; or the network it is connected to that the scan does
  // not list (hidden, or not scanned yet)
  first: NetworkConnection | null;
  networks: NetworkRow[];
  // Why there are none
  empty: string | null;
  // The access points saved, off
  hotspots: NetworkConnection[];
}

export function wifiSection(state: PageState, device: NetworkDevice, text: string): WifiSection {
  const term = text.trim();
  const active = state.connections.find((c) => c.device === device.name && (c.kind === 'wifi' || c.kind === 'hotspot'));
  const networks = networkRows(state, device.name, text);
  let empty: string | null = null;
  if (networks.length === 0) {
    if (term) {
      empty = `No network matches “${term}”`;
    } else if (active?.kind === 'hotspot') {
      empty = 'An access point does not look for networks: stop it to join one';
    } else {
      empty = state.scanning ? 'Looking for networks…' : 'No network in range';
    }
  }
  return {
    first: active && (active.kind === 'hotspot' || !networks.some((row) => row.network.active)) ? active : null,
    networks,
    empty,
    hotspots:
      device.accessPoint && !term ? hotspotsFor(state.connections, device.name).filter((c) => c.uuid !== active?.uuid) : [],
  };
}
