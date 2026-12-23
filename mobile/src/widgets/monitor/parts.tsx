// What the monitor's sheets share: sections, facts, a message, a definition

import { memo, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { ChevronDownIcon, ChevronRightIcon, CopyIcon } from '../../../../src/client/icons.tsx';
import { copy, useInterface } from '../../../../src/client/widgets/monitor/details.ts';
import { messageRows, useFolds } from '../../../../src/client/widgets/monitor/message_rows.ts';
import { IconButton, Scroll, Words, type Tone } from '../../parts.tsx';
import { Icon } from '../../svg.tsx';
import { MONO, useTheme, type Theme } from '../../theme.ts';

const INDENT = 12;

// Of the page's tones
export const TONES: Record<string, Tone> = { on: 'success', busy: 'accent', warn: 'warning', failed: 'danger', idle: 'muted' };

export function Pane({ children }: { children: ReactNode }) {
  return <Scroll contentContainerStyle={styles.pane}>{children}</Scroll>;
}

export function Missing({ text, error }: { text: string; error?: boolean }) {
  return (
    <Words tone={error ? 'danger' : 'muted'} style={styles.missing}>
      {text}
    </Words>
  );
}

export function Section({ title, detail, children }: { title: string; detail?: ReactNode; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <View style={styles.heading}>
        <Words bold size={13.5}>
          {title}
        </Words>
        {typeof detail === 'string' || typeof detail === 'number' ? (
          <Words size={12} tone="muted">
            {detail}
          </Words>
        ) : (
          detail
        )}
      </View>
      {children}
    </View>
  );
}

function valueColor(theme: Theme, kind: string): string {
  return kind === 'string' ? theme.success : kind === 'number' || kind === 'list' ? theme.accent : theme.warning;
}

// As ros2 topic echo prints it
export const MessageView = memo(function MessageView({ message }: { message: unknown }) {
  const theme = useTheme();
  const { folded, toggle } = useFolds();
  if (message === undefined) {
    return <Missing text="No such field in the message" />;
  }
  return (
    <View>
      {messageRows(message, folded).map((row) => {
        const words = (
          <Words mono size={12} selectable={row.open === null} style={styles.fills}>
            {row.note ? (
              <Words mono size={12} tone="muted">
                {row.note}
              </Words>
            ) : (
              <>
                {row.item ? `- [${row.label}] ` : row.label ? `${row.label}: ` : ''}
                {row.value && <Words style={{ color: valueColor(theme, row.value.kind), fontFamily: MONO, fontSize: 12 }}>{row.value.text}</Words>}
                {row.open === false && '…'}
              </>
            )}
          </Words>
        );
        const indent = { paddingLeft: row.depth * INDENT };
        return row.open === null ? (
          <View key={row.path} style={[styles.row, indent, styles.leaf]}>
            {words}
          </View>
        ) : (
          <Pressable
            key={row.path}
            accessibilityRole="button"
            accessibilityLabel={row.label}
            accessibilityState={{ expanded: row.open }}
            style={[styles.row, styles.folds, indent]}
            onPress={() => toggle(row.path)}
          >
            <Icon of={row.open ? ChevronDownIcon : ChevronRightIcon} size={13} color={theme.textMuted} />
            {words}
          </Pressable>
        );
      })}
    </View>
  );
});

export function NodeList({ nodes, self, empty }: { nodes: string[]; self: string; empty: string }) {
  return nodes.length === 0 ? (
    <Words tone="muted">{empty}</Words>
  ) : (
    nodes.map((node) => (
      <Words key={node} mono size={12.5} selectable>
        {node}
        {node === self && (
          <Words size={12} tone="muted">
            {'  this dashboard'}
          </Words>
        )}
      </Words>
    ))
  );
}

// ros2 interface show
export function Definition({ type }: { type: string }) {
  const { info, error } = useInterface(type || null);
  if (!type || error || !info) {
    return <Missing text={!type ? 'Its type is not known' : (error ?? 'Reading its definition…')} error={error !== null} />;
  }
  return (
    <Pane>
      <Section
        title={type}
        detail={info.text !== null && <IconButton icon={CopyIcon} size={32} label="Copy the definition" onPress={() => copy(info.text ?? '', 'the definition')} />}
      >
        {info.text !== null ? (
          <Scroll horizontal>
            <Words mono size={11.5} selectable>
              {info.text || '(no fields)'}
            </Words>
          </Scroll>
        ) : (
          <Words tone="muted">Its file was not found in the ROS packages sourced</Words>
        )}
      </Section>
    </Pane>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  pane: { gap: 12, padding: 14 },
  missing: { padding: 16 },
  section: { gap: 6 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 1.5 },
  leaf: { marginLeft: 17 },
  folds: { minHeight: 30 },
});
