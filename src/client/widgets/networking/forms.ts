// What the Networking widget's dialogs ask, on the page and on phones: the
// password of a network in range to join (or of a saved one, found wrong), a
// connection made or changed (a Wi-Fi network, an access point, a cable's: its
// addresses). As a list of fields, which each draws its own way; and a
// network shared, its name and password and the QR code phones join it by.

import { useEffect, useState } from 'react';

import {
  needsPassword,
  passwordProblem,
  SECURITY_LABELS,
  settingsProblems,
  splitList,
  type EditableKind,
  type Ipv4Method,
  type NetworkConnection,
  type NetworkRequest,
  type NetworkSettings,
  type WifiSecurity,
} from '../../../shared/networking.ts';
import type { Connection } from '../../connection.ts';
import { notify } from '../../notifications.tsx';
import { useConnection } from '../../target.tsx';
import { errorMessage } from '../file_manager/folders.ts';
import { bandOf, cutsOff, joinSettings, uniqueName, type PageState, type Self } from './model.ts';
import {
  initialSettings,
  interfaceOptions,
  randomPassword,
  sharedNetwork,
  type ConnectionRequest,
  type JoinRequest,
  type SharedNetwork,
} from './settings.ts';

export type ChangeRequest = Exclude<NetworkRequest, { action: 'secrets' }>;

interface Asked {
  label: string;
  help?: string;
  problem?: string | null;
}

export type FormField =
  | ({
      kind: 'text';
      value: string;
      placeholder?: string;
      // Digits, dots and signs
      numeric?: boolean;
      // Typed into at once
      first?: boolean;
      onChange: (value: string) => void;
    } & Asked)
  | ({
      kind: 'password';
      value: string;
      placeholder?: string;
      first?: boolean;
      // One made for it, which no one has seen yet
      shown?: boolean;
      // Makes another
      renew?: () => void;
      onChange: (value: string) => void;
    } & Asked)
  | ({
      kind: 'choice';
      value: string;
      options: { value: string; label: string; disabled?: boolean }[];
      disabled?: boolean;
      onChange: (value: string) => void;
    } & Asked)
  | ({ kind: 'toggle'; on: boolean; onChange: (on: boolean) => void } & Asked)
  | { kind: 'heading'; text: string }
  | { kind: 'warning'; text: string };

export interface Form {
  title: string;
  // Of a network in range
  about: { signal: number; text: string } | null;
  // Those of a list are side by side where there is room
  fields: (FormField | FormField[])[];
  // Why sending it may cut the page off
  risk: string | null;
  error: string | null;
  busy: boolean;
  // Its button's, as it is
  submitLabel: string;
  submit: () => void;
}

// The page's connection to the robot was lost: what moving the robot to
// another network does
function lostRobot(error: unknown): boolean {
  return /Disconnected from the robot|No answer from the robot/.test(errorMessage(error));
}

// Runs the request on the robot and says how it went (done, or what
// NetworkManager adds); rejects with why not. The robot may take the page's
// network with it, risky: that is no failure.
export async function act(
  robot: Connection,
  request: ChangeRequest,
  done: string | null,
  risky: boolean,
  self: Self,
): Promise<void> {
  try {
    const result = await robot.networkAction(request);
    if (result.message) {
      notify(result.message, 'error');
    } else if (done) {
      notify(done);
    }
  } catch (e) {
    if (risky && lostRobot(e)) {
      notify(`This ${self} lost the robot: it moved to another network, where it is to be reached now`);
      return;
    }
    throw e;
  }
}

const ENTERPRISE_HELP = 'PEAP with MSCHAPv2, the server’s certificate not checked';

// problem: something is not filled in right, and it is not sent
function useSubmit(
  state: PageState,
  self: Self,
  onClose: () => void,
  { action, problem, done, error: before }: { action: ChangeRequest; problem: boolean; done: string; error: string | null },
) {
  const robot = useConnection();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(before);
  const risk = cutsOff(state, action, self);
  const send = async () => {
    if (problem || busy) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await act(robot, action, done, risk !== null, self);
      onClose();
    } catch (e) {
      setError(errorMessage(e));
      setBusy(false);
    }
  };
  return { busy, error, risk, send };
}

