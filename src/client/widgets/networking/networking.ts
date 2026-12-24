// The robot's networks, as NetworkManager has them, as a phone's settings
// show them: the Wi-Fi networks in range, joined with their password; the
// connections saved, connected to and disconnected from, edited (their
// addresses: DHCP or static), forgotten; the robot as an access point, its
// network shared by a QR code; and the interfaces, their addresses and how
// they are doing. A widget can be for some interfaces only (wlan0, eth*).
//
// The server follows NetworkManager for every page (see
// src/server/networking.ts), and says through which interface each page
// reaches the robot: the widget warns before a change that would cut it off.

import { useEffect, useMemo, useState } from 'react';

import { needsPassword, WRONG_PASSWORD, type NetworkConnection, type NetworkRequest } from '../../../shared/networking.ts';
import { BookmarkIcon, NetworkIcon, WifiIcon } from '../../icons.tsx';
import type { MenuItem } from '../../menu.ts';
import { notify } from '../../notifications.tsx';
import { useConnection, useNetwork, useServerNow } from '../../target.tsx';
import { errorMessage } from '../file_manager/folders.ts';
import type { WidgetBase } from '../types.ts';
import { act, type ChangeRequest } from './forms.ts';
import {
  changeBlocked,
  cutsOff,
  interfaceFilter,
  isSelected,
  joinSettings,
  savedGroups,
  shownDevices,
  summary,
  type PageState,
  type Selection,
  type Self,
  type View,
} from './model.ts';
import type { Actions } from './rows.ts';
import type { DialogRequest } from './settings.ts';

export interface NetworkingConfig {
  view: View;
  interfaces: string;
  allInterfaces: boolean;
  confirm: boolean;
  readOnly: boolean;
}

export const VIEWS: { view: View; label: string; title: string; Icon: typeof WifiIcon }[] = [
  { view: 'wifi', label: 'Wi-Fi', title: 'The Wi-Fi networks in range', Icon: WifiIcon },
  { view: 'saved', label: 'Saved', title: 'The connections saved', Icon: BookmarkIcon },
  { view: 'devices', label: 'Interfaces', title: 'The interfaces, their addresses', Icon: NetworkIcon },
];

export interface NetworkQuestion {
  title: string;
  message: string;
  // Why it may cut the page off from the robot
  risk: string | null;
  confirmLabel: string;
  danger: boolean;
}

function nameOf(connection: NetworkConnection): string {
  return connection.kind === 'wifi' && connection.ssid ? connection.ssid : connection.name;
}

