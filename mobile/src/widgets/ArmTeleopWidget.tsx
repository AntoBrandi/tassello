// The page's Arm Teleop (src/client/widgets/arm_teleop.ts), drawn natively

import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { positionText, rangePlace } from '../../../src/client/widgets/arm.ts';
import { armTeleop, useArmTeleop, type ArmJoint, type ArmTeleopConfig } from '../../../src/client/widgets/arm_teleop.ts';
import { useJoystick, type JoystickProps } from '../../../src/client/widgets/joystick.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { Message } from '../panels/Reached.tsx';
import { Scroll, Words } from '../parts.tsx';
import { usePointers } from '../pointers.ts';
import { useTheme } from '../theme.ts';
import { Joystick } from './Joystick.tsx';

const KNOB = 26;
const SPRING_MS = 160;

// A slider that springs back to the centre. Its knob goes as far as the finger
// went since it touched, wherever that was: a finger that only touches it, or
// scrolls the joints from it, moves nothing.
function JogSlider(props: Omit<JoystickProps, 'axes'>) {
  const theme = useTheme();
  const { disabled, label } = props;
  const [width, setWidth] = useState(0);
  const travel = Math.max(1, (width - KNOB) / 2);
  const { knob, active, grab, move, release } = useJoystick({ ...props, axes: 'x' });
  const from = useRef(0);
  const gesture = usePointers(
    {
      down: (id, { x }) => {
        if (grab(id, { x: 0, y: 0 })) {
          from.current = x;
        }
      },
      move: (id, { x }) => move(id, { x: (x - from.current) / travel, y: 0 }),
      up: (id) => release(id),
    },
    true,
  );

  // Under the finger at once, back to the centre in a moment
  const at = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (active) {
      at.setValue(knob.x * travel);
    } else {
      Animated.timing(at, { toValue: 0, duration: SPRING_MS, useNativeDriver: true }).start();
    }
  }, [at, knob, active, travel]);

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityLabel={`Move ${label}`}
        accessibilityState={{ disabled }}
        style={styles.slider}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
        <View style={[styles.track, { backgroundColor: theme.surface2, borderColor: theme.borderStrong }]} />
        <View style={[styles.centre, { backgroundColor: theme.borderStrong }]} />
        <Animated.View
          style={[
            styles.knob,
            { backgroundColor: disabled ? theme.borderStrong : theme.accent, transform: [{ translateX: at }] },
          ]}
        >
          {active && <View style={[styles.glow, { borderColor: theme.accentSoft }]} />}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

function JointRow({ joint, name, refusal, disabled, onMove }: ArmJoint) {
  const theme = useTheme();
  const place = rangePlace(joint);
  return (
    <View style={styles.joint}>
      <View style={styles.name}>
        <Words mono size={12} lines={1} tone={joint.drivable ? undefined : 'muted'}>
          {name}
        </Words>
        {refusal !== '' && (
          <Words size={10} tone="warning" lines={2}>
            {refusal}
          </Words>
        )}
      </View>
      <JogSlider label={joint.name} disabled={disabled} onMove={onMove} />
      <View style={styles.readout}>
        <Words mono size={12} tone={joint.located ? undefined : 'warning'} style={!joint.located && styles.relative}>
          {joint.position === null ? '–' : positionText(joint.position, joint)}
        </Words>
        {place && (
          <View accessible accessibilityLabel={place.title} style={[styles.range, { backgroundColor: theme.surface3 }]}>
            {place.zero !== null && (
              <View style={[styles.zero, { left: `${place.zero}%`, backgroundColor: theme.textMuted }]} />
            )}
            <View style={[styles.position, { left: `${place.position}%`, backgroundColor: theme.accent }]} />
          </View>
        )}
      </View>
    </View>
  );
}

function ArmTeleopWidget({ config, editing }: WidgetProps<ArmTeleopConfig>) {
  const theme = useTheme();
  const { calibrating, pads, joints, empty, status } = useArmTeleop(config, editing);
  const rows = joints.map((each) => <JointRow key={each.joint.name} {...each} />);
  return (
    <View style={styles.widget}>
      {calibrating && (
        <View style={[styles.banner, { borderColor: theme.levels.warn }]}>
          <Words bold size={12} tone="warning">
            Calibrating: the joints’ limits are lifted
          </Words>
        </View>
      )}
      {pads.length > 0 ? (
        <>
          <View style={styles.pads}>
            {pads.map((pad) => (
              <Joystick key={pad.label} {...pad} />
            ))}
          </View>
          {rows}
        </>
      ) : empty ? (
        <Message text={`No joints in ${config.controllers}`} />
      ) : (
        <Scroll contentContainerStyle={styles.joints}>{rows}</Scroll>
      )}
      <Words
        size={11}
        lines={2}
        tone={status.tone === 'error' ? 'danger' : status.tone === 'active' ? 'accent' : 'muted'}
        style={styles.status}
      >
        {status.text}
      </Words>
    </View>
  );
}

const styles = StyleSheet.create({
  widget: { flex: 1, gap: 4, padding: 8 },
  banner: { alignItems: 'center', paddingVertical: 4, borderWidth: 1, borderRadius: 6 },
  pads: { flex: 1, flexDirection: 'row', minHeight: 110 },
  joints: { flexGrow: 1, justifyContent: 'space-evenly' },
  joint: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48 },
  name: { width: 84 },
  slider: { flex: 1, justifyContent: 'center', height: 48 },
  track: { height: 10, borderWidth: 1, borderRadius: 5 },
  centre: { position: 'absolute', left: '50%', width: 1, height: 20 },
  knob: { position: 'absolute', left: '50%', width: KNOB, height: KNOB, marginLeft: -KNOB / 2, borderRadius: KNOB / 2 },
  glow: { position: 'absolute', top: -6, right: -6, bottom: -6, left: -6, borderWidth: 6, borderRadius: KNOB },
  readout: { alignItems: 'flex-end', gap: 4, width: 66 },
  relative: { fontStyle: 'italic' },
  range: { width: '100%', height: 4, borderRadius: 2 },
  zero: { position: 'absolute', top: -2, bottom: -2, width: 1 },
  position: { position: 'absolute', top: -2, width: 4, height: 8, marginLeft: -2, borderRadius: 2 },
  status: { minHeight: 16, textAlign: 'center' },
});

export const armTeleopWidget = defineWidget<ArmTeleopConfig>({ ...armTeleop, component: ArmTeleopWidget });
