// A terminal of the robot: typed in, it takes the whole phone above the
// keyboard, its extra keys right above it, as Termux does

import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, useColorScheme, View } from 'react-native';
import { host } from 'tassello/host';

import { ClipboardIcon, CloseIcon, KeyboardIcon, MoreIcon } from '../../../../src/client/icons.tsx';
import type { MenuItem } from '../../../../src/client/menu.ts';
import { notify } from '../../../../src/client/notifications.tsx';
import { useConnection, useTarget } from '../../../../src/client/target.tsx';
import { DARK, LIGHT } from '../../../../src/client/widgets/terminal/colours.ts';
import { keySequence, parseKeys, type ExtraKey } from '../../../../src/client/widgets/terminal/keys.ts';
import { ending, headline } from '../../../../src/client/widgets/terminal/link.ts';
import { useModifiers } from '../../../../src/client/widgets/terminal/modifiers.ts';
import type { TerminalConfig } from '../../../../src/client/widgets/terminal/terminal.ts';
import { TEXT_SIZES, useTextSize } from '../../../../src/client/widgets/terminal/text_size.ts';
import { useTerminalLink } from '../../../../src/client/widgets/terminal/use_link.ts';
import type { WidgetProps } from '../../../../src/client/widgets/types.ts';
import { scopedKey } from '../../../../src/shared/robots.ts';
import { Menu } from '../../fields.tsx';
import { Button, Dot, IconButton, Words } from '../../parts.tsx';
import { Cover } from '../../sheet.tsx';
import { faded, useTheme } from '../../theme.ts';
import { PhoneEmulator } from './emulator.ts';
import { ExtraKeys } from './ExtraKeys.tsx';
import { TerminalScreen, type ScreenHandle } from './TerminalScreen.tsx';

const TONES = { streaming: 'success', idle: 'muted', error: 'danger' } as const;