// ask: resolves with whether to go on
export function useNetworking(
  config: NetworkingConfig,
  ask: (question: NetworkQuestion) => Promise<boolean>,
  self: Self,
) {
  const robot = useConnection();
  const state: PageState | null = useNetwork();
  const [view, setView] = useState<View>(config.view);
  const [text, setText] = useState('');
  const [selection, setSelection] = useState<Selection | null>(null);
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const now = useServerNow(5000);

  useEffect(() => setView(config.view), [config.view]);

  const filter = useMemo(() => interfaceFilter(config.interfaces), [config.interfaces]);
  const devices = useMemo(
    () => (state ? shownDevices(state.devices, filter, config.allInterfaces) : []),
    [state, filter, config.allInterfaces],
  );
  const wifi = devices.filter((device) => device.type === 'wifi');
  const hasWifi = wifi.length > 0;
  const blocked = state ? changeBlocked(state, config.readOnly) : null;

  // Asks first if the change cuts the page off, and always if question.always,
  // then does it; resolves with its error, null if none or not done
  const change = async (
    request: ChangeRequest,
    question: { title: string; confirmLabel: string; message?: string; danger?: boolean; always: boolean },
    done: string | null,
    // It is being done
    begun?: () => void,
  ): Promise<string | null> => {
    const risk = state ? cutsOff(state, request, self) : null;
    if (risk || question.always) {
      const { title, message = '', confirmLabel, danger = false } = question;
      if (!(await ask({ title, message, risk, confirmLabel, danger: risk !== null || danger }))) {
        return null;
      }
    }
    begun?.();
    return act(robot, request, done, risk !== null, self).then(
      () => null,
      (e: unknown) => errorMessage(e),
    );
  };

  const actions: Actions = {
    blocked,
    readOnly: config.readOnly,
    connect: async (connection, device) => {
      const hotspot = connection.kind === 'hotspot';
      const name = nameOf(connection);
      const error = await change(
        { action: 'connect', uuid: connection.uuid, device, password: null },
        {
          title: hotspot ? `Start ${connection.name}?` : `Switch to ${name}?`,
          confirmLabel: hotspot ? 'Start' : 'Switch',
          always: false,
        },
        hotspot ? `The access point ${name} is on` : `Connected to ${name}`,
      );
      // A password changed meanwhile, or mistyped when saved
      if (error === WRONG_PASSWORD && connection.security && needsPassword(connection.security)) {
        setDialog({ kind: 'password', connection, device, error });
      } else if (error) {
        notify(`Could not ${hotspot ? 'start' : 'connect to'} ${name}: ${error}`, 'error');
      }
    },
    disconnect: async (connection) => {
      const hotspot = connection.kind === 'hotspot';
      let message = 'It stays saved.';
      if (hotspot) {
        message = 'Whoever joined the robot’s network loses it.';
      } else if (connection.autoconnect) {
        message = 'It does not connect by itself again until asked, or until the robot restarts.';
      }
      const error = await change(
        { action: 'disconnect', uuid: connection.uuid },
        {
          title: hotspot ? `Stop ${connection.name}?` : `Disconnect from ${nameOf(connection)}?`,
          message,
          confirmLabel: hotspot ? 'Stop' : 'Disconnect',
          danger: true,
          always: config.confirm,
        },
        null,
      );
      if (error) {
        notify(`Could not ${hotspot ? 'stop' : 'disconnect from'} ${nameOf(connection)}: ${error}`, 'error');
      }
    },
    forget: async (connection) => {
      const error = await change(
        { action: 'delete', uuid: connection.uuid },
        {
          title: `Forget ${connection.name}?`,
          message:
            connection.kind === 'wifi'
              ? 'Its password is deleted with it: joining the network again asks for it.'
              : 'Its settings are deleted with it.',
          confirmLabel: 'Forget',
          danger: true,
          always: true,
        },
        `Forgot ${connection.name}`,
        () => setSelection((current) => (isSelected(current, { type: 'connection', uuid: connection.uuid }) ? null : current)),
      );
      if (error) {
        notify(`Could not forget ${connection.name}: ${error}`, 'error');
      }
    },
    join: async (network) => {
      if (needsPassword(network.security)) {
        setDialog({ kind: 'join', network });
        return;
      }
      const error = await change(
        {
          action: 'create',
          settings: joinSettings(network, null, '', true, false, state?.connections ?? []),
          connect: true,
          device: network.device,
        },
        {
          title: `Join ${network.ssid}?`,
          message:
            network.security === 'open'
              ? 'It is open: others on it may see what the robot sends.'
              : 'It is open, its traffic encrypted (OWE).',
          confirmLabel: 'Join',
          always: network.security === 'open',
        },
        `Connected to ${network.ssid}`,
      );
      if (error) {
        notify(`Could not join ${network.ssid}: ${error}`, 'error');
      }
    },
    create: (kind, device) => setDialog({ kind: 'create', settings: kind, device }),
    edit: (connection) => setDialog({ kind: 'edit', connection }),
    share: (connection) => setDialog({ kind: 'share', connection }),
    setWifi: async (enabled) => {
      const error = await change(
        { action: 'wifi', enabled },
        {
          title: enabled ? 'Turn Wi-Fi on?' : 'Turn Wi-Fi off?',
          message: enabled ? '' : 'Every Wi-Fi interface disconnects, access points stop.',
          confirmLabel: enabled ? 'Turn on' : 'Turn off',
          danger: !enabled,
          always: !enabled && config.confirm,
        },
        null,
      );
      if (error) {
        notify(`Could not turn Wi-Fi ${enabled ? 'on' : 'off'}: ${error}`, 'error');
      }
    },
  };

  const rescan = () => {
    const request: NetworkRequest = { action: 'rescan', device: null };
    robot.networkAction(request).catch((e: unknown) => notify(`Could not scan: ${errorMessage(e)}`, 'error'));
  };

  // What is selected may go: a network out of range, a connection forgotten
  useEffect(() => {
    if (!state || !selection) {
      return;
    }
    let known: boolean;
    if (selection.type === 'network') {
      known = state.networks.some((n) => n.device === selection.device && n.ssid === selection.ssid);
    } else if (selection.type === 'connection') {
      known = state.connections.some((c) => c.uuid === selection.uuid);
    } else {
      known = state.devices.some((d) => d.name === selection.name);
    }
    if (!known) {
      setSelection(null);
    }
  }, [state, selection]);

  const counts: Record<View, number> = {
    wifi: state?.networks.filter((n) => wifi.some((d) => d.name === n.device)).length ?? 0,
    saved: savedGroups(state?.connections ?? [], devices, '', config.allInterfaces).reduce(
      (sum, group) => sum + group.connections.length,
      0,
    ),
    devices: devices.length,
  };
  // New connections
  const wifiBlocked = blocked !== null || !state?.wifi;
  const additions: MenuItem[] = [
    {
      label: 'Join a hidden network…',
      disabled: wifiBlocked || !hasWifi,
      run: () => actions.create('wifi', null),
    },
    {
      label: 'New access point…',
      disabled: wifiBlocked || !wifi.some((d) => d.accessPoint),
      run: () => actions.create('hotspot', null),
    },
    {
      label: 'New wired connection…',
      disabled: blocked !== null,
      run: () => actions.create('ethernet', null),
    },
  ];

  return {
    state,
    devices,
    hasWifi,
    all: config.allInterfaces,
    // Without a Wi-Fi interface, there are no networks to see
    view: view === 'wifi' && !hasWifi && devices.length > 0 ? ('saved' as const) : view,
    views: VIEWS.filter((choice) => choice.view !== 'wifi' || hasWifi),
    setView: (next: View) => {
      setView(next);
      setSelection(null);
    },
    counts,
    text,
    setText,
    selection,
    select: setSelection,
    dialog,
    setDialog,
    actions,
    additions,
    rescan,
    now,
    line: state ? summary(state, now, self) : null,
    // The networks are not the page's, or not the server's user's, to change
    banner: !config.readOnly && !state?.error ? blocked : null,
    // Why Wi-Fi is not turned on and off
    switchBlocked: state && !state.wifiHardware ? 'Wi-Fi is off by its hardware switch' : blocked,
  };
}

