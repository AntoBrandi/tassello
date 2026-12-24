// The files a behavior tree editor makes (a new one, a copy), and its file
// edited as text

import { useEffect, useRef, useState } from 'react';

import { useConnection } from '../../target.tsx';
import { baseName } from '../rosbags/model.ts';
import { parseDocument, type XmlDocument } from './xml_document.ts';

export const FORMATS: { value: '4' | '3'; label: string }[] = [
  { value: '4', label: 'BT.CPP 4: ROS 2 Jazzy and later' },
  { value: '3', label: 'BT.CPP 3: ROS 2 Humble' },
];

// A new file's, of BT.CPP's format
function newTreeText(format: '3' | '4'): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<root ${format === '4' ? 'BTCPP_format="4" ' : ''}main_tree_to_execute="MainTree">
  <BehaviorTree ID="MainTree">
    <Sequence/>
  </BehaviorTree>
</root>
`;
}

export interface NewFileProps {
  mode: 'save-as' | 'new';
  // A path to start from
  initial: string;
  // Of a copy: a new file's is given by its format
  text: string;
  // With the path and the text saved
  onSaved: (path: string, text: string, version: string) => void;
  onClose: () => void;
}

export function useNewFile({ mode, initial, text, onSaved }: NewFileProps) {
  const connection = useConnection();
  const [path, setPath] = useState(initial);
  const [format, setFormat] = useState<'3' | '4'>('4');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<{ message: string; exists: boolean } | null>(null);
  const target = path.trim();

  return {
    title: mode === 'new' ? 'New behavior tree' : 'Save the tree as',
    confirmLabel: saving ? 'Saving…' : mode === 'new' ? 'Create' : 'Save',
    path,
    setPath: (next: string) => {
      setPath(next);
      setError(null);
    },
    // Of the robot, to go from
    folder: target.replace(/\/[^/]*$/, '') || '~',
    setFolder: (folder: string) => {
      setPath(`${folder.replace(/\/+$/, '')}/${baseName(target) || 'tree.xml'}`);
      setError(null);
    },
    format,
    setFormat,
    saving,
    valid: /^(\/|~\/).+\.xml$/i.test(target),
    error,
    // replace: over the file that has its name
    save: async (replace: boolean) => {
      const content = mode === 'new' ? newTreeText(format) : text;
      setSaving(true);
      setError(null);
      try {
        const { version } = await connection.saveBehaviorTreeFile(target, content, null, !replace);
        onSaved(target, content, version);
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e);
        setError({ message, exists: /exists already/.test(message) });
        setSaving(false);
      }
    },
  };
}

const TYPED_MS = 400;

// What is typed becomes the document once it is XML again. onDone: done
// typing, the next change is another undo step
export function useXmlDraft(text: string, onDocument: (document: XmlDocument) => void, onDone: () => void) {
  const [draft, setDraft] = useState(text);
  const [error, setError] = useState<string | null>(null);
  // Typed, not yet the document's: kept over the document's text
  const typed = useRef<{ value: string; timer: ReturnType<typeof setTimeout> | null } | null>(null);
  useEffect(() => {
    if (!typed.current) {
      setDraft(text);
      setError(null);
    }
  }, [text]);

  const apply = () => {
    if (!typed.current) {
      return;
    }
    clearTimeout(typed.current.timer ?? undefined);
    typed.current.timer = null;
    try {
      const document = parseDocument(typed.current.value);
      typed.current = null;
      setError(null);
      onDocument(document);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  // Left at once after typing: that too
  const left = useRef(apply);
  left.current = () => typed.current?.timer != null && apply();
  useEffect(() => () => left.current(), []);

  return {
    draft,
    error,
    type: (value: string) => {
      clearTimeout(typed.current?.timer ?? undefined);
      typed.current = { value, timer: setTimeout(apply, TYPED_MS) };
      setDraft(value);
    },
    done: () => {
      if (typed.current?.timer != null) {
        apply();
      }
      onDone();
    },
  };
}
