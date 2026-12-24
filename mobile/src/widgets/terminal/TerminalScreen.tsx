// The terminal's screen: one finger scrolls it, flung or not, two pinch the
// size of the text; a long touch selects, then its two handles. The keyboard
// types in a field that is not seen (typing.ts).

import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type Ref } from 'react';
import { Keyboard, PixelRatio, StyleSheet, TextInput, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { host } from 'tassello/host';

import type { TerminalColors } from '../../../../src/client/widgets/terminal/colours.ts';
import type { Point } from '../../../../src/client/widgets/affine.ts';
import { bringKeyboard, useAutoFocus } from '../../keyboard.ts';
import { usePointers } from '../../pointers.ts';
import { SurfaceView, useSurface } from '../../surface.tsx';
import type { PhoneEmulator, Position } from './emulator.ts';
import { cellOf, HANDLE, handlesOf, PADDING, paintTerminal } from './paint.ts';
import { Typing } from './typing.ts';

// Moved by more: not a tap, nor held
const SLOP = 8;
const HOLD_MS = 420;
// Of a finger, from a handle's middle
const REACH = 26;
// Flung: from this speed, down to that one, in the phone's units each ms
const FLING = { from: 0.3, to: 0.05 };

export interface ScreenHandle {
  // The phone's keyboard, there or away
  focus(on: boolean): void;
}

type Touch =
  // Not known yet: held, it selects
  | { kind: 'touch'; id: number; start: Point; timer: ReturnType<typeof setTimeout>; stopped: boolean }
  | { kind: 'scroll'; id: number; at: Point; partial: number; moves: { dy: number; time: number }[] }
  // offset: from the finger to what it holds
  | { kind: 'select'; id: number; offset: Point }
  | { kind: 'pinch'; distance: number; size: number }
  // Until every finger is lifted
  | { kind: 'done' };

export interface TerminalScreenProps {
  emulator: PhoneEmulator;
  // Called when it is to be painted again, by who made the emulator
  painter: { current: (() => void) | null };
  colors: TerminalColors;
  accent: string;
  size: number;
  onSize: (size: number) => void;
  // Shown, and touched: the other is behind it
  active: boolean;
  focused: boolean;
  // Once its size is known
  onReady: () => void;
  onTap: () => void;
  onFocus: (focused: boolean) => void;
  onType: (data: string) => void;
  // The keyboard comes with it
  autoFocus: boolean;
  ref?: Ref<ScreenHandle>;
}

export function TerminalScreen(props: TerminalScreenProps) {
  const { emulator, painter, colors, accent, size, active, focused, onReady } = props;
  const surface = useSurface();
  const ratio = PixelRatio.get();
  const cell = useMemo(() => cellOf(size * ratio), [size, ratio]);
  const latest = useRef(props);
  latest.current = props;
  const room = useRef({ width: 0, height: 0 });

  const paint = () =>
    surface.draw((context, width, height) =>
      paintTerminal(context, emulator, { size: size * ratio, cell, colors, handles: accent, focused }, width, height, ratio),
    );
  const fit = () => {
    const { width, height } = room.current;
    if (width > 0 && height > 0) {
      const inside = (length: number) => (length - 2 * PADDING) * ratio;
      emulator.resize(Math.floor(inside(width) / cell.width), Math.floor(inside(height) / cell.height));
      onReady();
    }
  };

  // Once a frame, however much is written
  useLayoutEffect(() => {
    if (!active) {
      return;
    }
    let frame = 0;
    painter.current = () => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        paint();
      });
    };
    fit();
    paint();
    return () => {
      cancelAnimationFrame(frame);
      painter.current = null;
    };
  }, [active, emulator, painter, cell, colors, accent, focused]);

  const touch = useRef<Touch | null>(null);
  const fling = useRef(0);
  const fingers = useRef(new Map<number, Point>());
  useEffect(
    () => () => {
      cancelAnimationFrame(fling.current);
      if (touch.current?.kind === 'touch') {
        clearTimeout(touch.current.timer);
      }
    },
    [],
  );

  const placeOf = ({ x, y }: Point) => {
    const within = (value: number, most: number) => Math.min(most, Math.max(0, Math.floor(value)));
    return {
      column: within(((x - PADDING) * ratio) / cell.width, emulator.cols - 1),
      row: within(((y - PADDING) * ratio) / cell.height, emulator.rows - 1),
    };
  };
  const positionOf = (point: Point): Position => {
    const { column, row } = placeOf(point);
    return { line: emulator.terminal.buffer.active.viewportY + row, column };
  };
  // By so much; what is left is less than a line. false: nothing further
  const scrollBy = (dy: number, at: Point): { rest: number; goesOn: boolean } => {
    const height = cell.height / ratio;
    const lines = Math.trunc(dy / height);
    return { rest: dy - lines * height, goesOn: lines === 0 || emulator.scroll(lines, placeOf(at)) };
  };
  const throwOn = (speed: number, at: Point) => {
    let [now, last, partial] = [speed, performance.now(), 0];
    const step = () => {
      const time = performance.now();
      const { rest, goesOn } = scrollBy(partial + now * (time - last), at);
      partial = rest;
      now *= 0.95 ** ((time - last) / 16);
      last = time;
      fling.current = goesOn && Math.abs(now) > FLING.to ? requestAnimationFrame(step) : 0;
    };
    fling.current = requestAnimationFrame(step);
  };

  const gesture = usePointers(
    {
      down(id, point) {
        fingers.current.set(id, point);
        const current = touch.current;
        if (current?.kind === 'touch') {
          clearTimeout(current.timer);
        }
        if (fingers.current.size === 2) {
          const [a, b] = [...fingers.current.values()];
          touch.current = { kind: 'pinch', distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), size };
          return;
        }
        if (fingers.current.size > 2) {
          touch.current = { kind: 'done' };
          return;
        }
        const stopped = fling.current !== 0;
        cancelAnimationFrame(fling.current);
        fling.current = 0;
        const { selected } = emulator;
        const handles = selected ? handlesOf(selected, emulator.terminal.buffer.active.viewportY, emulator.rows, cell, ratio) : [];
        // Of the nearest one
        const [held] = handles
          .map(({ end, x, y }) => ({ end, x: x / ratio, y: y / ratio, far: Math.hypot(x / ratio - point.x, y / ratio - point.y) }))
          .filter(({ far }) => far < REACH)
          .sort((a, b) => a.far - b.far);
        if (held) {
          emulator.grab(held.end);
          // The character it is under: the last one, for the end
          const half = cell.width / ratio / 2;
          const above = HANDLE + cell.height / ratio / 2;
          touch.current = { kind: 'select', id, offset: { x: held.x + (held.end === 'to' ? -half : half) - point.x, y: held.y - above - point.y } };
          return;
        }
        const timer = setTimeout(() => {
          emulator.selectWord(positionOf(point));
          touch.current = { kind: 'select', id, offset: { x: 0, y: 0 } };
        }, HOLD_MS);
        touch.current = { kind: 'touch', id, start: point, timer, stopped };
      },
      move(id, point) {
        fingers.current.set(id, point);
        let current = touch.current;
        if (current?.kind === 'pinch') {
          const [a, b] = [...fingers.current.values()];
          if (b) {
            const next = Math.round(current.size * (Math.hypot(a.x - b.x, a.y - b.y) / current.distance));
            if (next !== size) {
              latest.current.onSize(next);
            }
          }
          return;
        }
        if (current?.kind === 'touch' && Math.hypot(point.x - current.start.x, point.y - current.start.y) > SLOP) {
          clearTimeout(current.timer);
          current = touch.current = { kind: 'scroll', id, at: current.start, partial: 0, moves: [] };
        }
        if (current?.kind === 'scroll' && current.id === id) {
          const dy = current.at.y - point.y;
          const time = performance.now();
          current.at = point;
          current.moves = [...current.moves.filter((move) => time - move.time < 100), { dy, time }];
          current.partial = scrollBy(current.partial + dy, point).rest;
        } else if (current?.kind === 'select' && current.id === id) {
          const at = { x: point.x + current.offset.x, y: point.y + current.offset.y };
          // Past the top or the bottom: what is further
          if (at.y < 0 || at.y > room.current.height) {
            emulator.scroll(at.y < 0 ? -1 : 1, placeOf(at));
          }
          emulator.selectTo(positionOf(at));
        }
      },
      up(id, cancelled) {
        const point = fingers.current.get(id);
        fingers.current.delete(id);
        const current = touch.current;
        if (fingers.current.size > 0) {
          touch.current = { kind: 'done' };
          return;
        }
        touch.current = null;
        if (current?.kind === 'touch') {
          clearTimeout(current.timer);
          if (!cancelled && !current.stopped && point) {
            tapped(point);
          }
        } else if (current?.kind === 'scroll' && !cancelled && emulator.terminal.buffer.active.type === 'normal' && current.moves.length > 1) {
          const { moves, at } = current;
          const speed = moves.reduce((sum, { dy }) => sum + dy, 0) / Math.max(16, performance.now() - moves[0].time);
          if (Math.abs(speed) > FLING.from) {
            throwOn(speed, at);
          }
        }
      },
    },
    false,
    active,
  );

  const tapped = (point: Point) => {
    if (emulator.selected) {
      emulator.selectNone();
      return;
    }
    const link = emulator.linkAt(positionOf(point));
    if (link) {
      host.openUrl(link);
    } else if (!emulator.click(placeOf(point))) {
      latest.current.onTap();
    }
  };

  return (
    <GestureDetector gesture={gesture}>
      <View
        collapsable={false}
        accessible
        accessibilityLabel="The terminal’s screen"
        style={styles.screen}
        onLayout={({ nativeEvent: { layout } }) => {
          room.current = layout;
          if (active) {
            fit();
          }
        }}
      >
        <SurfaceView surface={surface} style={StyleSheet.absoluteFill} />
        {active && (
          <TypedInput
            ref={props.ref}
            autoFocus={props.autoFocus}
            onType={(data) => latest.current.onType(data)}
            onFocus={(on) => latest.current.onFocus(on)}
          />
        )}
      </View>
    </GestureDetector>
  );
}