export type Networks = ReturnType<typeof useNetworking>;

export const networking: WidgetBase<NetworkingConfig> = {
  type: 'networking',
  name: 'Networking',
  description: 'The robot’s networks: join Wi-Fi networks, switch between those saved, set addresses, make it an access point.',
  icon: NetworkIcon,
  defaultSize: { w: 6, h: 7 },
  minSize: { w: 3, h: 3 },
  roomy: true,
  properties: [
    {
      key: 'view',
      label: 'View',
      kind: 'select',
      default: 'wifi',
      options: [
        { value: 'wifi', label: 'Wi-Fi networks in range' },
        { value: 'saved', label: 'Saved connections' },
        { value: 'devices', label: 'Interfaces' },
      ],
      help: 'When the panel opens: its toolbar changes it',
    },
    {
      key: 'interfaces',
      label: 'Interfaces',
      kind: 'string',
      default: '',
      placeholder: 'wlan0, eth*',
      help: 'Only these, and their connections: names or globs (*), separated by commas. All if empty',
    },
    {
      key: 'allInterfaces',
      label: 'Show every interface',
      kind: 'boolean',
      default: false,
      help: 'Also those other programs configure (docker’s bridges, VPN clients’ tunnels), the loopback, Wi-Fi P2P',
    },
    {
      key: 'confirm',
      label: 'Ask before disconnecting',
      kind: 'boolean',
      default: true,
      help: 'And before turning Wi-Fi off. A change that would cut this page off from the robot is always asked about',
    },
    {
      key: 'readOnly',
      label: 'Read-only',
      kind: 'boolean',
      default: false,
      help: 'The networks are shown, not changed: e.g. on a panel for operators',
    },
  ],
};
