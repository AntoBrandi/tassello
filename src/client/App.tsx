// The dashboard: a top bar (panel, mode, edit tools) over the current panel's
// board. The panel shown is the one in the URL (#/<panel id>, #/<panel
// id>@<robot> for a panel whose robot is chosen when viewing), so that a panel
// can be bookmarked. In edit mode every change is saved on the fly, and can be
// undone.
//
// The board shows the layout of the window's kind of device (desktop, tablet,
// phone: see board/layouts.ts). Edit mode can show and arrange those of the
// others, at their width. Only administrators edit the panels.
//
// A panel is exported as its file, the layouts of every device included, and
// files are imported as new panels (see panel_files.ts).
//
// Above the board, the panel's status bar (see board/StatusBar.tsx): shown if
// it has status widgets, edited, saved and undone with the rest of the panel.
//
// The panel's widgets reach its robot and ROS domain, or their own (on a hub,
// tassello --hub: see target.tsx); the page's own server (HOME) tells it of
// the panels' changes and runs the buttons' commands.

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Device, Panel, PanelSummary, Rect, StatusWidgetInstance, WidgetInstance } from '../shared/panel.ts';
import type { Role } from '../shared/auth.ts';
import { NEW_PANEL_ROLE } from '../shared/panel.ts';
import { LOCAL_ROBOT, resolveSelection, type TargetFields } from '../shared/robots.ts';
import { AccountMenu } from './account/AccountMenu.tsx';
import { RobotsDialog } from './account/RobotsDialog.tsx';
import { ImportRobotPanelsDialog } from './ImportRobotPanelsDialog.tsx';
import { PanelRobotDialog, targetLabel, withTarget } from './PanelRobotDialog.tsx';
import { PanelVisibilityDialog, VISIBILITY_LABELS } from './PanelVisibilityDialog.tsx';
import { api, clientHeader } from './api.ts';
import { isHub, may, serverHostname, signInEnabled } from './auth.ts';
import { Board } from './board/Board.tsx';
import { freeSpot } from './board/geometry.ts';
import { DEVICES, deviceFor, fits, layoutFor, movedBy, withHidden, withoutLayout, withRects } from './board/layouts.ts';
import { StatusBar } from './board/StatusBar.tsx';
import { freePlace, STATUS_COLUMNS, statusLayout } from './board/status_bar.ts';
import type { Connection } from './connection.ts';
import { connectionTo, home, onConnectionError, retain, setShownTarget } from './connections.ts';
import { useDialogs } from './dialogs.tsx';
import { PropertiesPanel } from './editor/PropertiesPanel.tsx';
import { WidgetPalette } from './editor/WidgetPalette.tsx';
import {
  DesktopIcon,
  EyeIcon,
  MoreIcon,
  PencilIcon,
  PhoneIcon,
  PlusIcon,
  TasselloIcon,
  TabletIcon,
  UndoIcon,
} from './icons.tsx';
import { notify, Notifications } from './notifications.tsx';
import { freeName, panelFile, panelFileName, panelFileText, readPanelFile } from './panel_files.ts';
import { localRobot, robotName, useRobotsState } from './robots.ts';
import {
  PanelTargetProvider,
  reachKey,
  reachMessage,
  TargetProvider,
  useConnectionStatusOf,
  useReach,
} from './target.tsx';
import {
  statusWidgetDefinition,
  statusWidgetEntries,
  statusWidgetRobotAware,
  widgetDefinition,
  widgetEntries,
  widgetRobotAware,
} from './widgets/registry.ts';
import type { RegisteredStatusWidget, RegisteredWidget } from './widgets/types.ts';

type Mode = 'view' | 'edit';
type SaveState = 'saved' | 'saving' | 'failed';

const SAVE_DELAY_MS = 500;
const UNDO_LIMIT = 50;
// Desktop columns for the widgets added while another device's layout is shown
const DESKTOP_COLUMNS = 18;
const DEVICE_ICONS = { desktop: DesktopIcon, tablet: TabletIcon, phone: PhoneIcon };

const minSize = (type: string) => widgetDefinition(type)?.minSize ?? { w: 1, h: 1 };

