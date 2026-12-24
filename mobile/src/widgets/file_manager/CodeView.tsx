// A text file read on a phone: its lines numbered and highlighted, those too
// long folded, or, not wrapped, scrolled sideways. A touch puts the caret
// there. Rows are all of one height: any is gone to, of a file of any length.

import { forwardRef, memo, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { type FlatList, type GestureResponderEvent, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  firstMatchFrom,
  foldLines,
  Highlighter,
  linePieces,
  offsetAt,
  rowOf,
  rowPieces,
  visualColumn,
  type CodeRow,
  type Match,
  type Piece,
} from '../../../../src/client/widgets/file_manager/code_view.ts';
import type { Language } from '../../../../src/client/widgets/file_manager/highlight.ts';
import { lineAt } from '../../../../src/client/widgets/file_manager/text_edit.ts';
import { List } from '../../parts.tsx';
import { MONO, useTheme } from '../../theme.ts';
import { CURRENT_MATCH, MATCH, useTokenStyles } from './parts.tsx';

export const LINE = PixelRatio.roundToNearestPixel(20);
export const FONT = 12.5;
const PAD = 8;
// Measured by
const SAMPLE = '0'.repeat(100);
// Of a line not folded, drawn at most: minified files have lines of megabytes
const MAX_COLUMNS = 2000;

export interface CodeViewHandle {
  // Scrolls to the offset
  reveal: (offset: number) => void;
}

export interface CodeViewProps {
  text: string;
  lines: readonly string[];
  // The offsets where they start
  starts: readonly number[];
  language: Language;
  wrap: boolean;
  matches: readonly Match[];
  current: number;
  // Its line is lit; shown first
  caret: number;
  onTouch: (offset: number) => void;
}

interface RowProps {
  row: CodeRow;
  pieces: Piece[];
  lit: boolean;
  gutter: number;
  onPress: (row: CodeRow, x: number) => void;
}

const Row = memo(
  function Row({ row, pieces, lit, gutter, onPress }: RowProps) {
    const theme = useTheme();
    const tokens = useTokenStyles();
    return (
      <Pressable
        accessible={false}
        style={[styles.touched, lit && { backgroundColor: theme.surface3 }]}
        onPress={(event: GestureResponderEvent) => onPress(row, event.nativeEvent.locationX - gutter - PAD)}
      >
        <View pointerEvents="none" style={styles.row}>
          <Text style={[styles.code, styles.number, { width: gutter, color: lit ? theme.text : theme.textMuted, borderColor: theme.border }]}>
            {row.from === 0 ? row.line + 1 : ''}
          </Text>
          <Text numberOfLines={1} ellipsizeMode="clip" style={[styles.code, styles.text, { color: theme.text }]}>
            {pieces.map(({ at, text, token, match, current }) => (
              <Text key={at} style={[token !== '' && tokens[token], match && (current ? CURRENT_MATCH : MATCH)]}>
                {text}
              </Text>
            ))}
          </Text>
        </View>
      </Pressable>
    );
  },
  (a, b) =>
    a.lit === b.lit &&
    a.gutter === b.gutter &&
    a.onPress === b.onPress &&
    a.row.line === b.row.line &&
    a.row.from === b.row.from &&
    a.pieces.length === b.pieces.length &&
    a.pieces.every((piece, index) => {
      const other = b.pieces[index];
      return piece.text === other.text && piece.token === other.token && piece.match === other.match && piece.current === other.current;
    }),
);

export const CodeView = forwardRef<CodeViewHandle, CodeViewProps>(function CodeView(
  { text, lines, starts, language, wrap, matches, current, caret, onTouch },
  ref,
) {
  const [width, setWidth] = useState(0);
  const [character, setCharacter] = useState(0);
  const [highlighter] = useState(() => new Highlighter());
  const list = useRef<FlatList<CodeRow>>(null);
  // The offset at the top, kept there as the rows change
  const top = useRef<number | null>(null);

  const gutter = Math.ceil(character * (String(lines.length).length + 1)) + PAD;
  const measured = width > 0 && character > 0;
  const columns = !measured ? 0 : wrap ? Math.max(8, Math.floor((width - gutter - 2 * PAD) / character)) : Infinity;
  const rows = useMemo(() => (columns > 0 ? foldLines(lines, columns) : []), [lines, columns]);
  // Not folded, as wide as the longest line
  const wide = useMemo(() => {
    if (wrap || !measured) {
      return width;
    }
    const longest = lines.reduce((most, line) => (line.length > most.length ? line : most), '');
    return Math.max(width, gutter + 2 * PAD + (visualColumn(longest.slice(0, MAX_COLUMNS), MAX_COLUMNS) + 1) * character);
  }, [wrap, measured, lines, width, gutter, character]);

  const rowAt = (offset: number) => {
    const line = lineAt(starts, offset);
    return rowOf(rows, line, offset - starts[line]);
  };
  useImperativeHandle(ref, () => ({
    reveal: (offset) => {
      if (rows.length > 0) {
        list.current?.scrollToIndex({ index: rowAt(offset), viewPosition: 0.35, animated: false });
      }
    },
  }));

  const latest = useRef({ lines, starts, rows, character, onTouch });
  latest.current = { lines, starts, rows, character, onTouch };
  const press = useCallback((row: CodeRow, x: number) => {
    const now = latest.current;
    now.onTouch(now.starts[row.line] + offsetAt(now.lines[row.line] ?? '', row, Math.max(0, x / now.character)));
  }, []);

  const caretLine = lineAt(starts, caret);
  const code = rows.length > 0 && (
    <List<CodeRow>
      // Folded otherwise, or not: other rows
      key={`${columns}`}
      ref={list}
      data={rows}
      style={{ width: wide }}
      getItemLayout={(_, index) => ({ length: LINE, offset: LINE * index, index })}
      initialScrollIndex={Math.max(0, rowAt(top.current ?? caret) - (top.current === null ? 6 : 0))}
      initialNumToRender={40}
      windowSize={7}
      maxToRenderPerBatch={40}
      keyExtractor={({ line, from }) => `${line}:${from}`}
      extraData={[matches, current, caretLine, language, text]}
      scrollEventThrottle={64}
      onScroll={({ nativeEvent: { contentOffset } }) => {
        const row = rows[Math.min(rows.length - 1, Math.max(0, Math.round(contentOffset.y / LINE)))];
        top.current = starts[row.line] + row.from;
      }}
      renderItem={({ item }) => {
        const start = starts[item.line];
        const line = lines[item.line];
        const pieces = linePieces(line, start, highlighter.spans(language, lines, item.line), matches, current, firstMatchFrom(matches, start));
        return <Row row={item} pieces={rowPieces(line, pieces, item, MAX_COLUMNS)} lit={item.line === caretLine} gutter={gutter} onPress={press} />;
      }}
    />
  );
  return (
    <View style={styles.whole} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <View style={styles.measure} pointerEvents="none">
        <Text style={styles.code} onLayout={({ nativeEvent }) => setCharacter(nativeEvent.layout.width / SAMPLE.length)}>
          {SAMPLE}
        </Text>
      </View>
      {wrap ? (
        code
      ) : (
        <ScrollView horizontal nestedScrollEnabled contentContainerStyle={{ width: wide }}>
          {code}
        </ScrollView>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  whole: { flex: 1, overflow: 'hidden' },
  // As wide as it needs, out of sight
  measure: { position: 'absolute', width: 4000, opacity: 0, flexDirection: 'row' },
  touched: { height: LINE },
  row: { flex: 1, flexDirection: 'row' },
  code: { fontFamily: MONO, fontSize: FONT, lineHeight: LINE, includeFontPadding: false },
  number: { paddingRight: PAD, textAlign: 'right', borderRightWidth: StyleSheet.hairlineWidth },
  text: { flex: 1, paddingHorizontal: PAD },
});
