// The page's Navigation (src/client/widgets/navigation), drawn natively

import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { FitIcon, FlagIcon, LocateIcon, MapIcon, NavigationIcon } from '../../../src/client/icons.tsx';
import {
  HINTS,
  navigation,
  useNavigation,
  type NavigationConfig,
  type NavigationReadout,
} from '../../../src/client/widgets/navigation/navigation.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { usePointers } from '../pointers.ts';
import { SurfaceView, useSurface } from '../surface.tsx';
import { Icon } from '../svg.tsx';
import { MONO, useTheme } from '../theme.ts';
import { OverlayButton } from './OverlayButton.tsx';

const READOUT_COLORS: Record<NavigationReadout['state'], string> = { live: '#e5e7eb', stale: '#f6c26b', error: '#ffbdbd' };

function NavigationWidget({ config }: WidgetProps<NavigationConfig>) {
  const theme = useTheme();
  const surface = useSurface();
  const map = useNavigation(config, surface);
  const gesture = usePointers({ down: map.pointerDown, move: map.pointerMove, up: map.pointerUp });
  const { missing, tool } = map;
  const color = missing?.error ? '#ffd0d0' : '#f1f3f6';
  return (
    <View style={[styles.navigation, { backgroundColor: theme.mapUnknown }]}>
      <GestureDetector gesture={gesture}>
        <View collapsable={false} accessible accessibilityLabel="Map" style={StyleSheet.absoluteFill}>
          <SurfaceView surface={surface} style={styles.surface} />
        </View>
      </GestureDetector>
      {missing && (
        <View pointerEvents="none" style={styles.missing}>
          <Icon of={MapIcon} size={28} color={color} />
          <Text style={[styles.missingText, { color }]}>{missing.text}</Text>
        </View>
      )}
      <View style={[styles.toolbar, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <OverlayButton
          icon={LocateIcon}
          label="Set the pose estimate"
          on={tool === 'pose'}
          onPress={() => map.toggleTool('pose')}
        />
        <OverlayButton
          icon={FlagIcon}
          label="Send a navigation goal"
          on={tool === 'goal'}
          onPress={() => map.toggleTool('goal')}
        />
        <View style={[styles.separator, { backgroundColor: theme.border }]} />
        <OverlayButton icon={FitIcon} label="Fit the map" onPress={map.fit} />
        <OverlayButton
          icon={NavigationIcon}
          label="Follow the robot"
          on={map.follow}
          disabled={!map.canFollow}
          onPress={map.toggleFollow}
        />
      </View>
      {tool && (
        <View pointerEvents="none" style={styles.hint}>
          <Text accessibilityLiveRegion="polite" style={styles.hintText}>
            {HINTS[tool]}
          </Text>
        </View>
      )}
      <View pointerEvents="none" style={styles.status}>
        {map.problems.map((problem) => (
          <Text key={problem} style={[styles.readout, { color: READOUT_COLORS.error }]}>
            {problem}
          </Text>
        ))}
        <Text numberOfLines={2} style={[styles.readout, styles.pose, { color: READOUT_COLORS[map.readout.state] }]}>
          {map.readout.text}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  navigation: { flex: 1, overflow: 'hidden' },
  surface: { flex: 1 },
  missing: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    padding: 12,
  },
  missingText: { fontSize: 12, textAlign: 'center' },
  toolbar: {
    position: 'absolute',
    top: 8,
    left: 8,
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderWidth: 1,
    borderRadius: 10,
    elevation: 2,
  },
  separator: { width: 1, marginVertical: 5, marginHorizontal: 3 },
  hint: { position: 'absolute', top: 62, left: 8, right: 8, alignItems: 'center' },
  hintText: {
    overflow: 'hidden',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: 'rgba(0, 0, 0, 0.68)',
    color: '#fff',
    fontSize: 12,
    textAlign: 'center',
  },
  status: { position: 'absolute', left: 8, right: 8, bottom: 8, alignItems: 'flex-start', gap: 4 },
  readout: {
    overflow: 'hidden',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    fontSize: 11,
  },
  pose: { fontFamily: MONO },
});

export const navigationWidget = defineWidget<NavigationConfig>({ ...navigation, component: NavigationWidget });