export function useJoinForm(
  state: PageState,
  request: JoinRequest,
  onClose: () => void,
  self: Self,
): Form {
  const saved = request.kind === 'password' ? request.connection : null;
  const network =
    request.kind === 'join'
      ? request.network
      : state.networks.find((n) => n.ssid === saved!.ssid && (!request.device || n.device === request.device));
  const ssid = saved?.ssid || saved?.name || network?.ssid || '';
  const security: WifiSecurity = saved?.security ?? network?.security ?? 'wpa-psk';
  const [password, setPassword] = useState('');
  const [identity, setIdentity] = useState(saved?.identity ?? '');
  const [autoconnect, setAutoconnect] = useState(true);
  const [tried, setTried] = useState(false);
  const enterprise = security === 'wpa-eap';
  const wrongPassword = passwordProblem(security, password);
  const wrongIdentity = enterprise && !identity.trim() ? 'Your user name on the network' : null;
  const action: ChangeRequest =
    request.kind === 'password'
      ? { action: 'connect', uuid: request.connection.uuid, device: request.device, password }
      : {
          action: 'create',
          settings: joinSettings(request.network, password, identity.trim(), autoconnect, false, state.connections),
          connect: true,
          device: request.network.device,
        };
  const { busy, error, risk, send } = useSubmit(state, self, onClose, {
    action,
    problem: wrongPassword !== null || wrongIdentity !== null,
    done: `Connected to ${ssid}`,
    error: request.kind === 'password' ? request.error : null,
  });

  const fields: FormField[] = [];
  if (enterprise) {
    fields.push({
      kind: 'text',
      label: 'User name',
      value: identity,
      problem: tried ? wrongIdentity : null,
      first: true,
      onChange: setIdentity,
    });
  }
  fields.push({
    kind: 'password',
    label: 'Password',
    value: password,
    problem: tried ? wrongPassword : null,
    help: enterprise ? ENTERPRISE_HELP : undefined,
    first: !enterprise,
    onChange: setPassword,
  });
  if (!saved) {
    fields.push({
      kind: 'toggle',
      label: 'Connect automatically',
      help: 'Whenever the robot is in its range',
      on: autoconnect,
      onChange: setAutoconnect,
    });
  }
  return {
    title: saved ? `The password of ${ssid}` : `Join ${ssid}`,
    about: network
      ? {
          signal: network.signal,
          text: [SECURITY_LABELS[security], bandOf(network.frequency), `${network.signal}%`].filter(Boolean).join(' · '),
        }
      : null,
    fields,
    risk,
    error,
    busy,
    submitLabel: busy ? 'Connecting…' : saved ? 'Connect' : 'Join',
    submit: () => {
      setTried(true);
      void send();
    },
  };
}

const METHODS: Record<EditableKind, { value: Ipv4Method; label: string }[]> = {
  wifi: [
    { value: 'auto', label: 'Automatic (DHCP)' },
    { value: 'manual', label: 'Manual' },
    { value: 'disabled', label: 'Disabled' },
  ],
  hotspot: [{ value: 'shared', label: 'The robot gives them' }],
  ethernet: [
    { value: 'auto', label: 'Automatic (DHCP)' },
    { value: 'manual', label: 'Manual' },
    { value: 'shared', label: 'Shared: the robot gives them, and its internet' },
    { value: 'disabled', label: 'Disabled' },
  ],
};

// 20 MHz channels most countries allow access points on: not the 5 GHz ones
// radars may claim (DFS)
const CHANNELS = {
  bg: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  a: [36, 40, 44, 48, 149, 153, 157, 161, 165],
};

const CLIENT_SECURITIES: WifiSecurity[] = ['wpa-psk', 'sae', 'wpa-eap', 'open', 'owe', 'wep'];

