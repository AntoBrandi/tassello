// What the Networking widget says of what is selected, on the page and on
// phones: a Wi-Fi network in range, a saved connection, or an interface, with
// what can be done to it.

import {
  DEVICE_ACTIVATED,
  SECURITY_LABELS,
  type ConnectionKind,
  type NetworkConnection,
  type NetworkDevice,
  type WifiNetwork,
} from '../../../shared/networking.ts';
import {
  activityFor,
  bandOf,
  connectionKindLabel,
  deviceKind,
  deviceKindLabel,
  deviceStatus,
  forDevices,
  lastUsedText,
  savedFor,
  type PageState,
  type Selection,
  type Tone,
} from './model.ts';
import type { Actions } from './rows.ts';

export interface NetworkFact {
  label: string;
  // None if empty
  lines: string[];
  // Under them
  note?: string;
  mono?: boolean;
  tone?: Tone;
  // More exactly, on demand
  title?: string;
}

export interface DetailsButton {
  label: string;
  kind: 'plain' | 'primary' | 'danger';
  // Why not
  blocked: string | null;
  run: () => void;
}

export interface NetworkDetails {
  name: string;
  kind: ConnectionKind;
  // Of a network in range, %
  signal: number | null;
  // What failed lately
  error: string | null;
  note: string | null;
  facts: NetworkFact[];
  // Of a network in range, the connection it is saved as
  saved: { title: string; facts: NetworkFact[] } | null;
  // Of an interface, what it may connect with
  choices: { connection: NetworkConnection; button: DetailsButton }[];
  buttons: DetailsButton[];
}

const METHOD_LABELS: Record<string, string> = {
  auto: 'Automatic (DHCP)',
  manual: 'Manual',
  shared: 'Shared: the robot gives the addresses',
  disabled: 'Disabled',
  'link-local': 'Link-local only',
};

// A file under /run is NetworkManager's in memory: lost at reboot, unless it
// is netplan's, made again from /etc/netplan at every boot
function fileNote(file: string): string | undefined {
  if (/\/netplan-[^/]*$/.test(file)) {
    return 'From netplan (/etc/netplan)';
  }
  return file.startsWith('/run/') ? 'In memory: lost at reboot' : undefined;
}

function fact(label: string, line: string | false | null | undefined, more: Partial<NetworkFact> = {}): NetworkFact[] {
  return line ? [{ label, lines: [line], ...more }] : [];
}

function lists(label: string, lines: string[]): NetworkFact[] {
  return lines.length > 0 ? [{ label, lines }] : [];
}

// signal: its network's in range, if not said already
function connectionFacts(state: PageState, connection: NetworkConnection, now: number, signal: boolean): NetworkFact[] {
  const { kind } = connection;
  const device = state.devices.find((d) => d.name === connection.device);
  const wireless = kind === 'wifi' || kind === 'hotspot';
  const inRange = signal && kind === 'wifi' ? state.networks.find((n) => n.ssid === connection.ssid) : undefined;
  // How it is, connected; else how it is set
  const { ipv4, gateway, dns } =
    device?.state === DEVICE_ACTIVATED
      ? device
      : { ipv4: connection.addresses, gateway: connection.gateway, dns: connection.dns };
  let status: Partial<NetworkFact> & { text: string } = { text: 'Not connected' };
  if (connection.activeState === 'activated') {
    status = { text: `${kind === 'hotspot' ? 'On' : 'Connected'}, on ${connection.device}`, tone: 'on' };
  } else if (connection.activeState) {
    status = { text: device ? deviceStatus(device, state.wifi).text : connection.activeState, tone: 'busy' };
  }
  const band = connection.band ? (connection.band === 'a' ? '5 GHz' : '2.4 GHz') : 'Automatic';
  return [
    ...fact('Status', status.text, { tone: status.tone }),
    ...fact('Kind', connectionKindLabel(connection)),
    ...fact('Network', wireless && connection.ssid !== connection.name && connection.ssid),
    ...fact('Security', wireless && connection.security && SECURITY_LABELS[connection.security]),
    ...fact('User name', connection.security === 'wpa-eap' && connection.identity),
    ...fact('Band', kind === 'hotspot' && `${band}${connection.channel > 0 ? `, channel ${connection.channel}` : ''}`),
    ...fact('Signal', inRange && `${inRange.signal}% · ${bandOf(inRange.frequency)}, channel ${inRange.channel}`),
    ...fact('Hidden', connection.hidden && 'Its name is not shown: looked for by name'),
    ...fact('Interface', (wireless || kind === 'ethernet') && (connection.interface || 'Any')),
    ...fact('IPv4', METHOD_LABELS[connection.ipv4Method] ?? connection.ipv4Method),
    ...(device?.state === DEVICE_ACTIVATED ? [{ label: 'Address', lines: ipv4 }] : lists('Address', ipv4)),
    ...fact('Gateway', gateway),
    ...lists('DNS', dns),
    ...fact(
      'Automatic',
      connection.autoconnect
        ? `Yes${connection.priority !== 0 ? `, priority ${connection.priority}` : ''}`
        : 'No: only when asked',
    ),
    ...fact(
      'Last used',
      lastUsedText(connection.lastUsed, now)
        .replace(/^Used (on )?/, '')
        .replace(/^Never used$/, 'Never'),
      { title: connection.lastUsed ? new Date(connection.lastUsed).toLocaleString() : undefined },
    ),
    ...fact('File', connection.file, { note: fileNote(connection.file) }),
    ...fact('UUID', connection.uuid, { mono: true }),
  ];
}

