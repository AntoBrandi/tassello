// The page's icons (src/client/icons.tsx), drawn natively: what they return is
// SVG's elements, each made the phone's

import { Children, cloneElement, createElement, Fragment, isValidElement, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { Circle, Ellipse, G, Line, Path, Polygon, Polyline, Rect, Svg } from 'react-native-svg';

export type PageIcon = ComponentType<SVGProps<SVGSVGElement>>;

const NATIVE: Record<string, ComponentType<never>> = {
  svg: Svg,
  g: G,
  path: Path,
  rect: Rect,
  circle: Circle,
  ellipse: Ellipse,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
} as unknown as Record<string, ComponentType<never>>;

// Of the page only: class names, what screen readers are told
const NOT_NATIVE = new Set(['className', 'aria-hidden', 'aria-label', 'role', 'children']);

function native(node: ReactNode, key?: number): ReactNode {
  if (!isValidElement<Record<string, unknown>>(node)) {
    return null;
  }
  if (typeof node.type === 'function' && !(node.type.prototype as { isReactComponent?: object } | undefined)?.isReactComponent) {
    // An icon: a plain function, without hooks
    return native((node.type as (props: object) => ReactNode)(node.props), key);
  }
  const children = Children.map(node.props.children as ReactNode, (child, i) => native(child, i));
  if (node.type === Fragment) {
    return cloneElement(node, { key: node.key ?? key }, children);
  }
  if (typeof node.type !== 'string') {
    // The phone's already, a plugin's
    return cloneElement(node, { key: node.key ?? key });
  }
  const component = NATIVE[node.type];
  if (!component) {
    return null;
  }
  const props = Object.fromEntries(Object.entries(node.props).filter(([name]) => !NOT_NATIVE.has(name)));
  return createElement(component as ComponentType<Record<string, unknown>>, { ...props, key: node.key ?? key }, children);
}

// element: one of the page's icons, <SignalIcon signal={3} />; of its own size
// if none is given
export function drawn(element: ReactNode, color: string, size?: number): ReactNode {
  const svg = native(element);
  return isValidElement<Record<string, unknown>>(svg)
    ? cloneElement(svg, size === undefined ? { color } : { color, width: size, height: size })
    : null;
}

export function Icon({ of: Of, size = 18, color }: { of: PageIcon; size?: number; color: string }) {
  return drawn(<Of />, color, size);
}
