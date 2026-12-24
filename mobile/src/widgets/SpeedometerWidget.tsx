// The page's Speedometer (src/client/widgets/speedometer), drawn natively

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { Circle, G, Line, Path, Svg, Text as SvgText } from 'react-native-svg';

import { DIAL_END, DIAL_START, dialAngle, formatSpeed, scaleTicks } from '../../../src/client/widgets/speedometer/model.ts';
import { speedometer, useSpeed, type SpeedometerConfig } from '../../../src/client/widgets/speedometer/speedometer.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { MONO, useTheme, type Theme } from '../theme.ts';

// As the page's dial, in the same units
const WIDTH = 200;
const HEIGHT = 172;
const CX = 100;
const CY = 98;
const R = 72;
// From one command to the next
const EASE_MS = 120;

function polar(angle: number, radius: number): [number, number] {
  const radians = (angle * Math.PI) / 180;
  return [CX + radius * Math.sin(radians), CY - radius * Math.cos(radians)];
}

function arc(to: number): string {
  const [x1, y1] = polar(DIAL_START, R);
  const [x2, y2] = polar(to, R);
  return `M${x1} ${y1}A${R} ${R} 0 ${to - DIAL_START > 180 ? 1 : 0} 1 ${x2} ${y2}`;
}

// What does not move
const Scale = memo(function Scale({ max, theme }: { max: number; theme: Theme }) {
  const ticks = useMemo(() => scaleTicks(max), [max]);
  const tick = (value: number, major: boolean) => {
    const angle = dialAngle(value, max);
    const [x1, y1] = polar(angle, R - 9);
    const [x2, y2] = polar(angle, R - (major ? 19 : 14));
    const [lx, ly] = polar(angle, R + 15);
    return (
      <G key={`${major}-${value}`}>
        <Line x1={x1} y1={y1} x2={x2} y2={y2} stroke={major ? theme.text : theme.textMuted} strokeWidth={major ? 2 : 1} />
        {major && (
          <SvgText x={lx} y={ly + 3.5} fill={theme.textMuted} fontSize={10} textAnchor="middle">
            {String(value)}
          </SvgText>
        )}
      </G>
    );
  };
  return (
    <>
      <Path d={arc(DIAL_END)} fill="none" stroke={theme.surface3} strokeWidth={10} />
      {ticks.minor.map((value) => tick(value, false))}
      {ticks.major.map((value) => tick(value, true))}
    </>
  );
});

function Dial({ speed, max }: { speed: number; max: number }) {
  const theme = useTheme();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const scale = Math.min(size.width / WIDTH, size.height / HEIGHT);
  const angle = dialAngle(speed, max);
  const over = Math.abs(speed) > max;
  const text = formatSpeed(speed, max);

  // Eased by Android, whatever JavaScript is doing
  const needle = useRef(new Animated.Value(angle)).current;
  useEffect(() => {
    Animated.timing(needle, { toValue: angle, duration: EASE_MS, easing: Easing.linear, useNativeDriver: true }).start();
  }, [needle, angle]);
  const rotate = needle.interpolate({ inputRange: [-360, 360], outputRange: ['-360deg', '360deg'] });

  return (
    <View
      style={styles.dial}
      accessible
      accessibilityLabel={`${text} m/s`}
      onLayout={({ nativeEvent }) => setSize({ width: nativeEvent.layout.width, height: nativeEvent.layout.height })}
    >
      {scale > 0 && (
        <View style={{ width: WIDTH * scale, height: HEIGHT * scale }}>
          <Svg width="100%" height="100%" viewBox={`0 0 ${WIDTH} ${HEIGHT}`}>
            <Scale max={max} theme={theme} />
            {angle - DIAL_START > 0.5 && (
              <Path d={arc(angle)} fill="none" stroke={over ? theme.danger : theme.accent} strokeWidth={10} />
            )}
            <SvgText
              x={CX}
              y={150}
              fill={over ? theme.danger : theme.text}
              fontSize={26}
              fontWeight="600"
              textAnchor="middle"
            >
              {text}
            </SvgText>
            <SvgText x={CX} y={166} fill={theme.textMuted} fontSize={11} textAnchor="middle">
              m/s
            </SvgText>
          </Svg>
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: (CX - R) * scale,
              top: (CY - R) * scale,
              width: 2 * R * scale,
              height: 2 * R * scale,
              transform: [{ rotate }],
            }}
          >
            <Svg width="100%" height="100%" viewBox={`0 0 ${2 * R} ${2 * R}`}>
              <Path d={`M${R - 3.5} ${R}L${R} 16L${R + 3.5} ${R}Z`} fill={theme.text} />
              <Circle cx={R} cy={R} r={7} fill={theme.text} />
            </Svg>
          </Animated.View>
        </View>
      )}
    </View>
  );
}

function SpeedometerWidget({ config }: WidgetProps<SpeedometerConfig>) {
  const theme = useTheme();
  const { motion, problem } = useSpeed(config);
  const max = Math.max(0.01, config.maxSpeed);
  return (
    <View style={styles.widget}>
      <Dial speed={motion.speed} max={max} />
      <Text
        style={[styles.readout, { color: problem?.error ? theme.danger : theme.textMuted }]}
        numberOfLines={problem ? 3 : 1}
      >
        {problem ? problem.text : `ω ${motion.turn.toFixed(2)} rad/s  ${config.topic.trim()}`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  widget: { flex: 1, alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 10 },
  dial: { flex: 1, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  readout: { fontFamily: MONO, fontSize: 11, textAlign: 'center' },
});

export const speedometerWidget = defineWidget<SpeedometerConfig>({ ...speedometer, component: SpeedometerWidget });