function connectionButtons(connection: NetworkConnection, actions: Actions): DetailsButton[] {
  if (actions.readOnly || connection.external) {
    return [];
  }
  const { blocked } = actions;
  const hotspot = connection.kind === 'hotspot';
  const wireless = connection.kind === 'wifi' || hotspot;
  const changeBlocked = blocked ?? (connection.readOnly ? 'NetworkManager has it read-only' : null);
  return [
    connection.activeState
      ? { label: hotspot ? 'Stop' : 'Disconnect', kind: 'plain', blocked, run: () => actions.disconnect(connection) }
      : { label: hotspot ? 'Start' : 'Connect', kind: 'primary', blocked, run: () => actions.connect(connection, null) },
    ...(wireless || connection.kind === 'ethernet'
      ? [{ label: 'Edit…', kind: 'plain' as const, blocked: changeBlocked, run: () => actions.edit(connection) }]
      : []),
    ...(wireless ? [{ label: 'Share…', kind: 'plain' as const, blocked, run: () => actions.share(connection) }] : []),
    { label: 'Forget…', kind: 'danger', blocked: changeBlocked, run: () => actions.forget(connection) },
  ];
}

function ofConnection(state: PageState, connection: NetworkConnection, actions: Actions, now: number): NetworkDetails {
  const { failed } = activityFor(state.activity, { uuid: connection.uuid }, now);
  return {
    name: connection.name,
    kind: connection.kind,
    signal: null,
    error: failed && `${failed.label}: ${failed.error}`,
    note: connection.external
      ? 'NetworkManager made it for an interface another program configures (docker, a VPN client…): it is not changed here.'
      : null,
    facts: connectionFacts(state, connection, now, true),
    saved: null,
    choices: [],
    buttons: connectionButtons(connection, actions),
  };
}

