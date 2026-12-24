// The Networking widget's views: the Wi-Fi networks in range of each Wi-Fi
// interface (and the robot's access points), the connections saved, by
// kind, and the interfaces. A row clicked shows its details.

import type { ReactNode } from 'react';

import type { NetworkConnection, NetworkDevice } from '../../../shared/networking.ts';
import { HotspotIcon, LockIcon, PlusIcon, WifiOffIcon } from '../../icons.tsx';
import { kindIcon } from './icons.ts';
import { deviceKind, isSelected, savedGroups, type PageState, type Selection } from './model.ts';
import type { Networks } from './networking.ts';
import { Dot, SignalIcon } from './parts.tsx';
import { connectionRow, deviceRow, networkRow, wifiSection, type Actions, type Row, type RowAction } from './rows.ts';

interface ViewProps {
  networks: Networks;
  state: PageState;
  onSelect: (selection: Selection) => void;
}

function ActionButton({ action, actions }: { action: RowAction; actions: Actions }) {
  if (actions.readOnly) {
    return null;
  }
  return (
    <button
      type="button"
      className={`net-action${action.primary ? ' primary' : ''}`}
      disabled={action.busy || actions.blocked !== null}
      title={actions.blocked ?? undefined}
      onClick={() => action.run(actions)}
    >
      {action.busy ? '…' : action.label}
    </button>
  );
}

function NetRow({ row, icon, networks, onSelect }: ViewProps & { row: Row; icon: ReactNode }) {
  const selected = isSelected(networks.selection, row.selection);
  return (
    <li className={`net-row${selected ? ' selected' : ''}`}>
      <button type="button" className="net-row-main" aria-pressed={selected} onClick={() => onSelect(row.selection)}>
        <span className={`net-row-icon ${row.tone}`}>{icon}</span>
        <span className="net-row-text">
          <span className="net-row-name">
            <span className="net-row-label" title={row.name}>
              {row.name}
            </span>
            {row.locked && <LockIcon className="net-lock" width={12} height={12} />}
            {row.via && (
              <span className="net-tag accent" title="This page reaches the robot through it">
                this page
              </span>
            )}
            {row.bound && <span className="net-tag">{row.bound}</span>}
            {row.detail && <span className="net-row-detail">{row.detail}</span>}
          </span>
          <span className={`net-row-sub ${row.tone}`} title={row.sub}>
            {(row.tone === 'busy' || row.tone === 'failed') && <Dot tone={row.tone} />}
            <span className="net-row-sub-text">{row.sub}</span>
          </span>
        </span>
      </button>
      {row.action && (
        <div className="net-row-actions">
          <ActionButton action={row.action} actions={networks.actions} />
        </div>
      )}
    </li>
  );
}

function ConnectionRow({ connection, ...props }: ViewProps & { connection: NetworkConnection }) {
  const Icon = kindIcon(connection.kind);
  return <NetRow {...props} row={connectionRow(connection, props.state, props.networks.now)} icon={<Icon width={18} height={18} />} />;
}

function AddRow({ icon, label, disabled, onClick }: { icon: ReactNode; label: string; disabled: string | null; onClick: () => void }) {
  return (
    <li className="net-row">
      <button type="button" className="net-row-main net-add" disabled={disabled !== null} title={disabled ?? undefined} onClick={onClick}>
        <span className="net-row-icon">{icon}</span>
        <span className="net-row-label">{label}</span>
      </button>
    </li>
  );
}