export function useConnectionForm(
  state: PageState,
  request: ConnectionRequest,
  onClose: () => void,
  self: Self,
): Form {
  const robot = useConnection();
  const editing = request.kind === 'edit' ? request.connection : null;
  const [settings, setSettings] = useState(() => initialSettings(state, request, robot.hostname));
  // As they are typed
  const [addresses, setAddresses] = useState(settings.addresses.join(', '));
  const [dns, setDns] = useState(settings.dns.join(', '));
  const [priority, setPriority] = useState(String(settings.priority));
  const [nameTouched, setNameTouched] = useState(editing !== null);
  const [connect, setConnect] = useState(true);
  const [tried, setTried] = useState(false);
  const { kind } = settings;
  const hotspot = kind === 'hotspot';
  const wireless = kind !== 'ethernet';
  const manual = settings.ipv4 === 'manual';

  const set = (changes: Partial<NetworkSettings>) =>
    setSettings((current) => {
      const next = { ...current, ...changes };
      // The name follows the network's, until typed
      if (!nameTouched && changes.ssid !== undefined && next.ssid) {
        next.name = uniqueName(next.ssid, state.connections.filter((c) => c.uuid !== editing?.uuid));
      }
      return next;
    });

  const problems = settingsProblems(settings, !editing);
  if (
    editing &&
    wireless &&
    settings.security !== (editing.security ?? 'open') &&
    needsPassword(settings.security) &&
    settings.password === null
  ) {
    problems.password = 'The network’s password, for its new security';
  }
  const shown = (field: keyof NetworkSettings) => (tried ? (problems[field] ?? null) : null);

  let done = `Saved ${settings.name}`;
  if (!editing && connect) {
    done = hotspot ? `The access point ${settings.ssid} is on` : `Connected to ${settings.ssid || settings.name}`;
  }
  const { busy, error, risk, send } = useSubmit(state, self, onClose, {
    action: editing
      ? { action: 'modify', uuid: editing.uuid, settings }
      : { action: 'create', settings, connect, device: null },
    problem: Object.keys(problems).length > 0,
    done,
    error: null,
  });

  const device = state.devices.find((d) => d.name === settings.interface);
  const interfaces = interfaceOptions(settings, state, self);
  const interfaceField: FormField = {
    kind: 'choice',
    label: 'Interface',
    value: settings.interface,
    options: interfaces,
    problem: shown('interface'),
    help: hotspot ? undefined : 'Bound to it, the connection is not used by other interfaces: for a sensor’s cable, say',
    onChange: (name) => set({ interface: name }),
  };

  const fields: (FormField | FormField[])[] = [];
  if (hotspot) {
    fields.push(interfaceField);
  }
  if (wireless) {
    fields.push({
      kind: 'text',
      label: 'Network name (SSID)',
      value: settings.ssid,
      problem: shown('ssid'),
      help: hotspot ? 'What phones and laptops list' : undefined,
      first: !editing,
      onChange: (ssid) => set({ ssid }),
    });
    const security: FormField = {
      kind: 'choice',
      label: 'Security',
      value: settings.security,
      options: hotspot
        ? [
            { value: 'wpa-psk', label: 'WPA2 Personal' },
            { value: 'open', label: SECURITY_LABELS.open },
          ]
        : CLIENT_SECURITIES.map((value) => ({ value, label: SECURITY_LABELS[value] })),
      problem: shown('security'),
      onChange: (value) => {
        const next = value as WifiSecurity;
        set({ security: next, password: needsPassword(next) ? (settings.password ?? (editing ? null : '')) : null });
      },
    };
    const identity: FormField = {
      kind: 'text',
      label: 'User name',
      value: settings.identity,
      problem: shown('identity'),
      onChange: (value) => set({ identity: value }),
    };
    fields.push(settings.security === 'wpa-eap' ? [security, identity] : security);
  }
  if (wireless && needsPassword(settings.security)) {
    const kept = editing !== null && settings.password === null;
    let help: string | undefined;
    if (kept) {
      help = 'Unchanged: type a new one to change it';
    } else if (hotspot) {
      help = '8 to 63 characters: give it to who joins, or share the access point’s QR code';
    } else if (settings.security === 'wpa-eap') {
      help = ENTERPRISE_HELP;
    }
    fields.push({
      kind: 'password',
      label: 'Password',
      value: settings.password ?? '',
      placeholder: kept ? 'Unchanged' : undefined,
      problem: shown('password'),
      help,
      shown: hotspot && !editing,
      renew: hotspot ? () => set({ password: randomPassword() }) : undefined,
      onChange: (password) => set({ password: password === '' && editing ? null : password }),
    });
  }
  if (hotspot && settings.security === 'open') {
    fields.push({ kind: 'warning', text: 'Open: anyone in range may join the robot’s network, and reach the dashboard.' });
  }
  if (hotspot) {
    const { band, channel } = settings;
    const channels = band ? CHANNELS[band] : [];
    fields.push([
      {
        kind: 'choice',
        label: 'Band',
        value: band,
        options: [
          { value: '', label: 'Automatic' },
          { value: 'bg', label: '2.4 GHz: farther, every device', disabled: device && !device.band24 },
          { value: 'a', label: '5 GHz: faster', disabled: device && !device.band5 },
        ],
        onChange: (value) => set({ band: value as NetworkSettings['band'], channel: 0 }),
      },
      {
        kind: 'choice',
        label: 'Channel',
        value: String(channel),
        options: [
          { value: '0', label: 'Automatic' },
          ...[...channels, ...(channel !== 0 && !channels.includes(channel) ? [channel] : [])].map((n) => ({
            value: String(n),
            label: String(n),
          })),
        ],
        disabled: !band,
        problem: shown('channel'),
        onChange: (value) => set({ channel: Number(value) }),
      },
    ]);
  }
  if (kind === 'wifi') {
    fields.push({
      kind: 'toggle',
      label: 'Hidden network',
      help: 'It does not show its name: the robot looks for it by name',
      on: settings.hidden,
      onChange: (hidden) => set({ hidden }),
    });
  }
  // With one Wi-Fi interface, "any" is that one
  if (kind === 'ethernet' || (kind === 'wifi' && (interfaces.length > 2 || settings.interface))) {
    fields.push(interfaceField);
  }
  fields.push({
    kind: 'text',
    label: 'Connection name',
    value: settings.name,
    problem: shown('name'),
    help: 'How the robot’s lists name it',
    onChange: (name) => {
      setNameTouched(true);
      set({ name });
    },
  });

  fields.push({ kind: 'heading', text: 'Addresses' });
  if (!hotspot) {
    fields.push({
      kind: 'choice',
      label: 'IPv4',
      value: settings.ipv4,
      options: METHODS[kind],
      problem: shown('ipv4'),
      onChange: (value) => set({ ipv4: value as Ipv4Method }),
    });
  }
  if (manual || settings.ipv4 === 'shared') {
    fields.push({
      kind: 'text',
      label: manual ? 'The robot’s address' : 'The robot’s address on the network it gives',
      value: addresses,
      placeholder: manual ? '192.168.1.20/24' : '10.42.0.1/24',
      numeric: true,
      problem: shown('addresses'),
      help: manual
        ? 'With its network’s size: 192.168.1.20/24. Several: separated by commas'
        : 'Optional: 10.42.0.1/24 if empty. The others get addresses of its network',
      onChange: (text) => {
        setAddresses(text);
        set({ addresses: splitList(text) });
      },
    });
  }
  if (settings.ipv4 !== 'disabled' && !hotspot) {
    const servers: FormField = {
      kind: 'text',
      label: 'DNS servers',
      value: dns,
      placeholder: '1.1.1.1, 8.8.8.8',
      numeric: true,
      problem: shown('dns'),
      help: manual ? 'Optional, separated by commas' : 'Optional: besides the network’s',
      onChange: (text) => {
        setDns(text);
        set({ dns: splitList(text) });
      },
    };
    const gateway: FormField = {
      kind: 'text',
      label: 'Gateway',
      value: settings.gateway,
      placeholder: '192.168.1.1',
      numeric: true,
      problem: shown('gateway'),
      help: 'Optional: the way to other networks',
      onChange: (text) => set({ gateway: text.trim() }),
    };
    fields.push(manual ? [gateway, servers] : servers);
  }

  let when = 'Whenever a cable is plugged in';
  if (hotspot) {
    when = 'When the robot starts: it is then the robot’s network wherever it goes';
  } else if (kind === 'wifi') {
    when = 'Whenever the robot is in its range';
  }
  fields.push(
    { kind: 'heading', text: 'When' },
    {
      kind: 'toggle',
      label: hotspot ? 'Start automatically' : 'Connect automatically',
      help: when,
      on: settings.autoconnect,
      onChange: (autoconnect) => set({ autoconnect }),
    },
  );
  if (settings.autoconnect) {
    fields.push({
      kind: 'text',
      label: 'Priority',
      value: priority,
      numeric: true,
      problem: shown('priority'),
      help: 'Of the connections that connect automatically, the highest first',
      onChange: (text) => {
        setPriority(text);
        set({ priority: Number(text) });
      },
    });
  }
  if (!editing) {
    fields.push({ kind: 'toggle', label: hotspot ? 'Start it now' : 'Connect now', on: connect, onChange: setConnect });
  }

  const connecting = !editing && connect;
  let title: string;
  let submitLabel = 'Save';
  if (editing) {
    title = `Edit ${editing.name}`;
  } else if (hotspot) {
    title = 'New access point';
  } else {
    title = kind === 'ethernet' ? 'New wired connection' : 'Join a hidden network';
  }
  if (busy) {
    submitLabel = connecting ? 'Connecting…' : 'Saving…';
  } else if (connecting) {
    submitLabel = hotspot ? 'Start' : kind === 'wifi' ? 'Join' : 'Connect';
  }
  return {
    title,
    about: null,
    fields,
    risk,
    error,
    busy,
    submitLabel,
    submit: () => {
      setTried(true);
      void send();
    },
  };
}

// Its name and password, read from the robot
export function useShare(connection: NetworkConnection): { network: SharedNetwork | null; error: string | null } {
  const robot = useConnection();
  const [network, setNetwork] = useState<SharedNetwork | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    robot.networkAction({ action: 'secrets', uuid: connection.uuid }).then(
      (secrets) => current && setNetwork(sharedNetwork(connection, secrets)),
      (e: unknown) => current && setError(errorMessage(e)),
    );
    return () => {
      current = false;
    };
    // connection: another object at every update
  }, [robot, connection.uuid]);
  return { network, error };
}
