// The fields of a message's form as they are typed: numbers and lists kept as
// text while they are not such yet

import { useEffect, useState } from 'react';

import type { MessageField } from '../../../shared/monitor.ts';
import { listText, numberValue, parseList, shortType } from './model.ts';

export const TIME_TYPE = 'builtin_interfaces/msg/Time';
export const INTEGER = /^(u?int(8|16|32|64)|byte|char)$/;

export type Path = (string | number)[];
export type SetField = (path: Path, value: unknown) => void;

function numberText(value: unknown): string {
  return typeof value === 'number' ? String(value) : typeof value === 'string' ? value : '';
}

// Its text kept while it is not a number yet (-, 1.), its value given up
export function useNumberText(value: unknown, onValue: (value: unknown) => void) {
  const [text, setText] = useState(() => numberText(value));
  useEffect(() => {
    if (numberValue(text) !== value) {
      setText(numberText(value));
    }
    // Only when the value changes from elsewhere
  }, [value]);
  const invalid = typeof numberValue(text) === 'string' && !/^\s*-?(inf|nan)\s*$/i.test(text);
  return {
    text,
    invalid,
    edit: (next: string) => {
      setText(next);
      onValue(numberValue(next));
    },
  };
}

// A list of numbers, booleans or strings, as text: 1, 2, 3
export function useListText(field: MessageField, value: unknown, onValue: (value: unknown) => void) {
  const [text, setText] = useState(() => listText(value));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const parsed = parseList(text, field.type);
    if (!('value' in parsed) || JSON.stringify(parsed.value) !== JSON.stringify(value)) {
      setText(listText(value));
      setError(null);
    }
  }, [value]);
  const what = field.type === 'bool' ? 'booleans' : field.type.includes('string') ? 'strings' : 'numbers';
  const count = field.array === 'fixed' ? `${field.size} ${what}` : field.array === 'bounded' ? `${field.size} ${what} at most` : what;
  return {
    text,
    error,
    hint: `${count}, separated by commas`,
    edit: (next: string) => {
      setText(next);
      const parsed = parseList(next, field.type);
      if ('value' in parsed) {
        setError(null);
        onValue(parsed.value);
      } else {
        setError(parsed.error);
      }
    },
  };
}

// The whole of it, as JSON
export function useJsonText(value: unknown, onChange: (value: unknown) => void) {
  const [text, setText] = useState(() => JSON.stringify(value, null, 2));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let same = false;
    try {
      same = JSON.stringify(JSON.parse(text)) === JSON.stringify(value);
    } catch {
      // Being typed: kept
      same = true;
    }
    if (!same) {
      setText(JSON.stringify(value, null, 2));
      setError(null);
    }
  }, [value]);
  return {
    text,
    error,
    edit: (next: string) => {
      setText(next);
      try {
        onChange(JSON.parse(next));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
  };
}

export const JSON_HINT =
  'Fields left out take their default. Times may be "now", a header "auto"; numbers "nan", "inf", 64 bit integers text.';

// geometry_msgs/Point32[<=8]
export function fieldType(field: MessageField): string {
  const array = field.array === 'none' ? '' : field.array === 'fixed' ? `[${field.size}]` : field.array === 'bounded' ? `[<=${field.size}]` : '[]';
  return `${shortType(field.type)}${field.stringBound !== null ? `<=${field.stringBound}` : ''}${array}`;
}
