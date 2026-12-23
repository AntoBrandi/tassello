// A panel's status bar and its widgets, placed as on the page
// (src/client/board): the phone's layout, or the tablet's

import { Component, memo, useMemo, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { host } from 'tassello/host';

import { DEVICES, deviceFor, layoutFor } from '../../../src/client/board/layouts.ts';
import { extent, place } from '../../../src/client/board/geometry.ts';
import { placeStatus, STATUS_COLUMNS, statusLayout } from '../../../src/client/board/status_bar.ts';
import { panelHash } from '../../../src/client/panel_hash.ts';
import { robotName, useRobotList } from '../../../src/client/robots.ts';
import { usePanelTarget, useReach } from '../../../src/client/target.tsx';
import { resolveConfig } from '../../../src/client/widgets/widget_registry.ts';
import type { Panel, StatusWidgetInstance, WidgetInstance } from '../../../src/shared/panel.ts';
import { minSize, pageWidget, statusWidgetDefinition, widgetDefinition } from '../registry.ts';
import { Icon } from '../svg.tsx';
import { RADIUS, useTheme } from '../theme.ts';
import { Message, Reached } from './Reached.tsx';
import { StatusWidth } from './StatusReadout.tsx';

const STATUS_HEIGHT = 30;
// The panels are changed on the page only
const unchanged = () => {};

export function Board({ panel, width }: { panel: Panel; width: number }) {
  // A tablet's also where the page would have a desktop's, wider than any screen
  const device = deviceFor(width) === 'phone' ? 'phone' : 'tablet';
  const { rects } = useMemo(() => layoutFor(panel, device, minSize), [panel, device]);
  const cell = Math.floor(width / (DEVICES[device].columns ?? 12));
  return (
    <ScrollView contentContainerStyle={{ height: extent([...rects.values()]).rows * cell + 24 }}>
      {panel.widgets.map((widget) => {
        const rect = rects.get(widget.id);
        return (
          rect && (
            <View key={widget.id} style={[styles.widget, place(rect, cell)]}>
              <WidgetCard instance={widget} panelId={panel.id} />
            </View>
          )
        );
      })}
    </ScrollView>
  );
}

const WidgetCard = memo(function WidgetCard({ instance, panelId }: { instance: WidgetInstance; panelId: string }) {
  const theme = useTheme();
  const definition = widgetDefinition(instance.type);
  const config = useMemo(() => (definition ? resolveConfig(definition, instance.config) : {}), [definition, instance.config]);
  const reach = useReach(instance);
  return (
    <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
      <CardTitle instance={instance} />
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

// Its title, and what it reaches when not its panel's
function CardTitle({ instance: { title, robot, domainId } }: { instance: WidgetInstance }) {
  const theme = useTheme();
  const { robots } = useRobotList();
  const reached = [robot !== undefined && robotName(robot, robots), domainId !== undefined && `domain ${domainId}`]
    .filter(Boolean)
    .join(' · ');
  if (!title && !reached) {
    return null;
  }
  return (
    <View style={styles.title}>
      <Text numberOfLines={1} style={[styles.titleText, { color: theme.textMuted }]}>
        {title}
      </Text>
      {reached !== '' && (
        <Text numberOfLines={1} style={[styles.badge, { color: theme.textMuted, backgroundColor: theme.surface3 }]}>
          {reached}
        </Text>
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
  card: { flex: 1, overflow: 'hidden', borderWidth: 1, borderRadius: RADIUS },
  title: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 7, paddingHorizontal: 10 },
  titleText: { flex: 1, fontSize: 11, fontWeight: '700', letterSpacing: 0.66, textTransform: 'uppercase' },
  badge: { flexShrink: 1, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1, borderRadius: 5, fontSize: 10 },
  body: { flex: 1 },
  pageOnly: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, padding: 8 },
  pageOnlyName: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  pageOnlyLink: { fontSize: 12, textAlign: 'center' },
  statusBar: { height: STATUS_HEIGHT, borderBottomWidth: 1 },
  statusWidget: { position: 'absolute', top: 0, height: STATUS_HEIGHT - 1 },
});
