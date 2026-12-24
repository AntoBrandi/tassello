// tassello/gl, the app's (tsconfig.json: paths): a view to draw in through
// WebGL 2, over OpenGL ES 3

import type { ReactElement } from 'react';
import type { LayoutChangeEvent, StyleProp, ViewStyle } from 'react-native';

// endFrameEXP: shows what was drawn. Images are given as { width, height, data }.
export type PhoneGl = WebGL2RenderingContext & { endFrameEXP(): void };

export declare function GlSurface(props: {
  style?: StyleProp<ViewStyle>;
  // Each time the view gets a surface: what was made with the one before is gone
  onContext: (gl: PhoneGl) => void;
  // This phone does not draw in 3D
  onFailed?: (message: string) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}): ReactElement;
