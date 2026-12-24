// An image of the robot on a phone, over the panels: maps (PGM) with their
// cells square

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';

import { MoreIcon } from '../../../../src/client/icons.tsx';
import { useApi } from '../../../../src/client/target.tsx';
import type { FileManager } from '../../../../src/client/widgets/file_manager/file_manager.ts';
import { baseName } from '../../../../src/client/widgets/file_manager/model.ts';
import type { ImageTab } from '../../../../src/client/widgets/file_manager/session.ts';
import type { RobotImage } from '../../context2d.ts';
import { Menu } from '../../fields.tsx';
import { useRobotImage } from '../../files.ts';
import { Message } from '../../panels/Reached.tsx';
import { IconButton, Words } from '../../parts.tsx';
import { usePointers } from '../../pointers.ts';
import { Sheet } from '../../sheet.tsx';
import { SurfaceView, useSurface } from '../../surface.tsx';
import { PictureView } from './picture_view.ts';

// Two touches this close, in time and place, are one gesture
const TWICE_MS = 300;
const TWICE_PX = 24;

function Picture({ image, name, sharp }: { image: RobotImage; name: string; sharp: boolean }) {
  const surface = useSurface();
  const [width, height] = [image.width, image.height];
  const view = useMemo(() => new PictureView({ width, height }), [width, height]);
  const paint = () =>
    surface.draw((context, _width, _height, ratio) => {
      const { x, y, k } = view.placed;
      // Its cells seen once they are larger than the screen's
      context.imageSmoothingEnabled = !sharp || k * ratio < 1;
      context.drawImage(image as unknown as ImageBitmap, x * ratio, y * ratio, width * k * ratio, height * k * ratio);
    });
  useLayoutEffect(paint, [surface, image, view, sharp]);
  const touched = useRef({ at: 0, x: 0, y: 0, moved: false });
  const gesture = usePointers({
    down: (id, point) => {
      view.down(id, point);
      const now = Date.now();
      const { at, x, y, moved } = touched.current;
      if (!moved && now - at < TWICE_MS && Math.hypot(point.x - x, point.y - y) < TWICE_PX) {
        view.toggle(point);
        paint();
        touched.current = { ...point, at: 0, moved: false };
      } else {
        touched.current = { ...point, at: now, moved: false };
      }
    },
    move: (id, point) => {
      if (Math.hypot(point.x - touched.current.x, point.y - touched.current.y) > TWICE_PX) {
        touched.current.moved = true;
      }
      view.move(id, point);
      paint();
    },
    up: (id) => view.up(id),
  });
  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="image"
        accessibilityLabel={name}
        style={styles.fills}
        onLayout={({ nativeEvent: { layout } }) => {
          view.resize(layout.width, layout.height);
          paint();
        }}
      >
        <SurfaceView surface={surface} style={StyleSheet.absoluteFill} />
      </View>
    </GestureDetector>
  );
}

export function ImageSheet({ files, tab }: { files: FileManager; tab: ImageTab }) {
  const api = useApi();
  const [menu, setMenu] = useState(false);
  const { image, failed } = useRobotImage(api.fs.viewUrl(tab.path, String(tab.reads)));
  const name = baseName(tab.path);
  return (
    <Sheet
      title={name}
      open
      tall
      onClose={() => void files.close(tab)}
      tools={<IconButton icon={MoreIcon} label="More on the image" onPress={() => setMenu(true)} />}
    >
      {image ? (
        <>
          <Picture image={image} name={name} sharp={/\.(pgm|ppm|pnm)$/i.test(name)} />
          <Words size={12} tone="muted" style={styles.size}>
            {image.width} × {image.height}
          </Words>
        </>
      ) : (
        <Message text={failed ? 'This image cannot be shown: download it' : 'Reading…'} error={failed} />
      )}
      {menu && (
        <Menu
          title={name}
          open
          items={[
            { label: 'Download', run: () => files.download([tab.path]) },
            { label: 'Open as text', run: () => files.dispatch({ type: 'open', path: tab.path, kind: 'text' }) },
            ...files.tabMenu(tab),
          ]}
          onClose={() => setMenu(false)}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1, overflow: 'hidden' },
  size: { paddingHorizontal: 12, paddingVertical: 6 },
});