function TypedInput({ ref, autoFocus, onType, onFocus }: Pick<TerminalScreenProps, 'ref' | 'autoFocus' | 'onType' | 'onFocus'>) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const typing = useMemo(() => new Typing(), []);
  const [text, setText] = useState(typing.text);
  useImperativeHandle(
    ref,
    () => ({
      focus: (on) => (on ? bringKeyboard(input.current) : input.current?.blur()),
    }),
    [],
  );
  const asking = useAutoFocus(input, autoFocus);
  // Put away by the phone's back button, it would not come back
  useEffect(() => {
    const listener = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => listener.remove();
  }, []);
  return (
    <TextInput
      ref={input}
      value={text}
      onChangeText={(next) => {
        const data = typing.change(next);
        setText(typing.text);
        if (data) {
          onType(data);
        }
      }}
      // Enter is typed as any other key: a field of one line puts the keyboard
      // away at a keyboard's own
      multiline
      submitBehavior="newline"
      onFocus={() => onFocus(true)}
      onBlur={() => asking.current || onFocus(false)}
      accessibilityLabel="Typed in the terminal"
      // Each key as it is pressed: no word is guessed, or put right
      keyboardType="visible-password"
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      importantForAutofill="no"
      disableFullscreenUI
      contextMenuHidden
      caretHidden
      underlineColorAndroid="transparent"
      style={styles.input}
    />
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, overflow: 'hidden' },
  input: { position: 'absolute', left: 0, bottom: 0, width: 1, height: 1, padding: 0, opacity: 0 },
});
