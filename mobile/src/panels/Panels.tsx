// A robot's panels: those its user sees, one shown at a time

import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { BackHandler, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { host } from 'tassello/host';

import type { MobilePluginModule } from '../../../src/shared/mobile.ts';
import type { Panel, PanelSummary } from '../../../src/shared/panel.ts';
import { resolveSelection } from '../../../src/shared/robots.ts';
import { api, errorText } from '../../../src/client/api.ts';
import { loadAuth } from '../../../src/client/auth.ts';
import { home, onConnectionError } from '../../../src/client/connections.ts';
import { notify } from '../../../src/client/notifications.tsx';
import { parseHash } from '../../../src/client/panel_hash.ts';
import { localRobot, robotName, startRobots, useRobotList } from '../../../src/client/robots.ts';
import { PanelTargetProvider, useConnectionStatusOf } from '../../../src/client/target.tsx';
import { unsavedEditors } from '../../../src/client/widgets/behavior_tree/editor_state.ts';
import { unsavedFiles } from '../../../src/client/widgets/file_manager/session.ts';
import { panelsSpan } from '../insets.ts';
import { Notes } from '../notes.tsx';
import { registerPlugins } from '../registry.ts';
import { onGoTo, useSession } from '../session.ts';
import { useTheme } from '../theme.ts';
import { Board, StatusBar } from './Board.tsx';
import { DialogsProvider, useDialogs } from './dialogs.tsx';
import { Message } from './Reached.tsx';
import { Transfers } from './Transfers.tsx';

const RETRY_MS = 3000;

let registered = false;

// Once: they stay while the engine does
function register(plugins: MobilePluginModule[]): void {
  if (!registered) {
    registered = true;
    registerPlugins(plugins).forEach((problem) => notify(problem, 'error'));
  }
}

export function Panels({ plugins }: { plugins: MobilePluginModule[] }) {
  const theme = useTheme();
  const { signedOut, starts } = useSession();
  // The start (a session's) that knows who its user is
  const [started, setStarted] = useState(-1);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const start = () => {
      loadAuth().then(
        () => {
          if (current) {
            startRobots();
            register(plugins);
            setProblem(null);
            setStarted(starts);
          }
        },
        (e: unknown) => {
          if (current) {
            setProblem(errorText(e));
            timer = setTimeout(start, RETRY_MS);
          }
        },
      );
    };
    start();
    return () => {
      current = false;
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [plugins, starts]);

  const waiting = started !== starts;
  const whole = useRef<ComponentRef<typeof View>>(null);
  const { width } = useWindowDimensions();
  const laidOut = () => whole.current?.measureInWindow((_x, y, _width, height) => panelsSpan(width, y, y + height));
  // The app's "Loading…" goes once there is something to see
  const seen = signedOut || problem !== null || !waiting;
  useEffect(() => {
    if (seen) {
      host.drawn();
    }
  }, [seen]);

  return (
    <View ref={whole} onLayout={laidOut} style={[styles.whole, { backgroundColor: theme.bg }]}>
      {signedOut ? (
        <>
          <Header />
          <Message text={`${host.robot.name} no longer knows this phone. Add it again from the list of robots.`} />
        </>
      ) : waiting ? (
        <>
          <Header />
          {problem !== null && <Message text={`${host.robot.name} does not answer: trying again…\n${problem}`} error />}
        </>
      ) : (
        <DialogsProvider key={starts}>
          <Shown />
        </DialogsProvider>
      )}
      <Transfers />
      <Notes />
    </View>
  );
}

function Header({ status, onBack = () => host.close() }: { status?: string | null; onBack?: () => void }) {
  const theme = useTheme();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to the robots"
        hitSlop={8}
        style={({ pressed }) => [styles.back, { opacity: pressed ? 0.5 : 1 }]}
        onPress={onBack}
      >
        <Text style={[styles.backText, { color: theme.accent }]}>‹</Text>
      </Pressable>
      <Text numberOfLines={1} accessibilityRole="header" style={[styles.name, { color: theme.text }]}>
        {host.robot.name}
      </Text>
      {status && (
        <Text accessibilityLiveRegion="polite" style={[styles.status, { color: theme.warning }]}>
          {status}
        </Text>
      )}
    </View>
  );
}

// Back to the robots, by the header or the phone's back button: what is not
// saved stays in the panels, which go with them
function useLeave(): () => void {
  const { confirm } = useDialogs();
  const leave = useCallback(async () => {
    const sure =
      !(unsavedFiles() || unsavedEditors()) ||
      (await confirm({
        title: 'Leave without saving?',
        message: `Files changed here are not saved on ${host.robot.name}: their changes would be lost.`,
        confirmLabel: 'Leave',
        danger: true,
      }));
    if (sure) {
      host.close();
    }
  }, [confirm]);
  // Before the widgets', which are asked first
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      void leave();
      return true;
    });
    return () => back.remove();
  }, [leave]);
  return leave;
}

