// The phone's keyboard, for a field that is typed in as soon as it is there

import { useEffect, useRef, type ComponentRef, type RefObject } from 'react';
import { Keyboard, type TextInput } from 'react-native';

type Input = ComponentRef<typeof TextInput>;

const AGAIN_MS = 120;
const MOST_TIMES = 8;

export function bringKeyboard(input: Input | null): void {
  if (input?.isFocused()) {
    if (Keyboard.isVisible()) {
      return;
    }
    // Focused already, it would not bring it back
    input.blur();
  }
  input?.focus();
}

// Android brings none to a sheet whose window is not in front yet, and does not
// say so: it is asked until it does. True until then, for what the field says
// meanwhile not to be taken for the user's.
export function useAutoFocus(input: RefObject<Input | null>, on = false): RefObject<boolean> {
  const asking = useRef(on);
  useEffect(() => {
    if (!on) {
      return;
    }
    input.current?.focus();
    let times = 0;
    const timer = setInterval(() => {
      if (Keyboard.isVisible() || ++times > MOST_TIMES) {
        asking.current = false;
        clearInterval(timer);
      } else {
        bringKeyboard(input.current);
      }
    }, AGAIN_MS);
    return () => clearInterval(timer);
  }, []);
  return asking;
}
