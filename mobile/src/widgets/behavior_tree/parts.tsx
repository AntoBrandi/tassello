// What the behavior tree's views share on phones

import { StyleSheet } from 'react-native';

import type { BtNode } from '../../../../src/shared/protocol.ts';
import { kindIcon } from '../../../../src/client/widgets/behavior_tree/kinds.ts';
import { statusLabel, toneOf, type Tone } from '../../../../src/client/widgets/behavior_tree/model.ts';
import { Words } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { faded, useTheme, type Theme } from '../../theme.ts';

export function treeColor(theme: Theme, tone: Tone): string {
  switch (tone) {
    case 'running':
      return theme.warning;
    case 'success':
      return theme.success;
    case 'failure':
      return theme.danger;
    default:
      return theme.textMuted;
  }
}

// None for the nodes not in the tree file, whose kind is not known
export function KindIcon({ node, size = 14, color }: { node: Pick<BtNode, 'kind' | 'type'>; size?: number; color: string }) {
  const icon = kindIcon(node);
  return icon && <Icon of={icon} size={size} color={color} />;
}

export function StatusPill({ status }: { status: string }) {
  const theme = useTheme();
  const color = treeColor(theme, toneOf(status));
  return (
    <Words size={11} bold style={[styles.pill, { color, backgroundColor: faded(color, 0.16) }]}>
      {statusLabel(status)}
    </Words>
  );
}

const styles = StyleSheet.create({
  pill: { overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 1, borderRadius: 8 },
});
