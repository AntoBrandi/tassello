// The terminal widget's view: xterm.js, on a terminal of the robot (link.ts)
//
// On touch screens, the extra keys (ExtraKeys.tsx) are under it, and while
// typing it fills the screen above the on-screen keyboard, the keys right
// above it, as Termux does. Pinching changes the size of the text, as the
// toolbar does, for this device.

import '@xterm/xterm/css/xterm.css';

import { FitAddon } from '@xterm/addon-fit';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';

import { TERMINAL_SCROLLBACK } from '../../../shared/protocol.ts';
import { scopedKey } from '../../../shared/robots.ts';
import { Modal } from '../../dialogs.tsx';
import {
  ClipboardIcon,
  KeyboardIcon,
  MaximizeIcon,
  MinimizeIcon,
  RefreshIcon,
  TextLargerIcon,
  TextSmallerIcon,
} from '../../icons.tsx';
import { useConnection, useTarget } from '../../target.tsx';
import { DARK, LIGHT } from './colours.ts';
import { ExtraKeys } from './ExtraKeys.tsx';
import { keySequence, parseKeys, type ExtraKey } from './keys.ts';
import { ending, headline } from './link.ts';
import { useModifiers } from './modifiers.ts';
import type { TerminalConfig } from './terminal.ts';
import { TEXT_SIZES, useTextSize } from './text_size.ts';
import { useTerminalLink } from './use_link.ts';

// The on-screen keyboard is open when it takes this much of the window
const KEYBOARD_MIN_PX = 120;

function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = window.matchMedia(query);
      list.addEventListener('change', listener);
      return () => list.removeEventListener('change', listener);
    },
    () => window.matchMedia(query).matches,
  );
}

// The part of the page in sight, which the on-screen keyboard shrinks, while
// active; null otherwise, or if the browser cannot tell
function useVisualViewport(active: boolean) {
  const [rect, setRect] = useState<{
    top: number;
    left: number;
    width: number;
    height: number;
    keyboard: boolean;
  } | null>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) {
      setRect(null);
      return;
    }
    const update = () =>
      setRect({
        top: viewport.offsetTop,
        left: viewport.offsetLeft,
        width: viewport.width,
        height: viewport.height,
        keyboard: window.innerHeight - viewport.height * viewport.scale > KEYBOARD_MIN_PX,
      });
    update();
    viewport.addEventListener('resize', update);
    viewport.addEventListener('scroll', update);
    return () => {
      viewport.removeEventListener('resize', update);
      viewport.removeEventListener('scroll', update);
    };
  }, [active]);
  return rect;
}

// navigator.clipboard is for secure pages only (https, localhost)
function canReadClipboard(): boolean {
  return window.isSecureContext && typeof navigator.clipboard?.readText === 'function';
}

