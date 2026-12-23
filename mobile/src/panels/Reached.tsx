// What a widget reaches, as the page's Reached (src/client/target.tsx)

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LOCAL_ROBOT } from '../../../src/shared/robots.ts';
import {
  reachMessage,
  TargetProvider,
  useConnection,
  useConnectionStatus,
  useReach,
  type Reach,
} from '../../../src/client/target.tsx';
import { RADIUS, useTheme } from '../theme.ts';

export function Message({ text, error = false }: { text: string; error?: boolean }) {
  const theme = useTheme();
  return (
    <View style={styles.middle}>
      <Text style={[styles.message, { color: error ? theme.danger : theme.textMuted }]}>{text}</Text>
    </View>
  );
}

// quiet: the children say why it is not reached
export function Reached({ reach, quiet = false, children }: { reach: Reach; quiet?: boolean; children: ReactNode }) {
  if (reach.kind !== 'target') {
    return <Message text={reachMessage(reach)} error={reach.kind === 'unknown'} />;
  }
  return (
    <TargetProvider target={reach.target}>
      {children}
      {!quiet && <ReachProblem />}
    </TargetProvider>
  );
}

// Over a widget whose robot, a hub's, is not reached: why
function ReachProblem() {
  const theme = useTheme();
  const connection = useConnection();
  const status = useConnectionStatus();
  if (status !== 'closed' || !connection.problem || connection.target.robot === LOCAL_ROBOT) {
    return null;
  }
  return (
    <View style={[styles.problem, { backgroundColor: theme.surface, borderColor: theme.danger }]} pointerEvents="none">
      <Text style={{ color: theme.danger }}>{connection.problem}</Text>
    </View>
  );
}

// A multi-robot widget's part for one robot
export function RobotScope({ robot, domainId, quiet, children }: {
  robot: string;
  domainId?: number | null;
  quiet?: boolean;
  children: ReactNode;
}) {
  const reach = useReach({ robot, domainId: domainId ?? undefined });
  return (
    <Reached reach={reach} quiet={quiet}>
      {children}
    </Reached>
  );
}

const styles = StyleSheet.create({
  middle: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 12 },
  message: { fontSize: 13, textAlign: 'center' },
  problem: { position: 'absolute', left: 8, right: 8, bottom: 8, padding: 8, borderWidth: 1, borderRadius: RADIUS },
});