function ofNetwork(state: PageState, network: WifiNetwork, actions: Actions, now: number): NetworkDetails {
  const saved = savedFor(state.connections, network.ssid, network.device);
  const { failed } = activityFor(
    state.activity,
    { uuid: saved?.uuid ?? null, ssid: network.ssid, device: network.device },
    now,
  );
  let buttons: DetailsButton[] = [];
  if (saved) {
    buttons = connectionButtons(saved, actions);
  } else if (!actions.readOnly) {
    buttons = [{ label: 'Join…', kind: 'primary', blocked: actions.blocked, run: () => actions.join(network) }];
  }
  return {
    name: network.ssid,
    kind: 'wifi',
    signal: network.signal,
    error: failed && `${failed.label}: ${failed.error}`,
    note: null,
    facts: [
      ...fact('Signal', `${network.signal}%`),
      ...fact('Security', `${SECURITY_LABELS[network.security]}${network.securityText ? ` (${network.securityText})` : ''}`),
      ...fact('Band', `${bandOf(network.frequency)}, channel ${network.channel} (${network.frequency} MHz)`),
      ...fact('Rate', network.rate),
      ...fact('Access point', network.bssid, {
        mono: true,
        note: network.points > 1 ? `The strongest of ${network.points}` : undefined,
      }),
      ...fact('Mode', network.mode !== 'Infra' && network.mode),
      ...fact('Seen by', network.device),
    ],
    saved: saved && { title: `Saved as ${saved.name}`, facts: connectionFacts(state, saved, now, false) },
    choices: [],
    buttons,
  };
}

function ofDevice(state: PageState, device: NetworkDevice, actions: Actions): NetworkDetails {
  const { blocked } = actions;
  const status = deviceStatus(device, state.wifi);
  const active = device.connection ? state.connections.find((c) => c.uuid === device.connection) : undefined;
  // What it may connect with: the connections saved for it, not active
  const kind = device.type === 'wifi' || device.type === 'ethernet' ? device.type : null;
  const others = state.connections.filter(
    (c) =>
      kind !== null &&
      !c.activeState &&
      (c.kind === kind || (kind === 'wifi' && c.kind === 'hotspot')) &&
      forDevices(c, [device]) &&
      (c.kind !== 'wifi' || state.networks.some((n) => n.device === device.name && n.ssid === c.ssid)),
  );
  const changeable = !device.external && !actions.readOnly;
  const bands = [device.band24 && '2.4 GHz', device.band5 && '5 GHz'].filter(Boolean).join(' and ');
  return {
    name: device.name,
    kind: deviceKind(device),
    signal: null,
    error: null,
    note: null,
    facts: [
      ...fact('Status', status.text, { tone: status.tone }),
      ...fact('Why', device.state !== DEVICE_ACTIVATED && device.reason),
      ...fact('Kind', deviceKindLabel(device)),
      ...fact('Hardware', [device.vendor, device.product].filter(Boolean).join(' ')),
      ...fact('Driver', device.driver),
      ...fact('MAC address', device.hwaddr, { mono: true }),
      ...fact('Speed', device.speed),
      ...fact('MTU', device.mtu !== null && String(device.mtu)),
      ...fact(
        'Access point',
        device.type === 'wifi' && (device.accessPoint ? `It can be one${bands ? `, on ${bands}` : ''}` : 'Not supported'),
      ),
      { label: 'IPv4', lines: device.ipv4 },
      ...lists('IPv6', device.ipv6),
      ...fact('Gateway', device.gateway),
      ...lists('DNS', device.dns),
    ],
    saved: null,
    choices: changeable
      ? others.map((connection) => ({
          connection,
          button: {
            label: connection.kind === 'hotspot' ? 'Start' : 'Connect',
            kind: 'plain',
            blocked,
            run: () => actions.connect(connection, device.name),
          },
        }))
      : [],
    buttons:
      active && changeable
        ? [
            {
              label: active.kind === 'hotspot' ? 'Stop the access point' : 'Disconnect',
              kind: 'plain',
              blocked,
              run: () => actions.disconnect(active),
            },
          ]
        : [],
  };
}

// null: gone meanwhile, a network out of range, a connection forgotten
export function detailsOf(selection: Selection, state: PageState, actions: Actions, now: number): NetworkDetails | null {
  switch (selection.type) {
    case 'network': {
      const network = state.networks.find((n) => n.device === selection.device && n.ssid === selection.ssid);
      return network ? ofNetwork(state, network, actions, now) : null;
    }
    case 'connection': {
      const connection = state.connections.find((c) => c.uuid === selection.uuid);
      return connection ? ofConnection(state, connection, actions, now) : null;
    }
    case 'device': {
      const device = state.devices.find((d) => d.name === selection.name);
      return device ? ofDevice(state, device, actions) : null;
    }
  }
}
