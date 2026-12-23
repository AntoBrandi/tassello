// The page's pad (src/client/widgets/joystick.ts), drawn natively: as large as
// its place

import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { Circle, Defs, Line, RadialGradient, Rect, Stop, Svg } from 'react-native-svg';

import type { Point } from '../../../src/client/widgets/affine.ts';
import { TRAVEL, useJoystick, type JoystickProps } from '../../../src/client/widgets/joystick.ts';
import { usePointers } from '../pointers.ts';
import { MONO, useTheme, type Theme } from '../theme.ts';

export type { JoystickProps } from '../../../src/client/widgets/joystick.ts';

const LABEL_HEIGHT = 18;
const MARGIN = 8;
// As parts of the pad's: its place has room for its glow while held, which
// Android would cut off
const KNOB = 0.32;
const GLOW = 0.04;
const KNOB_PLACE = KNOB + 2 * GLOW;
const SPRING_MS = 160;

export function Joystick(props: JoystickProps) {
  const theme = useTheme();
  const [size, setSize] = useState(0);
  const { axes, disabled, label } = props;
  const { knob, active, grab, move, release } = useJoystick(props);
  const travel = size * TRAVEL;

  const offset = ({ x, y }: Point) => ({ x: (x - size / 2) / travel, y: -(y - size / 2) / travel });
  const gesture = usePointers({
    down: (id, point) => grab(id, offset(point)),
    move: (id, point) => move(id, offset(point)),
    up: (id) => release(id),
  });

  // Under the finger at once, back to the centre in a moment
  const at = useRef(new Animated.ValueXY()).current;
  useEffect(() => {
    const to = { x: knob.x * travel, y: -knob.y * travel };
    if (active) {
      at.setValue(to);
    } else {
      Animated.timing(at, { toValue: to, duration: SPRING_MS, useNativeDriver: true }).start();
    }
  }, [at, knob, active, travel]);

  return (
    <View
      style={styles.place}
      onLayout={({ nativeEvent: { layout } }) =>
        setSize(Math.max(0, Math.floor(Math.min(layout.height - LABEL_HEIGHT - 4, layout.width - MARGIN))))
      }
    >
      {size > 0 && (
        <GestureDetector gesture={gesture}>
          <View
            collapsable={false}
            accessible
            accessibilityLabel={`Joystick ${label}`}
            accessibilityState={{ disabled }}
            style={{ width: size, height: size }}
          >
            <Track axes={axes} theme={theme} />
            <Animated.View
              pointerEvents="none"
              style={[
                styles.knob,
                { width: size * KNOB_PLACE, height: size * KNOB_PLACE, transform: at.getTranslateTransform() },
              ]}
            >
              <Knob active={active} disabled={disabled} theme={theme} />
            </Animated.View>
          </View>
        </GestureDetector>
      )}
      <Text style={[styles.label, { color: theme.textMuted }]}>{label}</Text>
    </View>
  );
}

// The pad, 100 across: round, or a rail along its only axis
function Track({ axes, theme }: { axes: JoystickProps['axes']; theme: Theme }) {
  const line = { stroke: theme.border, strokeWidth: 0.7 };
  const rail = { fill: 'url(#pad)', stroke: theme.borderStrong, strokeWidth: 0.7, rx: 13, ry: 13 };
  return (
    <Svg width="100%" height="100%" viewBox="0 0 100 100" pointerEvents="none">
      <Defs>
        <RadialGradient id="pad" cx="50%" cy="42%" r="60%">
          <Stop offset="0" stopColor={theme.surface3} />
          <Stop offset="1" stopColor={theme.surface2} />
        </RadialGradient>
      </Defs>
      {axes === 'xy' && (
        <>
          <Circle cx={50} cy={50} r={49.5} fill="url(#pad)" stroke={theme.borderStrong} strokeWidth={0.7} />
          <Circle cx={50} cy={50} r={34} fill="none" stroke={theme.borderStrong} strokeWidth={0.7} strokeDasharray="2 2" />
        </>
      )}
      {axes === 'x' && <Rect x={0.5} y={37} width={99} height={26} {...rail} />}
      {axes === 'y' && <Rect x={37} y={0.5} width={26} height={99} {...rail} />}
      {axes !== 'y' && <Line x1={12} y1={50} x2={88} y2={50} {...line} />}
      {axes !== 'x' && <Line x1={50} y1={12} x2={50} y2={88} {...line} />}
    </Svg>
  );
}

function Knob({ active, disabled, theme }: { active: boolean; disabled: boolean; theme: Theme }) {
  return (
    <Svg width="100%" height="100%" viewBox="-4 -4 40 40">
      <Defs>
        <RadialGradient id="knob" cx="35%" cy="30%" r="75%">
          <Stop offset="0" stopColor="#8db6ff" />
          <Stop offset="0.6" stopColor={theme.accent} />
          <Stop offset="1" stopColor={theme.accentStrong} />
        </RadialGradient>
      </Defs>
      {active && <Circle cx={16} cy={16} r={20} fill={theme.accentSoft} />}
      <Circle cx={16} cy={16} r={16} fill={disabled ? theme.borderStrong : 'url(#knob)'} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  place: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4 },
  knob: { position: 'absolute', left: `${50 - KNOB_PLACE * 50}%`, top: `${50 - KNOB_PLACE * 50}%` },
  label: { height: LABEL_HEIGHT, fontFamily: MONO, fontSize: 11 },
});
