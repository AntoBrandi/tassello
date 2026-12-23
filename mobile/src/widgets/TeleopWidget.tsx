// The page's Teleop (src/client/widgets/teleop.ts), drawn natively

import { StyleSheet, Text, View } from 'react-native';

import { RailIcon } from '../../../src/client/icons.tsx';
import { teleop, useTeleop, type TeleopConfig } from '../../../src/client/widgets/teleop.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { MONO, useTheme } from '../theme.ts';
import { Joystick } from './Joystick.tsx';
import { OverlayButton } from './OverlayButton.tsx';

function TeleopWidget({ config, editing }: WidgetProps<TeleopConfig>) {
  const theme = useTheme();
  const { pads, rail, toggleRail, readout } = useTeleop(config, editing);
  return (
    <View style={styles.widget}>
      <View style={styles.pads}>
        {pads.map(({ key, ...pad }) => (
          <Joystick key={key} {...pad} />
        ))}
      </View>
      <Text
        numberOfLines={1}
        style={[styles.readout, { color: readout ? theme.textMuted : theme.danger }]}
      >
        {readout ? [...readout, config.topic].join('  ') : 'Disconnected'}
      </Text>
      <OverlayButton icon={RailIcon} label="On rails" on={rail} onPress={toggleRail} style={styles.rail} />
    </View>
  );
}

const styles = StyleSheet.create({
  widget: { flex: 1, gap: 4, padding: 8 },
  pads: { flex: 1, flexDirection: 'row' },
  readout: { fontFamily: MONO, fontSize: 11, textAlign: 'center', fontVariant: ['tabular-nums'] },
  rail: { position: 'absolute', top: 4, right: 4 },
});

export const teleopWidget = defineWidget<TeleopConfig>({ ...teleop, component: TeleopWidget });
