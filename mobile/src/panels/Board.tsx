// A panel's status bar and its widgets, placed as on the page
// (src/client/board): the phone's layout, or the tablet's

import { Component, memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { host } from 'tassello/host';

import { DEVICES, deviceFor, layoutFor } from '../../../src/client/board/layouts.ts';
import { extent, place } from '../../../src/client/board/geometry.ts';
import { placeStatus, STATUS_COLUMNS, statusLayout } from '../../../src/client/board/status_bar.ts';
import { MaximizeIcon, MinimizeIcon } from '../../../src/client/icons.tsx';
import { panelHash } from '../../../src/client/panel_hash.ts';
import { robotName, useRobotList } from '../../../src/client/robots.ts';
import { usePanelTarget, useReach } from '../../../src/client/target.tsx';
import { resolveConfig } from '../../../src/client/widgets/widget_registry.ts';
import type { Panel, StatusWidgetInstance, WidgetInstance } from '../../../src/shared/panel.ts';
import { IconButton } from '../parts.tsx';
import { minSize, pageWidget, statusWidgetDefinition, widgetDefinition } from '../registry.ts';
import { Icon } from '../svg.tsx';
import { RADIUS, useTheme } from '../theme.ts';
import { Message, Reached } from './Reached.tsx';
import { StatusWidth } from './StatusReadout.tsx';

const STATUS_HEIGHT = 30;
// The panels are changed on the page only
const unchanged = () => {};

// Under the last widget
const MARGIN = 24;
// Of a square: how much taller its row may be
const STRETCH = 2.4;

// As tall as wide, on the page's grid. Lists and charts take what a panel
// would leave empty under them.
function rowHeight(cell: number, rows: number, height: number, panel: Panel): number {
  const roomy = panel.widgets.some(({ type }) => widgetDefinition(type)?.roomy);
  return roomy && rows > 0 ? Math.max(cell, Math.min(cell * STRETCH, Math.floor((height - MARGIN / 2) / rows))) : cell;
}

export function Board({ panel, width }: { panel: Panel; width: number }) {
  // A tablet's also where the page would have a desktop's, wider than any screen
  const device = deviceFor(width) === 'phone' ? 'phone' : 'tablet';
  const { rects } = useMemo(() => layoutFor(panel, device, minSize), [panel, device]);
  const cell = Math.floor(width / (DEVICES[device].columns ?? 12));
  const [height, setHeight] = useState(0);
  // Without the keyboard, which takes some of it
  const [tallest, setTallest] = useState({ width: 0, height: 0 });
  const { rows } = extent([...rects.values()]);
  const row = rowHeight(cell, rows, tallest.width === width ? tallest.height : 0, panel);
  const { whole, scroll, toggle, onScroll, onContentSizeChange } = useWhole(panel);
  return (
    <ScrollView
      ref={scroll}
      keyboardShouldPersistTaps="handled"
      // Nothing to scroll to around the whole one: it scrolls itself
      contentContainerStyle={[styles.board, { height: whole === null ? rows * row + MARGIN : height }]}
      scrollEventThrottle={32}
      onScroll={onScroll}
      onContentSizeChange={onContentSizeChange}
      onLayout={({ nativeEvent: { layout } }) => {
        setHeight(layout.height);
        setTallest((now) => (now.width === width && now.height >= layout.height ? now : { width, height: layout.height }));
      }}
    >
      {panel.widgets.map((widget) => {
        const rect = rects.get(widget.id);
        return (
          rect && (
            <View
              key={widget.id}
              style={[styles.widget, whole === widget.id ? [styles.whole, { width, height }] : place(rect, cell, row)]}
              // The others stay as they are, behind it
              importantForAccessibility={whole === null || whole === widget.id ? 'auto' : 'no-hide-descendants'}
            >
              <WidgetCard instance={widget} panelId={panel.id} whole={whole === widget.id} onWhole={toggle} />
            </View>
          )
        );
      })}
    </ScrollView>
  );
}

// The widget given the whole of the panel, by its button; back in its place by
// the same one, or the phone's back button
function useWhole(panel: Panel) {
  const [shown, setShown] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrolled = useRef(0);
  // Where the panel was scrolled to: it goes back there
  const before = useRef<number | null>(null);
  const whole = shown !== null && panel.widgets.some((widget) => widget.id === shown) ? shown : null;
  useEffect(() => {
    if (whole === null) {
      return;
    }
    before.current = scrolled.current;
    scroll.current?.scrollTo({ y: 0, animated: false });
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setShown(null);
      return true;
    });
    return () => back.remove();
  }, [whole]);
  return {
    whole,
    scroll,
    toggle: useCallback((id: string) => setShown((now) => (now === id ? null : id)), []),
    onScroll: useCallback(({ nativeEvent }: { nativeEvent: { contentOffset: { y: number } } }) => {
      scrolled.current = nativeEvent.contentOffset.y;
    }, []),
    // As tall as it was again
    onContentSizeChange: () => {
      if (whole === null && before.current !== null) {
        scroll.current?.scrollTo({ y: before.current, animated: false });
        before.current = null;
      }
    },
  };
}