// The list, and the panel chosen, as they change on the page (App.tsx)
function usePanels() {
  const connection = home();
  const status = useConnectionStatusOf(connection);
  const [panels, setPanels] = useState<PanelSummary[] | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The one chosen; the first, if none or gone
  const id = panels?.find((p) => p.id === chosen)?.id ?? panels?.[0]?.id ?? null;
  const idRef = useRef(id);
  idRef.current = id;

  const list = useCallback(() => {
    api.listPanels().then(
      (next) => {
        setPanels(next);
        setError(null);
      },
      (e: unknown) => setError(errorText(e)),
    );
  }, []);
  const load = useCallback((wanted: string) => {
    api.getPanel(wanted).then(
      (next) => {
        if (idRef.current === wanted) {
          setPanel(next);
          setError(null);
        }
      },
      (e: unknown) => {
        if (idRef.current === wanted) {
          setError(errorText(e));
        }
      },
    );
  }, []);

  // Also after reconnecting: they may have changed meanwhile
  useEffect(() => {
    if (status !== 'closed') {
      list();
    }
  }, [status, list]);
  useEffect(() => {
    if (id !== null && status !== 'closed') {
      load(id);
    }
  }, [id, status, load]);
  useEffect(
    () =>
      connection.onServerMessage((message) => {
        if (message.type === 'error') {
          notify(message.message, 'error');
        } else if (message.type === 'panels.changed') {
          list();
          if (message.id === idRef.current && !message.deleted) {
            load(message.id);
          }
        }
      }),
    [connection, list, load],
  );

  // Not the previous one while the next loads
  return { status, panels, id, panel: panel?.id === id ? panel : null, error, choose: setChosen };
}

function Shown() {
  const { status, panels, id, panel, error, choose } = usePanels();
  // Of the panels, not of the window: the phone's bars take some of it
  const [width, setWidth] = useState(useWindowDimensions().width);
  // The robots chosen, for the panels that ask (a hub's), by panel
  const [picks, setPicks] = useState<Record<string, string>>({});
  const picked = (id !== null && picks[id]) || null;
  const leave = useLeave();

  // A row of a hub's robots opens another panel, for its robot
  useEffect(
    () =>
      onGoTo((hash) => {
        const { panelId, robot } = parseHash(hash);
        if (robot) {
          setPicks((current) => ({ ...current, [panelId]: robot }));
        }
        choose(panelId);
      }),
    [choose],
  );
  // What a hub's robots report, named
  useEffect(
    () =>
      onConnectionError((from, message) => {
        if (from !== home()) {
          notify(`${robotName(from.target.robot)}: ${message}`, 'error');
        }
      }),
    [],
  );

  return (
    <View style={styles.whole} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <Header status={status === 'open' ? null : status === 'closed' ? 'Connection lost' : 'Connecting…'} onBack={leave} />
      {panels && panels.length > 1 && (
        <Choices
          items={panels.map((p) => ({ id: p.id, label: p.name }))}
          chosen={id}
          onChoose={choose}
        />
      )}
      {panel ? (
        <PanelTargetProvider key={panel.id} panel={panel} picked={picked}>
          {panel.robotPicker && (
            <RobotChoices
              selection={panel.robotPicker}
              chosen={picked ?? panel.robot ?? null}
              onChoose={(robot) => setPicks((current) => ({ ...current, [panel.id]: robot }))}
            />
          )}
          <StatusBar panel={panel} width={width} />
          {panel.widgets.length > 0 ? <Board panel={panel} width={width} /> : <Message text="This panel is empty" />}
        </PanelTargetProvider>
      ) : error !== null ? (
        <Message text={error} error />
      ) : (
        panels?.length === 0 && <Message text="No panels yet: they are made in the browser, on the robot’s page." />
      )}
    </View>
  );
}

function RobotChoices(props: { selection: string[]; chosen: string | null; onChoose: (robot: string) => void }) {
  const { robots } = useRobotList();
  const items = resolveSelection(props.selection, robots, localRobot()).map((robot) => ({ id: robot.id, label: robot.name }));
  return <Choices items={items} chosen={props.chosen} onChoose={props.onChoose} />;
}

function Choices({ items, chosen, onChoose }: {
  items: { id: string; label: string }[];
  chosen: string | null;
  onChoose: (id: string) => void;
}) {
  const theme = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.choices} contentContainerStyle={styles.choicesRow}>
      {items.map(({ id, label }) => {
        const selected = id === chosen;
        return (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            style={({ pressed }) => [
              styles.choice,
              { backgroundColor: selected ? theme.accentSoft : 'transparent', opacity: pressed ? 0.6 : 1 },
            ]}
            onPress={() => onChoose(id)}
          >
            <Text numberOfLines={1} style={[styles.choiceText, { color: selected ? theme.accent : theme.textMuted }]}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  whole: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 48, paddingRight: 12 },
  back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' },
  backText: { fontSize: 32, lineHeight: 36 },
  name: { flex: 1, fontSize: 18, fontWeight: '600' },
  status: { fontSize: 13 },
  choices: { flexGrow: 0, flexShrink: 0 },
  choicesRow: { gap: 4, paddingHorizontal: 8, paddingBottom: 6 },
  choice: { minHeight: 40, maxWidth: 220, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20 },
  choiceText: { fontSize: 14, fontWeight: '600' },
});
