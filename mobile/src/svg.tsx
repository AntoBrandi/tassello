// The page's icons (src/client/icons.tsx), drawn natively: what they return is
// SVG's elements, each made the phone's

import { Children, cloneElement, createElement, isValidElement, type ComponentType, type ReactNode, type SVGProps } from 'react';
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
  const children = Children.map(node.props.children as ReactNode, (child, i) => native(child, i));
  if (typeof node.type !== 'string') {
    // A fragment
    return cloneElement(node, { key: node.key ?? key }, children);
  }
  const component = NATIVE[node.type];
  if (!component) {
    return null;
  }
  const props = Object.fromEntries(Object.entries(node.props).filter(([name]) => !NOT_NATIVE.has(name)));
  return createElement(component as ComponentType<Record<string, unknown>>, { ...props, key: node.key ?? key }, children);
}

// element: what one of the page's icons returns, e.g. SignalIcon({ signal })
export function drawn(element: ReactNode, color: string): ReactNode {
  const svg = native(element);
  return isValidElement<Record<string, unknown>>(svg) ? cloneElement(svg, { color }) : null;
}

export function Icon({ of, size = 18, color }: { of: PageIcon; size?: number; color: string }) {
  // They are plain functions, without hooks
  return drawn((of as (props: SVGProps<SVGSVGElement>) => ReactNode)({ width: size, height: size }), color);
}
