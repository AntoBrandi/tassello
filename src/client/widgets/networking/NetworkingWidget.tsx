// See networking.ts

import { useEffect, useRef, useState, type MouseEvent } from 'react';

import { useDialogs } from '../../dialogs.tsx';
import { PlusIcon, RefreshIcon, SearchIcon, WifiIcon, WifiOffIcon } from '../../icons.tsx';
import { ContextMenu } from '../file_manager/parts.tsx';
import { defineWidget, type WidgetProps } from '../types.ts';
import { detailsOf } from './details.ts';
import { isSelected, type Selection } from './model.ts';
import { NetworkDialog } from './NetworkDialogs.tsx';
import { Details } from './NetworkDetails.tsx';
import { DevicesView, SavedView, WifiView } from './NetworkViews.tsx';
import { networking, useNetworking, type NetworkingConfig } from './networking.ts';
import { Dot } from './parts.tsx';

// Wider than this, the details are beside the list, else under it
const DETAILS_BESIDE_PX = 620;
// Shorter than this, the details take the place of the list
const SHORT_PX = 300;

function NetworkingWidget({ config }: WidgetProps<NetworkingConfig>) {
  const dialogs = useDialogs();
  const networks = useNetworking(
    config,
    ({ risk, message, ...question }) =>
      dialogs.confirm({
        ...question,
        message: (
          <>
            {message}
            {risk && <p className="net-warning">{risk}</p>}
          </>
        ),
      }),
    'page',
  );
  const { state, view, actions, selection, select, switchBlocked } = networks;
  const { blocked } = actions;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const rootRef = useRef<HTMLDivElement>(null);

  // Measured once shown: the first update makes it
  const ready = state !== null;
  useEffect(() => {
    const root = rootRef.current;
    if (!root) {
      return;
    }
    const observer = new ResizeObserver(([entry]) =>
      setSize({ width: entry.contentRect.width, height: entry.contentRect.height }),
    );
    observer.observe(root);
    return () => observer.disconnect();
  }, [ready]);

  if (!state) {
    return <div className="widget-message">Reading the networks…</div>;
  }

  const openAdd = (event: MouseEvent<HTMLButtonElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    setMenu({ x: Math.max(4, box.right - 200), y: box.bottom + 4 });
  };
  const props = {
    networks,
    state,
    onSelect: (wanted: Selection) => select((current) => (isSelected(current, wanted) ? null : wanted)),
  };
  const line = networks.line!;
  const { width, height } = size;
  const beside = width >= DETAILS_BESIDE_PX;
  const shown = selection && detailsOf(selection, state, actions, networks.now);

  let content;
  if (state.error) {
    content = <p className="net-note error">{state.error}</p>;
  } else if (view === 'wifi') {
    content = <WifiView {...props} />;
  } else if (view === 'saved') {
    content = <SavedView {...props} />;
  } else {
    content = <DevicesView {...props} />;
  }

  return (
    <div
      ref={rootRef}
      className={`net${shown && !beside && height > 0 && height < SHORT_PX ? ' cramped' : ''}`}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && selection) {
          select(null);
        }
      }}
    >
      <div className="net-toolbar" role="toolbar" aria-label="Networking">
        <div className="net-views" role="group" aria-label="View">
          {networks.views.map(({ view: v, label, title, Icon }) => (
            <button
              key={v}
              type="button"
              className="net-view"
              aria-pressed={view === v}
              title={title}
              onClick={() => networks.setView(v)}
            >
              <Icon width={14} height={14} />
              <span className="net-view-name">{label}</span>
              <span className="net-view-count">{networks.counts[v]}</span>
            </button>
          ))}
        </div>
        {view !== 'devices' && (
          <label className="net-search" title="Only those whose name contains">
            <SearchIcon width={14} height={14} />
            <input
              type="search"
              value={networks.text}
              placeholder="Filter…"
              aria-label="Only those whose name contains"
              spellCheck={false}
              onChange={(e) => networks.setText(e.target.value)}
            />
          </label>
        )}
        <div className="net-tools">
          {view === 'wifi' && (
            <button
              type="button"
              className={`overlay-button${state.scanning ? ' net-spinning' : ''}`}
              title={state.scanning ? 'Looking for networks…' : 'Look for networks again'}
              aria-label="Look for networks again"
              disabled={!state.wifi || state.scanning || state.error !== null}
              onClick={networks.rescan}
            >
              <RefreshIcon width={17} height={17} />
            </button>
          )}
          {networks.hasWifi && !actions.readOnly && (
            <button
              type="button"
              className="overlay-button"
              aria-pressed={state.wifi}
              title={switchBlocked ?? (state.wifi ? 'Wi-Fi is on: turn it off' : 'Wi-Fi is off: turn it on')}
              aria-label={state.wifi ? 'Turn Wi-Fi off' : 'Turn Wi-Fi on'}
              disabled={switchBlocked !== null || state.error !== null}
              onClick={() => actions.setWifi(!state.wifi)}
            >
              {state.wifi ? <WifiIcon width={17} height={17} /> : <WifiOffIcon width={17} height={17} />}
            </button>
          )}
          {!actions.readOnly && (
            <>
              <span className="overlay-separator" />
              <button
                type="button"
                className="overlay-button"
                title={blocked ?? 'A new connection: a hidden network, an access point, a cable’s'}
                aria-label="New connection"
                aria-haspopup="menu"
                disabled={blocked !== null || state.error !== null}
                onClick={openAdd}
              >
                <PlusIcon width={17} height={17} />
              </button>
            </>
          )}
        </div>
      </div>
      {networks.banner && (
        <p className="net-banner" role="note">
          {networks.banner}
        </p>
      )}
      <div className={`net-body${beside ? ' beside' : ''}`}>
        <div className="net-main">{content}</div>
        {shown && <Details details={shown} onClose={() => select(null)} />}
      </div>
      <div className={`net-status ${line.tone}`} title={line.text}>
        <Dot tone={line.tone} />
        <span className="net-status-text">{line.text}</span>
      </div>
      {networks.dialog && (
        <NetworkDialog request={networks.dialog} state={state} onClose={() => networks.setDialog(null)} />
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={networks.additions} onClose={() => setMenu(null)} />}
    </div>
  );
}

export const networkingWidget = defineWidget<NetworkingConfig>({ ...networking, component: NetworkingWidget });
