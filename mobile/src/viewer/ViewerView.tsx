// The page's ViewerView (src/client/widgets/robot_viewer), drawn natively: the
// same viewer and displays, on the app's WebGL. Its home view is given, not
// chosen: phones do not edit panels.

import { useEffect, useMemo, useRef, useState } from 'react';
import { PixelRatio, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { GlSurface, type PhoneGl } from 'tassello/gl';

import { ChevronDownIcon, CubeIcon, FitIcon } from '../../../src/client/icons.tsx';
import { useApi, useConnection } from '../../../src/client/target.tsx';
import type { MenuItem } from '../../../src/client/widgets/robot_viewer/display.ts';
import { frameOptions, viewerWords, type ViewerViewProps } from '../../../src/client/widgets/robot_viewer/view_state.ts';
import { Viewer, type ViewerDisplay, type ViewerState } from '../../../src/client/widgets/robot_viewer/Viewer.ts';
import { resolveConfig } from '../../../src/client/widgets/widget_registry.ts';
import { Item } from '../fields.tsx';
import { Button, IconButton } from '../parts.tsx';
import { usePointers } from '../pointers.ts';
import { displayDefinition } from '../registry.ts';
import { Sheet } from '../sheet.tsx';
import { Icon } from '../svg.tsx';
import { MONO, useTheme } from '../theme.ts';
import { PhoneScreen, type FingerEvent, type OpenMenu } from './screen.ts';

const NOTE_COLORS = { warn: '#ffd2a6', info: '#e5e7eb', accent: '#231400' };

export function ViewerView({
  fixedFrame,
  view,
  displays,
  onViewChange,
  onFixedFrameChange,
  zoom = 1,
  pan,
  emptyMessage = 'No displays',
  children,
  tools,
  viewTools,
}: ViewerViewProps) {
  const theme = useTheme();
  const connection = useConnection();
  const api = useApi();
  const [gl, setGl] = useState<PhoneGl | null>(null);
  const [failure, setFailure] = useState('');
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [state, setState] = useState<ViewerState | null>(null);
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [choosingFrame, setChoosingFrame] = useState(false);
  const screen = useRef<PhoneScreen | null>(null);
  const size = useRef({ width: 0, height: 0 });

  // Another with each surface the phone gives the view
  useEffect(() => {
    if (!gl) {
      return;
    }
    const drawnOn = new PhoneScreen(gl, PixelRatio.get(), setMenu);
    drawnOn.layOut(size.current.width, size.current.height);
    const created = new Viewer(drawnOn, connection, api, setState);
    screen.current = drawnOn;
    setViewer(created);
    return () => {
      screen.current = null;
      setViewer(null);
      created.dispose();
    };
  }, [gl, connection, api]);

  const resolved = useMemo<ViewerDisplay[]>(
    () =>
      displays.map((instance) => {
        const definition = displayDefinition(instance.type);
        return { instance, definition, config: definition ? resolveConfig(definition, instance.config) : {} };
      }),
    [displays],
  );
  const [panX, panY] = [pan?.x ?? 0, pan?.y ?? 0];
  useEffect(() => viewer?.setView(view), [viewer, view]);
  useEffect(() => viewer?.setFixedFrame(fixedFrame), [viewer, fixedFrame]);
  useEffect(() => viewer?.setZoom(zoom), [viewer, zoom]);
  useEffect(() => viewer?.setPan({ x: panX, y: panY }), [viewer, panX, panY]);
  useEffect(() => viewer?.setDisplays(resolved), [viewer, resolved]);

  // Where each finger is, for when it is lifted
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const tell = (type: FingerEvent, id: number) => screen.current?.finger(type, id, fingers.current.get(id) ?? { x: 0, y: 0 });
  const gesture = usePointers({
    down: (id, point) => {
      fingers.current.set(id, point);
      tell('pointerdown', id);
    },
    move: (id, point) => {
      fingers.current.set(id, point);
      tell('pointermove', id);
    },
    up: (id, cancelled) => {
      tell(cancelled ? 'pointercancel' : 'pointerup', id);
      fingers.current.delete(id);
    },
  });

  const { info, notes, ...words } = viewerWords(state, emptyMessage);
  const problem = failure ? { level: 'error', message: failure } : words.problem;
  const frames = frameOptions(state, fixedFrame);
  const frame = state?.fixedFrame || 'No frame';
  return (
    <View style={styles.viewer}>
      <GestureDetector gesture={gesture}>
        <View collapsable={false} accessible accessibilityLabel="3D view" style={StyleSheet.absoluteFill}>
          <GlSurface
            style={styles.surface}
            onContext={setGl}
            onFailed={setFailure}
            onLayout={({ nativeEvent }) => {
              size.current = nativeEvent.layout;
              screen.current?.layOut(size.current.width, size.current.height);
            }}
          />
        </View>
      </GestureDetector>
      {problem && (
        <View pointerEvents="none" style={styles.problem}>
          <Icon of={CubeIcon} size={28} color={problem.level === 'error' ? theme.danger : theme.textMuted} />
          <Text style={[styles.problemText, { color: problem.level === 'error' ? theme.danger : theme.textMuted }]}>{problem.message}</Text>
        </View>
      )}
      <View pointerEvents="none" style={styles.notes}>
        {info.map(({ text }) => (
          <Text key={text} style={[styles.note, { color: NOTE_COLORS.info }]}>
            {text}
          </Text>
        ))}
        {notes.map(({ text, tone }, i) => (
          <Text key={`${i} ${text}`} style={[styles.note, tone === 'accent' && styles.accent, { color: NOTE_COLORS[tone ?? 'warn'] }]}>
            {text}
          </Text>
        ))}
      </View>
      {children}
      <View style={[styles.toolbar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        {tools && (
          <>
            {tools}
            <View style={[styles.separator, { backgroundColor: theme.border }]} />
          </>
        )}
        <IconButton icon={FitIcon} label="Reset the view" onPress={() => viewer?.resetView()} />
        {viewTools}
        {onViewChange && (
          <Button
            label={view === '3d' ? '3D' : '2D'}
            title={view === '3d' ? 'Seen in 3D: see it from above' : 'Seen from above: see it in 3D'}
            style={styles.view}
            onPress={() => onViewChange(view === '3d' ? '2d' : '3d')}
          />
        )}
        {onFixedFrameChange && (
          <Button label={frame} title={`Fixed frame: ${frame}`} style={styles.frame} onPress={() => setChoosingFrame(true)}>
            <Icon of={ChevronDownIcon} size={14} color={theme.textMuted} />
          </Button>
        )}
      </View>
      <Sheet title="Fixed frame" open={choosingFrame} onClose={() => setChoosingFrame(false)}>
        {frames.map(({ value, label }) => (
          <Item
            key={value}
            label={label}
            chosen={value === fixedFrame}
            onPress={() => {
              setChoosingFrame(false);
              onFixedFrameChange?.(value);
            }}
          />
        ))}
      </Sheet>
      {menu && (
        <DisplayMenu
          key={menu.items.map(({ label }) => label).join('\n')}
          menu={menu}
          onClose={() => {
            setMenu(null);
            menu.closed();
          }}
        />
      )}
    </View>
  );
}

// A submenu replaces the list, whose title is the way back
function DisplayMenu({ menu, onClose }: { menu: OpenMenu; onClose: () => void }) {
  const [parents, setParents] = useState<MenuItem[]>([]);
  const parent = parents.at(-1);
  return (
    <Sheet title={parent?.label ?? 'Menu'} open onClose={onClose}>
      {parent && <Item label="‹ Back" onPress={() => setParents(parents.slice(0, -1))} />}
      {(parent?.children ?? menu.items).map((item, i) => (
        <Item
          key={`${i} ${item.label}`}
          label={item.children?.length ? `${item.label} ›` : item.label}
          disabled={item.disabled}
          onPress={() => {
            if (item.children?.length) {
              setParents([...parents, item]);
            } else {
              onClose();
              menu.select(item);
            }
          }}
        />
      ))}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  viewer: { flex: 1, overflow: 'hidden' },
  surface: { flex: 1 },
  problem: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  problemText: { fontSize: 13, textAlign: 'center' },
  toolbar: {
    position: 'absolute',
    top: 8,
    left: 8,
    maxWidth: '94%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    padding: 3,
    borderWidth: 1,
    borderRadius: 10,
    elevation: 2,
  },
  separator: { width: 1, alignSelf: 'stretch', marginVertical: 5, marginHorizontal: 3 },
  view: { minHeight: 40 },
  frame: { minHeight: 40, flexShrink: 1 },
  notes: { position: 'absolute', left: 8, right: 8, bottom: 8, alignItems: 'flex-start', gap: 4 },
  note: {
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    fontFamily: MONO,
    fontSize: 11,
  },
  accent: { backgroundColor: '#f59e0b' },
});