// The window's kind of device, as it is resized or turned
function useWindowDevice(): Device {
  const [device, setDevice] = useState(() => deviceFor(window.innerWidth));
  useEffect(() => {
    const onResize = () => setDevice(deviceFor(window.innerWidth));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  return device;
}

// #/<panel id>, or #/<panel id>@<robot>: its robot, chosen when viewing
export function parseHash(hash: string): { panelId: string; robot: string | null } {
  const text = decodeURIComponent(hash.replace(/^#\/?/, ''));
  const at = text.lastIndexOf('@');
  return at < 0 ? { panelId: text, robot: null } : { panelId: text.slice(0, at), robot: text.slice(at + 1) || null };
}

function hashPanelId(): string {
  return parseHash(location.hash).panelId;
}

function hashRobot(): string | null {
  return parseHash(location.hash).robot;
}

function showPanel(id: string, replace = false, robot: string | null = null): void {
  const url = `#/${encodeURIComponent(id)}${robot ? `@${encodeURIComponent(robot)}` : ''}`;
  if (replace) {
    history.replaceState(null, '', url);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  } else {
    location.hash = url;
  }
}

// Within WIDGET_ID_PATTERN: plugins' types may have dots, slashes, @
function newWidgetId(type: string): string {
  const base = type.replace(/[^A-Za-z0-9_-]+/g, '-').slice(-48);
  return `${base}-${Math.random().toString(36).slice(2, 8)}`;
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function download(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// Saves the panel shortly after the last change, one save at a time, in order
function usePanelSaver() {
  const [state, setState] = useState<SaveState>('saved');
  const pending = useRef<Panel | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());

  const flush = useCallback((): Promise<void> => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const panel = pending.current;
    pending.current = null;
    if (panel) {
      chain.current = chain.current.then(() =>
        api.savePanel(panel).then(
          () => {
            if (!pending.current) {
              setState('saved');
            }
          },
          (e: unknown) => {
            setState('failed');
            notify(`Could not save “${panel.name}”: ${errorText(e)}`, 'error');
          },
        ),
      );
    }
    return chain.current;
  }, []);

  const schedule = useCallback(
    (panel: Panel) => {
      pending.current = panel;
      setState('saving');
      if (timer.current) {
        clearTimeout(timer.current);
      }
      timer.current = setTimeout(flush, SAVE_DELAY_MS);
    },
    [flush],
  );

  // Leaving the page: the last changes go out anyway
  useEffect(() => {
    const onHide = () => {
      const panel = pending.current;
      if (panel) {
        pending.current = null;
        fetch(`/api/panels/${encodeURIComponent(panel.id)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', ...clientHeader() },
          body: JSON.stringify(panel),
          keepalive: true,
        });
      }
    };
    window.addEventListener('pagehide', onHide);
    return () => window.removeEventListener('pagehide', onHide);
  }, []);

  const actions = useMemo(
    () => ({ schedule, flush, isPending: () => pending.current !== null }),
    [schedule, flush],
  );
  return [state, actions] as const;
}

export function App() {
  // This server's: the panels' changes, the buttons' commands
  const connection = home();
  const status = useConnectionStatusOf(connection);
  const robotsState = useRobotsState();
  const hub = isHub();
  const dialogs = useDialogs();
  const [saveState, saver] = usePanelSaver();

  const [panels, setPanels] = useState<PanelSummary[] | null>(null);
  const [panelId, setPanelId] = useState(hashPanelId);
  // The robot chosen in the top bar, for a panel whose robot is chosen when
  // viewing
  const [picked, setPicked] = useState(hashRobot);
  const panelIdRef = useRef(panelId);
  panelIdRef.current = panelId;
  const [panel, setPanelState] = useState<Panel | null>(null);
  const panelRef = useRef<Panel | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  // The ids of the widgets selected, in the order they were
  const [selection, setSelection] = useState<string[]>([]);
  // The status widget selected: never with widgets of the board
  const [statusSelection, setStatusSelection] = useState<string | null>(null);
  const [paletteOpen, setPaletteOpen] = useState<'widgets' | 'status' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  const undoStack = useRef<Panel[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const visibleCols = useRef(12);
  const onVisibleColumns = useCallback((cols: number) => {
    visibleCols.current = cols;
  }, []);
  const editing = mode === 'edit';
  const windowDevice = useWindowDevice();
  // The device whose layout edit mode shows, null: the window's
  const [editDevice, setEditDevice] = useState<Device | null>(null);
  const device = editing ? (editDevice ?? windowDevice) : windowDevice;
  const deviceRef = useRef(device);
  deviceRef.current = device;
  const layout = useMemo(() => (panel ? layoutFor(panel, device, minSize) : null), [panel, device]);

  const setPanel = useCallback((next: Panel | null) => {
    panelRef.current = next;
    setPanelState(next);
  }, []);

  const selectWidgets = useCallback((ids: string[]) => {
    setSelection(ids);
    if (ids.length > 0) {
      setStatusSelection(null);
    }
  }, []);

  const selectStatusWidget = useCallback((id: string | null) => {
    setStatusSelection(id);
    if (id) {
      setSelection([]);
    }
  }, []);

  const refreshPanels = useCallback(async () => {
    try {
      setPanels(await api.listPanels());
    } catch (e) {
      notify(`Could not list the panels: ${errorText(e)}`, 'error');
    }
  }, []);

  // Every change of the panel goes through here: shown, saved, undoable
  const updatePanel = useCallback(
    (change: (panel: Panel) => Panel) => {
      const current = panelRef.current;
      if (!current) {
        return;
      }
      const next = change(current);
      undoStack.current = [...undoStack.current.slice(-(UNDO_LIMIT - 1)), current];
      setCanUndo(true);
      setPanel(next);
      saver.schedule(next);
    },
    [saver, setPanel],
  );

  const undo = useCallback(() => {
    const previous = undoStack.current.pop();
    setCanUndo(undoStack.current.length > 0);
    if (previous) {
      setPanel(previous);
      saver.schedule(previous);
      setSelection((ids) => ids.filter((id) => previous.widgets.some((w) => w.id === id)));
      setStatusSelection((id) => (previous.statusBar?.some((w) => w.id === id) ? id : null));
    }
  }, [saver, setPanel]);

  useEffect(() => {
    const onHashChange = () => {
      setPanelId(hashPanelId());
      setPicked(hashRobot());
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Also after reconnecting: panels may have changed while disconnected
  useEffect(() => {
    if (status !== 'closed') {
      void refreshPanels();
    }
  }, [refreshPanels, status]);

  // Without a panel in the URL, or one that is gone: the first one
  useEffect(() => {
    if (panels && panels.length > 0 && !panels.some((p) => p.id === panelId)) {
      showPanel(panels[0].id, true);
    }
  }, [panels, panelId]);

  const loadPanel = useCallback(
    async (id: string) => {
      try {
        const loaded = await api.getPanel(id);
        // Not if another panel was chosen meanwhile
        if (id === panelIdRef.current) {
          setPanel(loaded);
          setLoadError(null);
        }
      } catch (e) {
        if (id === panelIdRef.current) {
          setLoadError(errorText(e));
        }
      }
    },
    [setPanel],
  );

  // Loaded when chosen, not whenever the list changes
  const panelListed = panels?.some((p) => p.id === panelId) ?? false;
  useEffect(() => {
    if (!panelListed) {
      return;
    }
    let current = true;
    void saver.flush().then(() => {
      if (current) {
        undoStack.current = [];
        setCanUndo(false);
        setSelection([]);
        setStatusSelection(null);
        void loadPanel(panelId);
      }
    });
    return () => {
      current = false;
    };
  }, [panelId, panelListed, loadPanel, saver]);

  // What the robots' servers report, named
  useEffect(
    () =>
      onConnectionError((from, message) => {
        if (from !== connection) {
          notify(`${robotName(from.target.robot)}: ${message}`, 'error');
        }
      }),
    [connection],
  );

  // Changes made on other pages
  useEffect(
    () =>
      connection.onServerMessage((message) => {
        if (message.type === 'error') {
          notify(message.message, 'error');
        }
        if (message.type !== 'panels.changed' || message.origin === connection.clientId) {
          return;
        }
        void refreshPanels();
        if (message.id === panelRef.current?.id && !message.deleted && !saver.isPending()) {
          void loadPanel(message.id);
        }
      }),
    [connection, refreshPanels, loadPanel, saver],
  );

  const switchMode = async (next: Mode) => {
    if (next === 'view') {
      // Buttons run the saved command: save before they can be pressed
      setSelection([]);
      setStatusSelection(null);
      setEditDevice(null);
      await saver.flush();
    }
    setMode(next);
    setMenuOpen(false);
  };

  // ── Widgets ──
  const addWidget = (definition: RegisteredWidget) => {
    setPaletteOpen(null);
    const current = panelRef.current;
    if (!current) {
      return;
    }
    const columns = deviceRef.current === 'desktop' ? visibleCols.current : DESKTOP_COLUMNS;
    const rect = freeSpot(current.widgets, definition.defaultSize, columns);
    const widget: WidgetInstance = { id: newWidgetId(definition.type), type: definition.type, title: '', ...rect, config: {} };
    updatePanel((p) => ({ ...p, widgets: [...p.widgets, widget] }));
    selectWidgets([widget.id]);
  };

  // In the layout of the device shown
  const placeWidgets = useCallback(
    (rects: Map<string, Rect>) =>
      updatePanel((p) => withRects(p, deviceRef.current, layoutFor(p, deviceRef.current, minSize), rects)),
    [updatePanel],
  );

  // What a widget changes of its own config (WidgetProps.updateConfig)
  const configureWidget = useCallback(
    (id: string, changes: Record<string, unknown>) =>
      updatePanel((p) => ({
        ...p,
        widgets: p.widgets.map((w) => (w.id === id ? { ...w, config: { ...w.config, ...changes } } : w)),
      })),
    [updatePanel],
  );

  // On the device shown (a tablet or a phone), or shown again
  const hideWidget = useCallback(
    (id: string, hide = true) => {
      const shown = deviceRef.current;
      if (shown === 'desktop') {
        return;
      }
      updatePanel((p) => withHidden(p, shown, layoutFor(p, shown, minSize), id, hide));
      setSelection((ids) => ids.filter((selected) => selected !== id));
    },
    [updatePanel],
  );

  // In one change, undone at once
  const removeWidgets = useCallback(
    (ids: string[]) => {
      const removed = panelRef.current?.widgets.filter((w) => ids.includes(w.id)) ?? [];
      if (removed.length === 0) {
        return;
      }
      updatePanel((p) => ({ ...p, widgets: p.widgets.filter((w) => !ids.includes(w.id)) }));
      setSelection((selected) => selected.filter((id) => !ids.includes(id)));
      const [widget] = removed;
      const name =
        removed.length > 1
          ? `${removed.length} widgets`
          : `“${widget.title || widgetDefinition(widget.type)?.name || widget.type}”`;
      notify(`Removed ${name}`, 'info', { label: 'Undo', run: undo });
    },
    [updatePanel, undo],
  );

  const removeWidget = useCallback((id: string) => removeWidgets([id]), [removeWidgets]);

  const duplicateWidget = (id: string) => {
    const current = panelRef.current;
    const widget = current?.widgets.find((w) => w.id === id);
    if (!current || !widget) {
      return;
    }
    const columns = deviceRef.current === 'desktop' ? visibleCols.current : DESKTOP_COLUMNS;
    const rect = freeSpot(current.widgets, { w: widget.w, h: widget.h }, columns);
    const copy = { ...widget, ...rect, id: newWidgetId(widget.type), config: structuredClone(widget.config) };
    updatePanel((p) => ({ ...p, widgets: [...p.widgets, copy] }));
    selectWidgets([copy.id]);
  };

  // ── Status widgets ──
  const updateStatusBar = useCallback(
    (change: (widgets: StatusWidgetInstance[]) => StatusWidgetInstance[]) =>
      updatePanel((p) => ({ ...p, statusBar: change(p.statusBar ?? []) })),
    [updatePanel],
  );

  // In the first free place after the one selected, else from the left; if
  // the bar has no room for its width, in the widest it has
  const insertStatusWidget = (widget: Omit<StatusWidgetInstance, 'x' | 'w'>, w: number, after: string | null) => {
    const current = panelRef.current;
    if (!current) {
      return;
    }
    const { rects } = statusLayout(current.statusBar ?? []);
    const selected = after ? rects.get(after) : undefined;
    const minWidth = statusWidgetDefinition(widget.type)?.minWidth ?? 1;
    const place = freePlace(rects.values(), w, minWidth, selected ? selected.x + selected.w : 0);
    if (!place) {
      notify('The status bar is full: make room by moving, narrowing or removing a status widget', 'error');
      return;
    }
    const added = { ...widget, ...place };
    updateStatusBar((widgets) => [...widgets, added]);
    selectStatusWidget(added.id);
  };

  const addStatusWidget = (definition: RegisteredStatusWidget) => {
    setPaletteOpen(null);
    insertStatusWidget({ id: newWidgetId(definition.type), type: definition.type, config: {} }, definition.defaultWidth, statusSelection);
  };

  const duplicateStatusWidget = (id: string) => {
    const widget = panelRef.current?.statusBar?.find((w) => w.id === id);
    if (widget) {
      // Where it reaches too
      const { x: _x, w: _w, ...rest } = widget;
      insertStatusWidget({ ...rest, id: newWidgetId(widget.type), config: structuredClone(widget.config) }, widget.w, id);
    }
  };

  // Moved or resized, in columns
  const placeStatusWidget = useCallback(
    (id: string, place: { x: number; w: number }) =>
      updateStatusBar((widgets) => widgets.map((w) => (w.id === id ? { ...w, ...place } : w))),
    [updateStatusBar],
  );

  const configureStatusWidget = useCallback(
    (id: string, changes: Record<string, unknown>) =>
      updateStatusBar((widgets) => widgets.map((w) => (w.id === id ? { ...w, config: { ...w.config, ...changes } } : w))),
    [updateStatusBar],
  );

  const removeStatusWidget = useCallback(
    (id: string) => {
      const widget = panelRef.current?.statusBar?.find((w) => w.id === id);
      if (!widget) {
        return;
      }
      updateStatusBar((widgets) => widgets.filter((w) => w.id !== id));
      setStatusSelection((selected) => (selected === id ? null : selected));
      notify(`Removed “${statusWidgetDefinition(widget.type)?.name ?? widget.type}” from the status bar`, 'info', {
        label: 'Undo',
        run: undo,
      });
    },
    [updateStatusBar, undo],
  );

  // ── Panels ──
  const createPanel = async () => {
    setMenuOpen(false);
    const name = await dialogs.prompt({ title: 'New panel', label: 'Name', confirmLabel: 'Create' });
    if (!name) {
      return;
    }
    try {
      const created = await api.createPanel({ name, widgets: [], minRole: NEW_PANEL_ROLE });
      await refreshPanels();
      showPanel(created.id);
      setMode('edit');
    } catch (e) {
      notify(`Could not create the panel: ${errorText(e)}`, 'error');
    }
  };

  const [visibilityOpen, setVisibilityOpen] = useState(false);
  const changeVisibility = async (minRole: Role) => {
    updatePanel((p) => ({ ...p, minRole }));
    await saver.flush();
    await refreshPanels();
  };

  const [targetOpen, setTargetOpen] = useState(false);
  const changeTarget = async (change: Parameters<typeof withTarget>[1]) => {
    updatePanel((p) => withTarget(p, change));
    await saver.flush();
    await refreshPanels();
  };
  // A widget's or a status widget's own robot and domain
  const reachOf = <T extends TargetFields>(instance: T, fields: TargetFields): T => {
    const { robot: _robot, domainId: _domain, ...rest } = instance;
    return { ...rest, ...fields } as T;
  };
  const [robotsOpen, setRobotsOpen] = useState(false);
  const [importRobotOpen, setImportRobotOpen] = useState(false);

  const renamePanel = async () => {
    setMenuOpen(false);
    const current = panelRef.current;
    if (!current) {
      return;
    }
    const name = await dialogs.prompt({ title: 'Rename panel', label: 'Name', initial: current.name, confirmLabel: 'Rename' });
    if (name && name !== current.name) {
      updatePanel((p) => ({ ...p, name }));
      await saver.flush();
      await refreshPanels();
    }
  };

  const duplicatePanel = async () => {
    setMenuOpen(false);
    const current = panelRef.current;
    if (!current) {
      return;
    }
    try {
      await saver.flush();
      const copy = await api.createPanel({ ...panelFile(current), name: `${current.name} (copy)` });
      await refreshPanels();
      showPanel(copy.id);
    } catch (e) {
      notify(`Could not duplicate the panel: ${errorText(e)}`, 'error');
    }
  };

  const exportPanel = () => {
    setMenuOpen(false);
    const current = panelRef.current;
    if (current) {
      download(panelFileName(current), panelFileText(current));
    }
  };

  // Each file a new panel, never over another: named as in the file, unless
  // a panel has that name already. Shows the last one.
  const importPanels = async (files: File[]) => {
    const taken = (panels ?? []).map((p) => p.name);
    let last: Panel | null = null;
    for (const file of files) {
      try {
        const content = readPanelFile(await file.text());
        const created = await api.createPanel({ ...content, name: freeName(content.name, taken) });
        taken.push(created.name);
        last = created;
        notify(`Imported “${created.name}”`);
      } catch (e) {
        notify(`Could not import ${file.name}: ${errorText(e)}`, 'error');
      }
    }
    if (last) {
      await refreshPanels();
      showPanel(last.id);
    }
  };

  const chooseImport = () => {
    setMenuOpen(false);
    importRef.current?.click();
  };

  const deletePanel = async () => {
    setMenuOpen(false);
    const current = panelRef.current;
    if (
      !current ||
      !(await dialogs.confirm({
        title: `Delete “${current.name}”?`,
        message: 'The panel and its widgets are deleted for good.',
        confirmLabel: 'Delete',
        danger: true,
      }))
    ) {
      return;
    }
    try {
      await saver.flush();
      await api.deletePanel(current.id);
      setPanel(null);
      await refreshPanels();
    } catch (e) {
      notify(`Could not delete the panel: ${errorText(e)}`, 'error');
    }
  };

  // ── Keyboard: undo, unselect, remove and move the selected widgets ──
  useEffect(() => {
    if (!editing) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target.closest('input, textarea, select, [role="dialog"]')) {
        return;
      }
      if (event.key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
        event.preventDefault();
        undo();
        return;
      }
      const current = panelRef.current;
      // A status widget: moved along the bar, a column at a time
      const status = current?.statusBar?.find((w) => w.id === statusSelection);
      if (status) {
        if (event.key === 'Escape') {
          setStatusSelection(null);
        } else if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault();
          removeStatusWidget(status.id);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault();
          const shown = statusLayout(current!.statusBar!);
          const rects = movedBy(new Map([[status.id, shown.rects.get(status.id)!]]), event.key === 'ArrowLeft' ? -1 : 1, 0, STATUS_COLUMNS);
          const rect = rects.get(status.id)!;
          if (fits(rects, shown, STATUS_COLUMNS)) {
            placeStatusWidget(status.id, { x: rect.x, w: rect.w });
          }
        }
        return;
      }
      const ids = selection.filter((id) => current?.widgets.some((w) => w.id === id));
      if (!current || ids.length === 0) {
        return;
      }
      if (event.key === 'Escape') {
        setSelection([]);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        event.preventDefault();
        removeWidgets(ids);
        return;
      }
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
      if (!step) {
        return;
      }
      const shown = layoutFor(current, deviceRef.current, minSize);
      const rects = new Map(
        ids
          .filter((id) => shown.rects.has(id))
          .map((id) => {
            const rect = shown.rects.get(id)!;
            return [id, { ...rect, x: rect.x + step[0], y: rect.y + step[1] }];
          }),
      );
      if (rects.size > 0) {
        event.preventDefault();
        if (fits(rects, shown, DEVICES[deviceRef.current].columns)) {
          placeWidgets(rects);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, selection, statusSelection, undo, removeWidgets, placeWidgets, removeStatusWidget, placeStatusWidget]);

  const selected =
    editing && selection.length === 1 ? panel?.widgets.find((w) => w.id === selection[0]) : undefined;
  const selectedStatus = editing ? panel?.statusBar?.find((w) => w.id === statusSelection) : undefined;
  const mayEdit = may('admin');
  const pickerChoice = panel?.robotPicker ? (picked ?? panel.robot ?? '') : '';
  const pickerRobots = panel?.robotPicker
    ? resolveSelection(panel.robotPicker, robotsState.robots, localRobot(serverHostname()))
    : [];
  const panelLabel = !panel
    ? ''
    : panel.robotPicker
      ? pickerChoice
        ? robotName(pickerChoice, robotsState.robots)
        : 'chosen when viewing'
      : robotName(panel.robot ?? LOCAL_ROBOT, robotsState.robots);
  const statusText = {
    connecting: 'Connecting…',
    open: `Connected to ${connection.hostname}, ROS domain ${connection.domainId ?? '-'}`,
    closed: 'Disconnected, reconnecting…',
  }[status];

  return (
    <PanelTargetProvider panel={panel ?? {}} picked={picked}>
    <ShownTarget />
    <div className={`app${editing ? ' editing' : ''}`}>
      <header className="topbar">
        <div className="brand" title={statusText}>
          <TasselloIcon width={22} height={22} />
          <span className="brand-name">{connection.hostname || 'Tassello'}</span>
          <span className={`connection-dot ${status}`} aria-label={statusText} />
        </div>

        {panels && panels.length > 0 && (
          <select
            className="panel-select"
            aria-label="Panel"
            value={panelId}
            onChange={(e) => showPanel(e.target.value)}
          >
            {panels.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        )}
        {panel && hub && panel.robotPicker && (
          <select
            className="panel-select robot-picker"
            aria-label="Robot"
            title="This panel’s robot"
            value={pickerChoice}
            onChange={(e) => showPanel(panel.id, false, e.target.value || null)}
          >
            {!pickerRobots.some((r) => r.id === pickerChoice) && (
              <option value={pickerChoice}>{pickerChoice ? robotName(pickerChoice, robotsState.robots) : 'Choose a robot…'}</option>
            )}
            {pickerRobots.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        )}
        {panel && <PanelReachBadge serverDomainId={connection.serverDomainId} picker={!!panel.robotPicker} />}

        <div className="topbar-spacer" />

        {editing && panel && (
          <>
            <span className={`save-state ${saveState}`}>
              {{ saved: 'Saved', saving: 'Saving…', failed: 'Not saved' }[saveState]}
            </span>
            <button type="button" className="icon-button" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={undo}>
              <UndoIcon />
            </button>
            <button type="button" className="button primary" aria-label="Add widget" onClick={() => setPaletteOpen('widgets')}>
              <PlusIcon /> <span className="hide-narrow">Add widget</span>
            </button>
          </>
        )}
        {editing && (
          <div className="mode-switch device-switch" role="group" aria-label="Layout of">
            {(Object.keys(DEVICES) as Device[]).map((option) => {
              const Icon = DEVICE_ICONS[option];
              return (
                <button
                  key={option}
                  type="button"
                  aria-pressed={device === option}
                  title={`The ${DEVICES[option].label.toLowerCase()} layout`}
                  aria-label={`${DEVICES[option].label} layout`}
                  onClick={() => {
                    setEditDevice(option);
                    setSelection([]);
                  }}
                >
                  <Icon />
                </button>
              );
            })}
          </div>
        )}
        {editing && (
          <div className="menu">
            <button
              type="button"
              className="icon-button"
              aria-label="Panel actions"
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <MoreIcon />
            </button>
            {menuOpen && (
              <>
                <div className="menu-backdrop" onPointerDown={() => setMenuOpen(false)} />
                <div className="menu-list" role="menu">
                  <button type="button" role="menuitem" onClick={createPanel}>
                    New panel…
                  </button>
                  <button type="button" role="menuitem" onClick={chooseImport}>
                    Import panel…
                  </button>
                  {hub && robotsState.robots.length > 0 && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setImportRobotOpen(true);
                      }}
                    >
                      Import from a robot…
                    </button>
                  )}
                  {hub && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        setRobotsOpen(true);
                      }}
                    >
                      Robots of this hub…
                    </button>
                  )}
                  {panel && (
                    <>
                      <button type="button" role="menuitem" onClick={renamePanel}>
                        Rename panel…
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setVisibilityOpen(true);
                        }}
                      >
                        Visible to: {VISIBILITY_LABELS[panel.minRole].toLowerCase()}…
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          setTargetOpen(true);
                        }}
                      >
                        {targetLabel(panel, robotsState.robots, hub, connection.serverDomainId)}…
                      </button>
                      <button type="button" role="menuitem" onClick={duplicatePanel}>
                        Duplicate panel
                      </button>
                      <button type="button" role="menuitem" onClick={exportPanel}>
                        Export panel
                      </button>
                      <button type="button" role="menuitem" className="danger" onClick={deletePanel}>
                        Delete panel…
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}
        {mayEdit && (
          <div className="mode-switch" role="group" aria-label="Mode">
            <button type="button" aria-label="View" title="View" aria-pressed={!editing} onClick={() => switchMode('view')}>
              <EyeIcon /> <span className="hide-narrow">View</span>
            </button>
            <button type="button" aria-label="Edit" title="Edit" aria-pressed={editing} onClick={() => switchMode('edit')}>
              <PencilIcon /> <span className="hide-narrow">Edit</span>
            </button>
          </div>
        )}
        {signInEnabled() && <AccountMenu />}
      </header>
      {targetOpen && panel && mayEdit && (
        <PanelRobotDialog
          panel={panel}
          robots={robotsState.robots}
          hub={hub}
          serverDomainId={connection.serverDomainId}
          onChange={(change) => void changeTarget(change)}
          onClose={() => setTargetOpen(false)}
        />
      )}
      {robotsOpen && mayEdit && <RobotsDialog onClose={() => setRobotsOpen(false)} />}
      {importRobotOpen && mayEdit && (
        <ImportRobotPanelsDialog
          robots={robotsState.robots}
          taken={(panels ?? []).map((p) => p.name)}
          onImported={(ids) => {
            void refreshPanels();
            if (ids.length > 0) {
              showPanel(ids[ids.length - 1]);
            }
          }}
          onClose={() => setImportRobotOpen(false)}
        />
      )}
      {visibilityOpen && panel && mayEdit && (
        <PanelVisibilityDialog
          name={panel.name}
          minRole={panel.minRole}
          onChange={(minRole) => void changeVisibility(minRole)}
          onClose={() => setVisibilityOpen(false)}
        />
      )}

      {panel && !loadError && (editing || (panel.statusBar?.length ?? 0) > 0) && (
        <StatusBar
          widgets={panel.statusBar ?? []}
          panelId={panel.id}
          editing={editing}
          selected={selectedStatus?.id ?? null}
          onSelect={selectStatusWidget}
          onPlace={placeStatusWidget}
          onRemove={removeStatusWidget}
          onConfigure={configureStatusWidget}
          onAdd={() => setPaletteOpen('status')}
        />
      )}

      <main className="workspace">
        {panels === null ? (
          <div className="empty-state">Loading…</div>
        ) : panels.length === 0 ? (
          <div className="empty-state">
            <h1>No panels yet</h1>
            <p>A panel is a board of widgets: create one for each task, e.g. teleoperation or navigation.</p>
            {mayEdit ? (
              <div className="empty-state-actions">
                <button type="button" className="button primary" onClick={createPanel}>
                  <PlusIcon /> Create a panel
                </button>
                <button type="button" className="button" onClick={chooseImport}>
                  Import a panel…
                </button>
              </div>
            ) : (
              <p>An administrator creates them.</p>
            )}
          </div>
        ) : loadError ? (
          <div className="empty-state">
            <h1>Cannot open this panel</h1>
            <p>{loadError}</p>
          </div>
        ) : panel ? (
          <>
            <div className="board-column">
              {editing && device !== 'desktop' && layout && (
                <div className="layout-bar">
                  <span>
                    <strong>{DEVICES[device].label} layout</strong>
                    {layout.custom
                      ? ' · arranged for this device'
                      : ' · automatic, from the desktop’s: moving a widget arranges it for this device'}
                  </span>
                  {layout.hidden.length > 0 && (
                    <span className="layout-hidden">
                      Hidden:
                      {layout.hidden.map((id) => {
                        const widget = panel.widgets.find((w) => w.id === id);
                        return (
                          <button
                            key={id}
                            type="button"
                            className="layout-chip"
                            title="Show it again"
                            onClick={() => hideWidget(id, false)}
                          >
                            {widget?.title || widgetDefinition(widget?.type ?? '')?.name || id} ＋
                          </button>
                        );
                      })}
                    </span>
                  )}
                  {(layout.custom || layout.hidden.length > 0) && (
                    <button
                      type="button"
                      className="link-button"
                      onClick={() => updatePanel((p) => withoutLayout(p, device as 'tablet' | 'phone'))}
                    >
                      Back to automatic
                    </button>
                  )}
                </div>
              )}
              {layout && (
                <Board
                  key={device}
                  panel={panel}
                  device={device}
                  layout={layout}
                  previewWidth={device !== windowDevice ? DEVICES[device].previewWidth : null}
                  editing={editing}
                  selection={selection}
                  onSelect={selectWidgets}
                  onPlace={placeWidgets}
                  onRemove={removeWidget}
                  onConfigure={configureWidget}
                  onHide={device === 'desktop' ? undefined : hideWidget}
                  onVisibleColumns={onVisibleColumns}
                />
              )}
            </div>
            {panel.widgets.length === 0 && (
              <div className="board-hint">
                {editing ? (
                  <>This panel is empty: add widgets with <strong>Add widget</strong>.</>
                ) : mayEdit ? (
                  <>This panel is empty: switch to <strong>Edit</strong> to add widgets.</>
                ) : (
                  <>This panel is empty: an administrator adds its widgets.</>
                )}
              </div>
            )}
            {selected && (
              <InstanceTarget instance={selected}>
              <PropertiesPanel
                key={selected.id}
                type={selected.type}
                definition={widgetDefinition(selected.type)}
                config={selected.config}
                title={selected.title}
                reach={
                  widgetRobotAware(selected.type)
                    ? { robot: selected.robot, domainId: selected.domainId, hub, panelLabel }
                    : undefined
                }
                onReach={(fields) =>
                  updatePanel((p) => ({ ...p, widgets: p.widgets.map((w) => (w.id === selected.id ? reachOf(w, fields) : w)) }))
                }
                meta={`${selected.w}×${selected.h} cells at column ${selected.x + 1}, row ${selected.y + 1}`}
                label="Widget properties"
                onConfig={(config) =>
                  updatePanel((p) => ({ ...p, widgets: p.widgets.map((w) => (w.id === selected.id ? { ...w, config } : w)) }))
                }
                onTitle={(title) =>
                  updatePanel((p) => ({ ...p, widgets: p.widgets.map((w) => (w.id === selected.id ? { ...w, title } : w)) }))
                }
                onDuplicate={() => duplicateWidget(selected.id)}
                onRemove={() => removeWidget(selected.id)}
                onClose={() => setSelection([])}
              />
              </InstanceTarget>
            )}
            {selectedStatus && (
              <InstanceTarget instance={selectedStatus}>
              <PropertiesPanel
                key={selectedStatus.id}
                type={selectedStatus.type}
                definition={statusWidgetDefinition(selectedStatus.type)}
                config={selectedStatus.config}
                reach={
                  statusWidgetRobotAware(selectedStatus.type)
                    ? { robot: selectedStatus.robot, domainId: selectedStatus.domainId, hub, panelLabel }
                    : undefined
                }
                onReach={(fields) =>
                  updateStatusBar((widgets) => widgets.map((w) => (w.id === selectedStatus.id ? reachOf(w, fields) : w)))
                }
                meta={`${selectedStatus.w} of the status bar’s ${STATUS_COLUMNS} columns, from column ${selectedStatus.x + 1}`}
                label="Status widget properties"
                onConfig={(config) =>
                  updateStatusBar((widgets) => widgets.map((w) => (w.id === selectedStatus.id ? { ...w, config } : w)))
                }
                onDuplicate={() => duplicateStatusWidget(selectedStatus.id)}
                onRemove={() => removeStatusWidget(selectedStatus.id)}
                onClose={() => setStatusSelection(null)}
              />
              </InstanceTarget>
            )}
          </>
        ) : null}
      </main>

      {paletteOpen === 'widgets' && (
        <WidgetPalette title="Add a widget" entries={widgetEntries()} onAdd={addWidget} onClose={() => setPaletteOpen(null)} />
      )}
      {paletteOpen === 'status' && (
        <WidgetPalette
          title="Add a status widget"
          entries={statusWidgetEntries()}
          onAdd={addStatusWidget}
          onClose={() => setPaletteOpen(null)}
        />
      )}
      <input
        ref={importRef}
        type="file"
        accept=".json,application/json"
        multiple
        hidden
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          event.target.value = '';
          void importPanels(files);
        }}
      />
      <Notifications />
    </div>
    </PanelTargetProvider>
  );
}

// What the panel itself reaches: what the plugins' widgets of before (the
// SDK's connection) reach
function ShownTarget() {
  const reach = useReach(null);
  const key = reachKey(reach);
  useEffect(() => {
    setShownTarget(reach.kind === 'target' ? reach.target : null);
  }, [key]);
  return null;
}

// A widget's properties panel reaches what the widget reaches: its topics,
// its files, its options known at run time
function InstanceTarget({ instance, children }: { instance: TargetFields; children: ReactNode }) {
  const reach = useReach(instance);
  return reach.kind === 'target' ? <TargetProvider target={reach.target}>{children}</TargetProvider> : <>{children}</>;
}

// The panel's robot and domain, when not this server's own: with how it is
// reached
function PanelReachBadge({ serverDomainId, picker }: { serverDomainId: number | null; picker: boolean }) {
  const reach = useReach(null);
  const { robots } = useRobotsState();
  if (reach.kind !== 'target') {
    // A picker panel says it in its picker
    return picker && reach.kind === 'unpicked' ? null : (
      <span className={`domain-badge${reach.kind === 'unknown' ? ' error' : ''}`} title={reachMessage(reach)}>
        {reach.kind === 'unknown' ? `Unknown robot ${reach.robot}` : '…'}
      </span>
    );
  }
  const { robot, domainId } = reach.target;
  if (robot === LOCAL_ROBOT) {
    return domainId !== null && domainId !== serverDomainId ? (
      <span
        className="domain-badge"
        title={`This panel’s widgets reach ROS domain ${domainId} (ROS_DOMAIN_ID), not the server’s ${serverDomainId ?? ''}`}
      >
        <span className="hide-narrow">Domain </span>
        {domainId}
      </span>
    ) : null;
  }
  return <RobotBadge connection={connectionTo(reach.target)} name={picker ? null : robotName(robot, robots)} domainId={domainId} />;
}

function RobotBadge({ connection, name, domainId }: { connection: Connection; name: string | null; domainId: number | null }) {
  const status = useConnectionStatusOf(connection);
  useEffect(() => retain(connection), [connection]);
  const title =
    status === 'open'
      ? `Reached: ${connection.hostname}, ROS domain ${connection.domainId ?? '-'}`
      : (connection.problem ?? (status === 'connecting' ? 'Connecting…' : 'Not reached, retrying…'));
  return (
    <span className="domain-badge robot-badge" title={title}>
      <span className={`connection-dot ${status}`} aria-label={title} />
      {name && <span className="hide-narrow">{name}</span>}
      {domainId !== null && <span>{name ? ` · ${domainId}` : `Domain ${domainId}`}</span>}
    </span>
  );
}
