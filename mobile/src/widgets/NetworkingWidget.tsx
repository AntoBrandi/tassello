// The page's Networking (src/client/widgets/networking), drawn natively: a
// network's details are in a sheet, with what is done with it

import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { NetworkConnection, NetworkDevice } from '../../../src/shared/networking.ts';
import { HotspotIcon, LockIcon, PlusIcon, RefreshIcon, WifiIcon, WifiOffIcon } from '../../../src/client/icons.tsx';
import { detailsOf } from '../../../src/client/widgets/networking/details.ts';
import { kindIcon } from '../../../src/client/widgets/networking/icons.ts';
import { deviceKind, savedGroups, type PageState } from '../../../src/client/widgets/networking/model.ts';
import {
  networking,
  useNetworking,
  type NetworkingConfig,
  type Networks,
} from '../../../src/client/widgets/networking/networking.ts';
import { connectionRow, deviceRow, networkRow, wifiSection, type Row } from '../../../src/client/widgets/networking/rows.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Item, Menu, SearchField, Tabs } from '../fields.tsx';
import { useDialogs } from '../panels/dialogs.tsx';
import { Message } from '../panels/Reached.tsx';
import { Button, Dot, IconButton, Scroll, Tag, toneColor, Toolbar, Words } from '../parts.tsx';
import { Icon, type PageIcon } from '../svg.tsx';
import { useTheme } from '../theme.ts';
import { DetailsSheet, NetworkSheet } from './networking/NetworkSheets.tsx';
import { NetworkIcon, TONES } from './networking/parts.tsx';

// With more of them, one is looked for by name
const MANY = 8;

interface ViewProps {
  networks: Networks;
  state: PageState;
}