export function Terminal({ config, instance, panelId }: WidgetProps<TerminalConfig>) {
  const theme = useTheme();
  const { hostname } = useConnection();
  const { link, state, connected } = useTerminalLink(scopedKey(`tassello.terminal:${panelId}/${instance.id}`, useTarget(), 'target'));
  const { modifiers, states } = useModifiers();
  const [size, setSize] = useTextSize(panelId, instance.id, config.fontSize);
  // On the whole phone
  const [covering, setCovering] = useState(false);
  const [focused, setFocused] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [menu, setMenu] = useState(false);
  // It has the size of its screen
  const [ready, setReady] = useState(false);
  const screen = useRef<ScreenHandle>(null);
  const painter = useRef<(() => void) | null>(null);
  const dark = useColorScheme() === 'dark';
  const colors = config.theme === 'dark' || (config.theme === 'auto' && dark) ? DARK : LIGHT;
  const rows = useMemo(() => parseKeys(config.keys), [config.keys]);

  // The latest, for the emulator
  const linked = useRef(link);
  linked.current = link;
  const emulator = useMemo<PhoneEmulator>(
    () =>
      new PhoneEmulator({
        data: (data) => linked.current.send(data),
        title: (title) => linked.current.retitle(title),
        resized: () => linked.current.resized(emulator),
        changed: () => {
          painter.current?.();
          setSelecting(emulator.selected !== null);
        },
      }),
    [],
  );
  useEffect(() => () => emulator.dispose(), [emulator]);
  useEffect(
    () => (ready ? link.open({ command: config.command, folder: config.folder }, emulator) : undefined),
    [ready, link, emulator, config.command, config.folder],
  );

  const showKeyboard = () => {
    if (config.fullScreenTyping && !covering) {
      // The keyboard comes with it
      setCovering(true);
    } else {
      screen.current?.focus(true);
    }
  };
  const leave = () => {
    setCovering(false);
    setFocused(false);
  };
  const paste = () =>
    void host.paste().then((text) => {
      if (text) {
        emulator.paste(text);
      } else {
        notify('Nothing is copied on this phone');
      }
    });
  const pressKey = (key: ExtraKey) => {
    if (key.action === 'keyboard') {
      if (focused) {
        screen.current?.focus(false);
      } else {
        showKeyboard();
      }
    } else if (key.action === 'paste') {
      paste();
    } else {
      const data = keySequence(key, modifiers.held, emulator.terminal.modes.applicationCursorKeysMode);
      modifiers.release();
      if (data) {
        emulator.type(data);
      }
    }
  };
  const copy = () => {
    host.copy(emulator.selectedText);
    emulator.selectNone();
    notify('Copied');
  };

  const { tone, line } = headline(state, { connected, command: config.command, hostname });
  const ended = ending(state);
  const actions: MenuItem[] = [
    { label: 'Select all', run: () => emulator.selectAll() },
    { label: 'Larger text', disabled: size >= TEXT_SIZES.max, run: () => setSize(size + 1) },
    { label: 'Smaller text', disabled: size <= TEXT_SIZES.min, run: () => setSize(size - 1) },
    // What runs is hung up
    { label: 'Restart', danger: true, disabled: !connected, run: link.restart },
  ];

  const drawn = (cover: boolean) => {
    const active = cover === covering;
    return (
      <View style={[styles.fills, { backgroundColor: colors.background }]}>
        <View style={[styles.toolbar, { borderColor: faded(colors.foreground, 0.14), backgroundColor: theme.surface }]}>
          {selecting && active ? (
            // In its place: a bar of its own would change the terminal's size
            <>
              <Button label="Copy" kind="primary" style={styles.small} onPress={copy} />
              <Button label="All" title="Select all" style={styles.small} onPress={() => emulator.selectAll()} />
              <View style={styles.fills} />
              <IconButton icon={CloseIcon} label="Select none" onPress={() => emulator.selectNone()} />
            </>
          ) : (
            <>
              <Dot tone={TONES[tone]} />
              <Words size={13} lines={1} style={styles.fills}>
                {line}
              </Words>
              <IconButton icon={ClipboardIcon} label="Paste" onPress={paste} />
              <IconButton
                icon={KeyboardIcon}
                label={focused ? 'Hide the keyboard' : 'Show the keyboard'}
                on={focused && cover}
                onPress={() => (focused ? screen.current?.focus(false) : showKeyboard())}
              />
              <IconButton icon={MoreIcon} label="More on the terminal" onPress={() => setMenu(true)} />
              {cover && <IconButton icon={CloseIcon} label="Back in the panel" onPress={leave} />}
            </>
          )}
        </View>
        <TerminalScreen
          ref={active ? screen : undefined}
          emulator={emulator}
          painter={painter}
          colors={colors}
          accent={theme.accent}
          size={size}
          onSize={setSize}
          active={active}
          focused={focused}
          autoFocus={cover}
          onReady={() => setReady(true)}
          onTap={showKeyboard}
          onFocus={setFocused}
          onType={(data) => emulator.type(modifiers.apply(data))}
        />
        {ended !== null && (
          <View style={[styles.bar, { backgroundColor: theme.surface2, borderColor: theme.border }]}>
            <Words size={13} tone={state.state === 'error' ? 'danger' : 'plain'} style={styles.fills}>
              {ended}
            </Words>
            <Button label="Start again" style={styles.small} disabled={!connected} onPress={link.restart} />
          </View>
        )}
        {config.extraKeys !== 'never' && <ExtraKeys rows={rows} modifiers={states} colors={colors} onKey={pressKey} onModifier={modifiers.press} />}
        {menu && active && <Menu title={line} open items={actions} onClose={() => setMenu(false)} />}
      </View>
    );
  };

  return (
    <>
      {drawn(false)}
      {covering && (
        <Cover background={theme.surface} onClose={leave}>
          {drawn(true)}
        </Cover>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  fills: { flex: 1 },
  toolbar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 12, paddingRight: 4, minHeight: 42, borderBottomWidth: 1 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 10, paddingRight: 6, paddingVertical: 5, borderTopWidth: 1 },
  small: { minHeight: 36 },
});