function WifiDevice({ device, many, ...props }: ViewProps & { device: NetworkDevice; many: boolean }) {
  const { state, networks } = props;
  const { actions } = networks;
  const section = wifiSection(state, device, networks.text);
  return (
    <section className="net-section" aria-label={`Wi-Fi of ${device.name}`}>
      {many && (
        <h3 className="net-heading">
          {device.name}
          {(device.product || device.vendor) && <span className="net-heading-detail">{device.product || device.vendor}</span>}
        </h3>
      )}
      <ul className="net-list">
        {section.first && <ConnectionRow {...props} connection={section.first} />}
        {section.networks.map((row) => (
          <NetRow
            key={row.network.ssid}
            {...props}
            row={networkRow(row, device, state, networks.now)}
            icon={<SignalIcon signal={row.network.signal} />}
          />
        ))}
      </ul>
      {section.empty && <p className="net-note">{section.empty}</p>}
      {!networks.text.trim() && (
        <ul className="net-list net-extra">
          {section.hotspots.map((connection) => (
            <ConnectionRow key={connection.uuid} {...props} connection={connection} />
          ))}
          {!actions.readOnly && (
            <>
              <AddRow
                icon={<PlusIcon width={16} height={16} />}
                label="Join a hidden network…"
                disabled={actions.blocked}
                onClick={() => actions.create('wifi', device.name)}
              />
              {device.accessPoint && (
                <AddRow
                  icon={<HotspotIcon width={16} height={16} />}
                  label="New access point…"
                  disabled={actions.blocked}
                  onClick={() => actions.create('hotspot', device.name)}
                />
              )}
            </>
          )}
        </ul>
      )}
    </section>
  );
}

export function WifiView(props: ViewProps) {
  const { state, networks } = props;
  const { actions } = networks;
  const wifi = networks.devices.filter((device) => device.type === 'wifi');
  if (!state.wifi) {
    return (
      <div className="net-empty">
        <WifiOffIcon width={28} height={28} />
        <p>{state.wifiHardware ? 'Wi-Fi is off' : 'Wi-Fi is off by its hardware switch'}</p>
        {state.wifiHardware && !actions.readOnly && (
          <button
            type="button"
            className="button primary"
            disabled={actions.blocked !== null}
            title={actions.blocked ?? undefined}
            onClick={() => actions.setWifi(true)}
          >
            Turn Wi-Fi on
          </button>
        )}
      </div>
    );
  }
  if (wifi.length === 0) {
    return (
      <div className="net-empty">
        <WifiOffIcon width={28} height={28} />
        <p>No Wi-Fi interface</p>
      </div>
    );
  }
  return (
    <div className="net-scroll">
      {wifi.map((device) => (
        <WifiDevice key={device.name} {...props} device={device} many={wifi.length > 1} />
      ))}
    </div>
  );
}

export function SavedView(props: ViewProps) {
  const { state, networks } = props;
  const { actions } = networks;
  const text = networks.text.trim();
  const groups = savedGroups(state.connections, networks.devices, text, networks.all);
  return (
    <div className="net-scroll">
      {groups.length === 0 && <p className="net-note">{text ? `No connection matches “${text}”` : 'No connection saved'}</p>}
      {groups.map((group) => (
        <section key={group.kind} className="net-section" aria-label={group.title}>
          <h3 className="net-heading">
            {group.title}
            <span className="net-heading-detail">{group.connections.length}</span>
          </h3>
          <ul className="net-list">
            {group.connections.map((connection) => (
              <ConnectionRow key={connection.uuid} {...props} connection={connection} />
            ))}
          </ul>
        </section>
      ))}
      {!text && !actions.readOnly && (
        <ul className="net-list net-extra">
          <AddRow
            icon={<PlusIcon width={16} height={16} />}
            label="New wired connection…"
            disabled={actions.blocked}
            onClick={() => actions.create('ethernet', null)}
          />
        </ul>
      )}
    </div>
  );
}

export function DevicesView(props: ViewProps) {
  const { state, networks } = props;
  if (networks.devices.length === 0) {
    return <p className="net-note">No interface</p>;
  }
  return (
    <div className="net-scroll">
      <ul className="net-list">
        {networks.devices.map((device) => {
          const Icon = kindIcon(deviceKind(device));
          return <NetRow key={device.name} {...props} row={deviceRow(device, state)} icon={<Icon width={18} height={18} />} />;
        })}
      </ul>
    </div>
  );
}