function NetRow({ row, networks, signal = null, icon = null }: { row: Row; networks: Networks; signal?: number | null; icon?: PageIcon | null }) {
  const theme = useTheme();
  const { action } = row;
  const { actions } = networks;
  const tone = row.tone === '' ? 'muted' : TONES[row.tone];
  return (
    <View style={[styles.row, { borderColor: theme.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${row.name}: ${row.sub}`}
        style={({ pressed }) => [styles.rowMain, { opacity: pressed ? 0.6 : 1 }]}
        onPress={() => networks.select(row.selection)}
      >
        <NetworkIcon signal={signal} icon={icon} size={20} color={toneColor(theme, tone)} />
        <View style={styles.fills}>
          <View style={styles.title}>
            <Words size={14.5} lines={1} style={styles.name}>
              {row.name}
            </Words>
            {row.locked && <Icon of={LockIcon} size={12} color={theme.textMuted} />}
            {row.via && <Tag text="this phone" tone="accent" title="This phone reaches the robot through it" />}
            {row.bound !== '' && <Tag text={row.bound} />}
            {row.detail !== '' && (
              <Words size={12} tone="muted" lines={1} style={styles.name}>
                {row.detail}
              </Words>
            )}
          </View>
          <Words size={12} lines={2} tone={tone}>
            {row.sub}
          </Words>
        </View>
      </Pressable>
      {action && !actions.readOnly && (
        <Button
          label={action.busy ? '…' : action.label}
          title={`${action.label} ${row.name}`}
          kind={action.primary ? 'primary' : 'plain'}
          disabled={action.busy || actions.blocked !== null}
          onPress={() => action.run(actions)}
        />
      )}
    </View>
  );
}

function ConnectionRow({ connection, networks, state }: ViewProps & { connection: NetworkConnection }) {
  return <NetRow row={connectionRow(connection, state, networks.now)} networks={networks} icon={kindIcon(connection.kind)} />;
}

function Heading({ text, detail }: { text: string; detail?: string }) {
  return (
    <View style={styles.heading}>
      <Words bold>{text}</Words>
      {detail && (
        <Words size={12} tone="muted" lines={1} style={styles.name}>
          {detail}
        </Words>
      )}
    </View>
  );
}

function WifiDevice({ device, many, ...props }: ViewProps & { device: NetworkDevice; many: boolean }) {
  const theme = useTheme();
  const { networks, state } = props;
  const { actions } = networks;
  const section = wifiSection(state, device, networks.text);
  const disabled = actions.blocked !== null;
  return (
    <View>
      {many && <Heading text={device.name} detail={device.product || device.vendor} />}
      {section.first && <ConnectionRow {...props} connection={section.first} />}
      {section.networks.map((row) => (
        <NetRow key={row.network.ssid} row={networkRow(row, device, state, networks.now)} networks={networks} signal={row.network.signal} />
      ))}
      {section.empty && (
        <Words tone="muted" style={styles.note}>
          {section.empty}
        </Words>
      )}
      {section.hotspots.map((connection) => (
        <ConnectionRow key={connection.uuid} {...props} connection={connection} />
      ))}
      {!networks.text.trim() && !actions.readOnly && (
        <>
          <Item
            label="Join a hidden network…"
            icon={<Icon of={PlusIcon} size={18} color={theme.textMuted} />}
            disabled={disabled}
            onPress={() => actions.create('wifi', device.name)}
          />
          {device.accessPoint && (
            <Item
              label="New access point…"
              icon={<Icon of={HotspotIcon} size={18} color={theme.textMuted} />}
              disabled={disabled}
              onPress={() => actions.create('hotspot', device.name)}
            />
          )}
        </>
      )}
    </View>
  );
}

function WifiView(props: ViewProps) {
  const { networks, state } = props;
  const { actions } = networks;
  const wifi = networks.devices.filter((device) => device.type === 'wifi');
  if (!state.wifi) {
    return (
      <View style={styles.off}>
        <Message text={state.wifiHardware ? 'Wi-Fi is off' : 'Wi-Fi is off by its hardware switch'} />
        {state.wifiHardware && !actions.readOnly && (
          <Button label="Turn Wi-Fi on" kind="primary" disabled={actions.blocked !== null} onPress={() => actions.setWifi(true)} />
        )}
      </View>
    );
  }
  if (wifi.length === 0) {
    return <Message text="No Wi-Fi interface" />;
  }
  return wifi.map((device) => <WifiDevice key={device.name} {...props} device={device} many={wifi.length > 1} />);
}

function SavedView(props: ViewProps) {
  const theme = useTheme();
  const { networks, state } = props;
  const { actions } = networks;
  const text = networks.text.trim();
  const groups = savedGroups(state.connections, networks.devices, text, networks.all);
  return (
    <>
      {groups.length === 0 && <Message text={text ? `No connection matches “${text}”` : 'No connection saved'} />}
      {groups.map((group) => (
        <View key={group.kind}>
          <Heading text={group.title} detail={String(group.connections.length)} />
          {group.connections.map((connection) => (
            <ConnectionRow key={connection.uuid} {...props} connection={connection} />
          ))}
        </View>
      ))}
      {!text && !actions.readOnly && (
        <Item
          label="New wired connection…"
          icon={<Icon of={PlusIcon} size={18} color={theme.textMuted} />}
          disabled={actions.blocked !== null}
          onPress={() => actions.create('ethernet', null)}
        />
      )}
    </>
  );
}

function DevicesView({ networks, state }: ViewProps) {
  if (networks.devices.length === 0) {
    return <Message text="No interface" />;
  }
  return networks.devices.map((device) => (
    <NetRow key={device.name} row={deviceRow(device, state)} networks={networks} icon={kindIcon(deviceKind(device))} />
  ));
}

function NetworkingWidget({ config }: WidgetProps<NetworkingConfig>) {
  const theme = useTheme();
  const dialogs = useDialogs();
  const networks = useNetworking(
    config,
    ({ risk, message, ...question }) =>
      dialogs.confirm({ ...question, message: [message, risk].filter(Boolean).join('\n\n') }),
    'phone',
  );
  const [adding, setAdding] = useState(false);
  const { state, view, actions, selection, counts, line, switchBlocked } = networks;
  if (!state || !line) {
    return <Message text="Reading the networks…" />;
  }
  const shown = selection && detailsOf(selection, state, actions, networks.now);
  const View_ = view === 'wifi' ? WifiView : view === 'saved' ? SavedView : DevicesView;
  return (
    <View style={styles.fills}>
      <Toolbar style={styles.tools}>
        <Tabs
          value={view}
          options={networks.views.map((choice) => ({ value: choice.view, label: choice.label }))}
          style={styles.views}
          onChange={networks.setView}
        />
        {view === 'wifi' && (
          <IconButton
            icon={RefreshIcon}
            label={state.scanning ? 'Looking for networks…' : 'Look for networks again'}
            disabled={!state.wifi || state.scanning || state.error !== null}
            onPress={networks.rescan}
          />
        )}
        {networks.hasWifi && !actions.readOnly && (
          <IconButton
            icon={state.wifi ? WifiIcon : WifiOffIcon}
            label={state.wifi ? 'Turn Wi-Fi off' : 'Turn Wi-Fi on'}
            tone={state.wifi ? 'accent' : 'muted'}
            disabled={switchBlocked !== null || state.error !== null}
            onPress={() => actions.setWifi(!state.wifi)}
          />
        )}
        {!actions.readOnly && (
          <IconButton
            icon={PlusIcon}
            label="New connection"
            disabled={actions.blocked !== null || state.error !== null}
            onPress={() => setAdding(true)}
          />
        )}
      </Toolbar>
      {networks.banner && (
        <Words size={12} tone="warning" style={[styles.banner, { backgroundColor: theme.levelsSoft.warn }]}>
          {networks.banner}
        </Words>
      )}
      {state.error ? (
        <View style={styles.fills}>
          <Message text={state.error} error />
        </View>
      ) : (
        <Scroll style={styles.fills}>
          {view !== 'devices' && (counts[view] > MANY || networks.text !== '') && (
            <SearchField value={networks.text} placeholder="Filter by name…" onChange={networks.setText} style={styles.filter} />
          )}
          <View_ networks={networks} state={state} />
        </Scroll>
      )}
      <View style={[styles.status, { borderColor: theme.border }]}>
        <Dot tone={TONES[line.tone]} />
        <Words size={12} lines={2} tone={line.tone === 'failed' ? 'danger' : 'muted'} style={styles.fills}>
          {line.text}
        </Words>
      </View>
      {shown && <DetailsSheet details={shown} onClose={() => networks.select(null)} />}
      {networks.dialog && <NetworkSheet request={networks.dialog} state={state} onClose={() => networks.setDialog(null)} />}
      <Menu title="New connection" open={adding} items={networks.additions} onClose={() => setAdding(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  // The views scroll before the tools go under them
  tools: { flexWrap: 'nowrap' },
  views: { flexGrow: 1, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 8, borderBottomWidth: StyleSheet.hairlineWidth },
  rowMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  title: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1 },
  heading: { flexDirection: 'row', alignItems: 'baseline', gap: 8, paddingHorizontal: 12, paddingTop: 14, paddingBottom: 4 },
  note: { paddingHorizontal: 12, paddingVertical: 10 },
  off: { alignItems: 'center', gap: 4, paddingVertical: 24 },
  banner: { paddingHorizontal: 12, paddingVertical: 7 },
  filter: { margin: 8 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6, borderTopWidth: 1 },
});

export const networkingWidget = defineWidget<NetworkingConfig>({ ...networking, component: NetworkingWidget });
