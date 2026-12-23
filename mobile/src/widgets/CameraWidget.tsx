// The page's Camera (src/client/widgets/camera.ts), drawn natively

import { StyleSheet, Text, View } from 'react-native';

import { CameraIcon } from '../../../src/client/icons.tsx';
import { camera, useCamera, type CameraConfig } from '../../../src/client/widgets/camera.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { SurfaceView, useSurface } from '../surface.tsx';
import { Icon } from '../svg.tsx';
import { MONO } from '../theme.ts';

function CameraWidget({ config }: WidgetProps<CameraConfig>) {
  const surface = useSurface();
  const { overlay, info } = useCamera(config, surface);
  const color = overlay?.error ? '#ff8f8f' : '#9aa4b5';
  return (
    <View style={styles.camera}>
      <SurfaceView surface={surface} style={[StyleSheet.absoluteFill, { opacity: overlay && info ? 0.35 : 1 }]} />
      {overlay && (
        <View style={styles.overlay}>
          <Icon of={CameraIcon} size={28} color={color} />
          <Text style={[styles.overlayText, { color }]}>{overlay.text}</Text>
        </View>
      )}
      {config.showInfo && info && !overlay && <Text style={styles.info}>{info}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  camera: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 12 },
  overlayText: { fontSize: 12, textAlign: 'center' },
  info: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    color: '#e5e7eb',
    fontFamily: MONO,
    fontSize: 11,
  },
});

export const cameraWidget = defineWidget<CameraConfig>({ ...camera, component: CameraWidget });