function PasteDialog({ onPaste, onClose }: { onPaste: (text: string, enter: boolean) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [enter, setEnter] = useState(false);
  return (
    <Modal title="Paste into the terminal" onClose={onClose}>
      <form
        className="modal-body"
        onSubmit={(event) => {
          event.preventDefault();
          onPaste(text, enter);
        }}
      >
        <textarea
          autoFocus
          value={text}
          rows={5}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          placeholder="Paste or type here"
          onChange={(event) => setText(event.target.value)}
        />
        <label className="toggle">
          <input type="checkbox" checked={enter} onChange={(event) => setEnter(event.target.checked)} />
          <span className="toggle-switch" aria-hidden="true" />
          <span className="field-label">Then press Enter</span>
        </label>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="button primary" disabled={!text}>
            Paste
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function TerminalView({
  config,
  panelId,
  widgetId,
  editing,
}: {
  config: TerminalConfig;
  panelId: string;
  widgetId: string;
  editing: boolean;
}) {
  const { hostname } = useConnection();
  const { link, state, connected } = useTerminalLink(scopedKey(`tassello.terminal:${panelId}/${widgetId}`, useTarget(), 'target'));
  // The latest, for the terminal
  const linkRef = useRef(link);
  linkRef.current = link;
  const screenRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  // Sent by the extra keys: as they are
  const bypassRef = useRef(false);
  const { modifiers, states } = useModifiers();
  const [fontSize, setFontSize] = useTextSize(panelId, widgetId, config.fontSize);
  const [maximized, setMaximized] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pasting, setPasting] = useState(false);
  const touch = useMediaQuery('(pointer: coarse)');
  const light = useMediaQuery('(prefers-color-scheme: light)');
  const theme = config.theme === 'light' || (config.theme === 'auto' && light) ? LIGHT : DARK;
  const rows = useMemo(() => parseKeys(config.keys), [config.keys]);
  const showKeys = config.extraKeys === 'always' || (config.extraKeys === 'touch' && touch);
  const typing = touch && focused && config.fullScreenTyping && !editing;
  const viewport = useVisualViewport(maximized || typing);
  const filled = maximized || (typing && viewport?.keyboard === true);

  // The terminal, for the widget's life
  useEffect(() => {
    const fit = new FitAddon();
    const term = new Terminal({
      fontFamily: getComputedStyle(document.documentElement).getPropertyValue('--mono').trim() || 'monospace',
      fontSize,
      scrollback: TERMINAL_SCROLLBACK,
      cursorBlink: true,
      theme,
      macOptionIsMeta: true,
      allowProposedApi: true,
    });
    term.loadAddon(fit);
    term.loadAddon(new WebLinksAddon());
    term.open(screenRef.current!);
    termRef.current = term;
    fitRef.current = fit;

    term.onData((data) => linkRef.current.send(bypassRef.current ? data : modifiers.apply(data)));
    term.onTitleChange((title) => linkRef.current.retitle(title));
    // Copy: Ctrl+C with text selected (else it interrupts), Ctrl+Shift+C;
    // paste: Ctrl+Shift+V, the browser's. Ctrl+V stays the shell's.
    term.attachCustomKeyEventHandler((event) => {
      if (event.type !== 'keydown' || !event.ctrlKey || event.altKey || event.metaKey) {
        return true;
      }
      const key = event.key.toLowerCase();
      if (key === 'c' && (event.shiftKey || term.hasSelection())) {
        if (term.hasSelection()) {
          // The terminal puts its selection in the copy
          document.execCommand('copy');
          term.clearSelection();
        }
        event.preventDefault();
        return false;
      }
      return !(key === 'v' && event.shiftKey);
    });

    term.onResize(() => linkRef.current.resized(term));
    const textarea = term.textarea;
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    textarea?.addEventListener('focus', onFocus);
    textarea?.addEventListener('blur', onBlur);

    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (screenRef.current?.clientWidth && screenRef.current.clientHeight) {
          fit.fit();
        }
      });
    });
    observer.observe(screenRef.current!);
    fit.fit();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      textarea?.removeEventListener('focus', onFocus);
      textarea?.removeEventListener('blur', onBlur);
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
    // Its options change below
  }, []);

  // The robot's terminal: opened again when the widget's command or folder
  // change, which restarts it
  useEffect(
    () => link.open({ command: config.command, folder: config.folder }, termRef.current!),
    [link, config.command, config.folder],
  );

  useEffect(() => {
    const term = termRef.current!;
    term.options.theme = theme;
  }, [theme]);

  useEffect(() => {
    const term = termRef.current!;
    term.options.fontSize = fontSize;
    fitRef.current?.fit();
  }, [fontSize]);

  // Edit mode: shown, not typed in
  useEffect(() => {
    const term = termRef.current!;
    term.options.disableStdin = editing;
    if (editing) {
      term.blur();
    }
  }, [editing]);

  // Touching the screen: one finger scrolls, as a mouse's wheel does (the
  // scrollback, or the program's own scrolling: less, htop), flung or not;
  // two pinch the size of the text
  useEffect(() => {
    const screen = screenRef.current!;
    let touching:
      | { kind: 'scroll'; x: number; y: number; moves: { dy: number; time: number }[] }
      | { kind: 'pinch'; distance: number; size: number }
      | null = null;
    let fling = 0;
    // Scrolled by less than a line, so far
    let partial = 0;
    const distance = (touches: TouchList) =>
      Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
    const scroll = (dy: number, x: number, y: number) => {
      const term = termRef.current;
      const rows = term?.element?.querySelector('.xterm-screen');
      if (!term || !rows) {
        return;
      }
      if (term.buffer.active.type === 'normal' && term.modes.mouseTrackingMode === 'none') {
        // The scrollback
        const cell = rows.clientHeight / term.rows;
        partial += dy;
        const lines = Math.trunc(partial / cell);
        if (lines) {
          term.scrollLines(lines);
          partial -= lines * cell;
        }
      } else {
        // The program's: a mouse's wheel, which the terminal turns into its
        // arrow keys or mouse reports
        const init = { deltaY: dy, deltaMode: WheelEvent.DOM_DELTA_PIXEL, clientX: x, clientY: y };
        rows.dispatchEvent(new WheelEvent('wheel', { ...init, bubbles: true, cancelable: true }));
      }
    };
    const start = (event: TouchEvent) => {
      cancelAnimationFrame(fling);
      partial = 0;
      if (event.touches.length === 1) {
        touching = { kind: 'scroll', x: event.touches[0].clientX, y: event.touches[0].clientY, moves: [] };
      } else if (event.touches.length === 2) {
        const size = termRef.current!.options.fontSize ?? config.fontSize;
        touching = { kind: 'pinch', distance: distance(event.touches), size };
      }
    };
    const move = (event: TouchEvent) => {
      if (touching?.kind === 'pinch' && event.touches.length === 2) {
        event.preventDefault();
        const size = Math.round(touching.size * (distance(event.touches) / touching.distance));
        if (size !== termRef.current!.options.fontSize) {
          setFontSize(size);
        }
      } else if (touching?.kind === 'scroll' && event.touches.length === 1) {
        event.preventDefault();
        const { clientX: x, clientY: y } = event.touches[0];
        const dy = touching.y - y;
        touching.x = x;
        touching.y = y;
        const time = performance.now();
        touching.moves = [...touching.moves.filter((m) => time - m.time < 100), { dy, time }];
        if (dy) {
          scroll(dy, x, y);
        }
      }
    };
    const end = (event: TouchEvent) => {
      if (event.touches.length > 0) {
        return;
      }
      const term = termRef.current;
      if (touching?.kind === 'scroll' && touching.moves.length > 1 && term?.buffer.active.type === 'normal') {
        const { moves, x, y } = touching;
        const span = Math.max(16, performance.now() - moves[0].time);
        // px/ms, slowing down
        let speed = moves.reduce((sum, m) => sum + m.dy, 0) / span;
        let last = performance.now();
        const step = (now: number) => {
          const elapsed = now - last;
          last = now;
          scroll(speed * elapsed, x, y);
          speed *= 0.95 ** (elapsed / 16);
          if (Math.abs(speed) > 0.05) {
            fling = requestAnimationFrame(step);
          }
        };
        if (Math.abs(speed) > 0.3) {
          fling = requestAnimationFrame(step);
        }
      }
      touching = null;
    };
    screen.addEventListener('touchstart', start, { passive: true });
    screen.addEventListener('touchmove', move, { passive: false });
    screen.addEventListener('touchend', end);
    screen.addEventListener('touchcancel', end);
    return () => {
      cancelAnimationFrame(fling);
      screen.removeEventListener('touchstart', start);
      screen.removeEventListener('touchmove', move);
      screen.removeEventListener('touchend', end);
      screen.removeEventListener('touchcancel', end);
    };
  }, [setFontSize, config.fontSize]);

  const pressKey = (key: ExtraKey) => {
    const term = termRef.current!;
    if (key.action === 'keyboard') {
      toggleKeyboard();
      return;
    }
    if (key.action === 'paste') {
      void paste();
      return;
    }
    const data = keySequence(key, modifiers.held, term.modes.applicationCursorKeysMode);
    modifiers.release();
    if (data) {
      // As typed: the terminal scrolls down to the prompt
      asIs(() => term.input(data, true));
    }
  };

  const toggleKeyboard = () => {
    const term = termRef.current!;
    if (focused) {
      term.blur();
    } else {
      term.focus();
    }
  };

  // What the terminal's input then gives goes as is, without the extra keys'
  // modifiers
  const asIs = (input: () => void) => {
    bypassRef.current = true;
    try {
      input();
    } finally {
      bypassRef.current = false;
    }
  };

  const paste = async () => {
    const term = termRef.current!;
    if (canReadClipboard()) {
      try {
        const text = await navigator.clipboard.readText();
        asIs(() => term.paste(text));
        return;
      } catch {
        // Not allowed: as below
      }
    }
    setPasting(true);
  };

  // Not taking the terminal's focus, so that the on-screen keyboard stays
  const keepFocus = (event: { preventDefault: () => void }) => event.preventDefault();

  const style = { '--terminal-bg': theme.background } as CSSProperties;
  if (filled) {
    Object.assign(
      style,
      viewport
        ? { top: viewport.top, left: viewport.left, width: viewport.width, height: viewport.height }
        : { top: 0, left: 0, width: '100%', height: '100%' },
    );
  }

  const { tone, line } = headline(state, { connected, command: config.command, hostname });
  const ended = ending(state);
  const failed = state.state === 'error';

  return (
    <div className={`terminal-widget${filled ? ' filled' : ''}`} style={style}>
      <div className="terminal-toolbar" role="toolbar" aria-label="Terminal" onMouseDown={keepFocus}>
        <span className={`terminal-dot ${tone}`} aria-hidden="true" />
        <span className="terminal-title" title={line}>
          {line}
        </span>
        <button
          type="button"
          className="overlay-button terminal-font"
          title="Smaller text"
          aria-label="Smaller text"
          disabled={fontSize <= TEXT_SIZES.min}
          onClick={() => setFontSize(fontSize - 1)}
        >
          <TextSmallerIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button terminal-font"
          title="Larger text"
          aria-label="Larger text"
          disabled={fontSize >= TEXT_SIZES.max}
          onClick={() => setFontSize(fontSize + 1)}
        >
          <TextLargerIcon width={17} height={17} />
        </button>
        <button
          type="button"
          className="overlay-button"
          title="Paste (Ctrl+Shift+V)"
          aria-label="Paste"
          disabled={editing}
          onClick={() => void paste()}
        >
          <ClipboardIcon width={17} height={17} />
        </button>
        {touch && (
          <button
            type="button"
            className="overlay-button"
            aria-pressed={focused}
            title={focused ? 'Hide the keyboard' : 'Show the keyboard'}
            aria-label={focused ? 'Hide the keyboard' : 'Show the keyboard'}
            disabled={editing}
            onClick={toggleKeyboard}
          >
            <KeyboardIcon width={17} height={17} />
          </button>
        )}
        <button
          type="button"
          className="overlay-button"
          aria-pressed={maximized}
          title={maximized ? 'Back into the panel' : 'Fill the window'}
          aria-label={maximized ? 'Back into the panel' : 'Fill the window'}
          disabled={editing}
          onClick={() => setMaximized(!maximized)}
        >
          {maximized ? <MinimizeIcon width={17} height={17} /> : <MaximizeIcon width={17} height={17} />}
        </button>
        <button
          type="button"
          className="overlay-button"
          title="Restart: hangs up what runs, and starts it again"
          aria-label="Restart"
          disabled={editing || !connected}
          onClick={link.restart}
        >
          <RefreshIcon width={16} height={16} />
        </button>
      </div>
      <div ref={screenRef} className="terminal-screen" />
      {ended !== null && (
        <div className={`terminal-banner${failed ? ' error' : ''}`} onMouseDown={keepFocus}>
          <span>
            {ended}
            {!failed && !touch && ': press Enter to start it again'}
          </span>
          <button type="button" className="button" disabled={editing || !connected} onClick={link.restart}>
            <RefreshIcon width={14} height={14} />
            Restart
          </button>
        </div>
      )}
      {showKeys && (
        <ExtraKeys rows={rows} modifiers={states} onKey={pressKey} onModifier={modifiers.press} />
      )}
      {pasting && (
        <PasteDialog
          onClose={() => {
            setPasting(false);
            termRef.current?.focus();
          }}
          onPaste={(text, enter) => {
            setPasting(false);
            const term = termRef.current!;
            asIs(() => term.paste(text));
            if (enter) {
              link.send('\r');
            }
            term.focus();
          }}
        />
      )}
    </div>
  );
}
