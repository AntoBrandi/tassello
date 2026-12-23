// The page's Image Viewer (src/client/widgets/image.ts), drawn natively

import { useLayoutEffect } from 'react';
import { StyleSheet, View } from 'react-native';

import { fitImage } from '../../../src/client/widgets/camera.ts';
import { image as imageViewer, useImage, type ImageConfig } from '../../../src/client/widgets/image.ts';
import { defineWidget, type WidgetProps } from '../../../src/client/widgets/types.ts';
import { useRobotImage } from '../files.ts';
import { Message } from '../panels/Reached.tsx';
import { SurfaceView, useSurface } from '../surface.tsx';

function ImageWidget({ config }: WidgetProps<ImageConfig>) {
  const { url, version, problem } = useImage(config);
  const { image, failed } = useRobotImage(url, version);
  const surface = useSurface();
  useLayoutEffect(() => {
    surface.draw((context, width, height) => {
      if (image) {
        const at = fitImage(image, width, height, config.fit);
        context.drawImage(image as unknown as ImageBitmap, at.x, at.y, at.width, at.height);
      }
    });
  }, [surface, image, config.fit]);
  if (problem) {
    return <Message text={problem.text} error={problem.error} />;
  }
  return (
    <View style={styles.whole} accessible accessibilityRole="image" accessibilityLabel={config.image}>
      <SurfaceView surface={surface} style={StyleSheet.absoluteFill} />
      {failed && <Message text={`Cannot load ${config.image}`} error />}
    </View>
  );
}

const styles = StyleSheet.create({ whole: { flex: 1, overflow: 'hidden' } });

export const imageWidget = defineWidget<ImageConfig>({ ...imageViewer, component: ImageWidget });