const WidgetCard = memo(function WidgetCard({ instance, panelId, whole, onWhole }: {
  instance: WidgetInstance;
  panelId: string;
  whole: boolean;
  onWhole: (id: string) => void;
}) {
  const theme = useTheme();
  const definition = widgetDefinition(instance.type);
  const config = useMemo(() => (definition ? resolveConfig(definition, instance.config) : {}), [definition, instance.config]);
  const reach = useReach(instance);
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <CardTitle
        instance={instance}
        name={definition?.roomy ? definition.name : ''}
        whole={whole}
        onWhole={definition ? onWhole : undefined}
      />
      <View style={styles.body}>
        {definition ? (
          <Reached reach={reach}>
            <WidgetErrorBoundary resetKey={config}>
              <definition.component
                config={config}
                instance={instance}
                panelId={panelId}
                editing={false}
                updateConfig={unchanged}
              />
            </WidgetErrorBoundary>
          </Reached>
        ) : (
          <PageOnly type={instance.type} panelId={panelId} />
        )}
      </View>
    </View>
  );
});

// Its title, what it reaches when not its panel's, and the button that gives it
// the whole panel
function CardTitle({ instance: { id, title, robot, domainId }, name, whole, onWhole }: {
  instance: WidgetInstance;
  // In a title's place, for a widget that needs the button
  name: string;
  whole: boolean;
  onWhole?: (id: string) => void;
}) {
  const theme = useTheme();
  const { robots } = useRobotList();
  const reached = [robot !== undefined && robotName(robot, robots), domainId !== undefined && `domain ${domainId}`]
    .filter(Boolean)
    .join(' · ');
  if (!title && !reached && !name) {
    return null;
  }
  return (
    <View style={styles.title}>
      <Text numberOfLines={1} style={[styles.titleText, { color: theme.textMuted }]}>
        {title || name}
      </Text>
      {reached !== '' && (
        <Text numberOfLines={1} style={[styles.badge, { color: theme.textMuted, backgroundColor: theme.surface3 }]}>
          {reached}
        </Text>
      )}
      {onWhole && (
        <IconButton
          icon={whole ? MinimizeIcon : MaximizeIcon}
          size={28}
          label={whole ? `${title || name}: back in the panel` : `${title || name}: on the whole screen`}
          onPress={() => onWhole(id)}
        />
      )}
    </View>
  );
}

// A widget the phone does not draw: Tassello's, not made for phones yet, or a
// plugin's without its module for them
function PageOnly({ type, panelId }: { type: string; panelId: string }) {
  const theme = useTheme();
  const { picked } = usePanelTarget();
  const known = pageWidget(type);
  const { address } = host.robot;
  const page = `${address.startsWith('https://') ? address : `http://${address}`}/${panelHash(panelId, picked)}`;
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${known?.name ?? type}: only in the browser. Open it there`}
      style={({ pressed }) => [styles.pageOnly, { opacity: pressed ? 0.6 : 1 }]}
      onPress={() => host.openUrl(page)}
    >
      {known && <Icon of={known.icon} size={24} color={theme.textMuted} />}
      <Text numberOfLines={2} style={[styles.pageOnlyName, { color: theme.text }]}>
        {known?.name ?? type}
      </Text>
      <Text style={[styles.pageOnlyLink, { color: theme.accent }]}>Open in the browser</Text>
    </Pressable>
  );
}

export function StatusBar({ panel, width }: { panel: Panel; width: number }) {
  const theme = useTheme();
  const widgets = panel.statusBar ?? [];
  const { rects } = useMemo(() => statusLayout(panel.statusBar ?? []), [panel.statusBar]);
  if (widgets.length === 0) {
    return null;
  }
  return (
    <View style={[styles.statusBar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      {widgets.map((widget) => {
        const rect = rects.get(widget.id);
        const placed = rect && placeStatus(rect, width / STATUS_COLUMNS);
        return (
          placed && (
            <View key={widget.id} style={[styles.statusWidget, placed]}>
              <StatusWidth.Provider value={placed.width}>
                <StatusWidgetView instance={widget} panelId={panel.id} />
              </StatusWidth.Provider>
            </View>
          )
        );
      })}
    </View>
  );
}

// One phones do not draw is left out: there is no room to say so
const StatusWidgetView = memo(function StatusWidgetView({ instance, panelId }: { instance: StatusWidgetInstance; panelId: string }) {
  const definition = statusWidgetDefinition(instance.type);
  const config = useMemo(() => (definition ? resolveConfig(definition, instance.config) : {}), [definition, instance.config]);
  const reach = useReach(instance);
  if (!definition || reach.kind !== 'target') {
    return null;
  }
  return (
    <Reached reach={reach}>
      <WidgetErrorBoundary resetKey={config}>
        <definition.component config={config} instance={instance} panelId={panelId} editing={false} updateConfig={unchanged} />
      </WidgetErrorBoundary>
    </Reached>
  );
});

// One broken widget must not take the panel down
class WidgetErrorBoundary extends Component<{ resetKey: unknown; children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidUpdate(previous: { resetKey: unknown }) {
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    return this.state.error ? <Message text={`This widget failed: ${this.state.error.message}`} error /> : this.props.children;
  }
}

const styles = StyleSheet.create({
  widget: { position: 'absolute' },
  board: { overflow: 'hidden' },
  whole: { left: 0, top: 0, zIndex: 1 },
  card: { flex: 1, overflow: 'hidden', borderWidth: 1, borderRadius: RADIUS },
  title: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, paddingLeft: 10, paddingRight: 4 },
  titleText: { flex: 1, fontSize: 11, fontWeight: '700', letterSpacing: 0.66, textTransform: 'uppercase' },
  badge: { flexShrink: 1, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, fontSize: 10 },
  body: { flex: 1 },
  pageOnly: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8 },
  pageOnlyName: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  pageOnlyLink: { fontSize: 12, textAlign: 'center' },
  statusBar: { height: STATUS_HEIGHT, borderBottomWidth: 1 },
  statusWidget: { position: 'absolute', top: 0, height: STATUS_HEIGHT - 1 },
});
