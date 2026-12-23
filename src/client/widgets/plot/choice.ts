// The choice of the plot's series but for its drawing: a topic of the graph,
// then fields among those of its latest message that are numbers

import { useEffect, useMemo, useRef, useState } from 'react';

import type { StreamStatus } from '../../../shared/protocol.ts';
import { useConnection, useGraph } from '../../target.tsx';
import { isHiddenName } from '../monitor/model.ts';
import { MAX_SERIES, numericFields, seriesPath, type Series } from './model.ts';

// Lists of the messages echoed are cut to this many items
export const LIST_ITEMS = 64;
// Fields listed at once: more are filtered
export const SHOWN_FIELDS = 300;
const REFRESH_MS = 500;

// A topic's latest message, as echoed, every REFRESH_MS
function useLatest(topic: string | null): { status: { state: StreamStatus['state']; message: string } | null; message: unknown } {
  const connection = useConnection();
  const [status, setStatus] = useState<{ state: StreamStatus['state']; message: string } | null>(null);
  const [message, setMessage] = useState<unknown>(undefined);
  const latest = useRef<unknown>(undefined);
  useEffect(() => {
    setStatus(null);
    setMessage(undefined);
    if (!topic) {
      return;
    }
    // The first at once
    let shown = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsubscribe = connection.subscribeTopicMonitor(
      { topic, window: 2, echo: { field: '', truncate: LIST_ITEMS } },
      {
        status: (state, text) => setStatus({ state, message: text }),
        echo: (echo) => {
          latest.current = echo.message;
          if (!shown) {
            shown = true;
            setMessage(echo.message);
          }
          timer ??= setTimeout(() => {
            timer = null;
            setMessage(latest.current);
          }, REFRESH_MS);
        },
      },
    );
    return () => {
      unsubscribe();
      if (timer) {
        clearTimeout(timer);
      }
    };
  }, [connection, topic]);
  return { status, message };
}

export function useSeriesChoice(series: Series[], onChange: (series: Series[]) => void) {
  const graph = useGraph();
  const [topicText, setTopicText] = useState(() => series[series.length - 1]?.topic ?? '');
  const [filter, setFilter] = useState('');
  const [typed, setTyped] = useState('');

  const topics = useMemo(
    () => (graph?.topics ?? []).filter((t) => !isHiddenName(t.name)).sort((a, b) => a.name.localeCompare(b.name)),
    [graph],
  );
  const topic = topicText.trim() ? topicText.trim().replace(/^\/?/, '/') : '';
  const known = topics.find((t) => t.name === topic) ?? null;
  const { status, message } = useLatest(known?.name ?? null);
  const { fields, cut } = useMemo(
    () => (message === undefined ? { fields: [], cut: false } : numericFields(message)),
    [message],
  );
  const words = filter.trim().toLowerCase();
  const matching = words
    ? fields.filter((f) => f.field.toLowerCase().includes(words) || f.name?.toLowerCase().includes(words))
    : fields;
  const plotted = new Set(series.map((s) => s.path));
  const full = series.length >= MAX_SERIES;

  const toggle = (field: string, label: string) => {
    const path = seriesPath(topic, field);
    if (plotted.has(path)) {
      onChange(series.filter((s) => s.path !== path));
    } else if (!full) {
      onChange([...series, { path, topic, field, label }]);
    }
  };

  const addTyped = () => {
    const field = typed.trim().replace(/^\./, '');
    if (topic && field && !/\s/.test(field) && !plotted.has(seriesPath(topic, field)) && !full) {
      onChange([...series, { path: seriesPath(topic, field), topic, field, label: '' }]);
      setTyped('');
    }
  };

  const relabel = (path: string, label: string) => {
    const words = label.trim().replace(/\s+/g, ' ');
    if (series.some((s) => s.path === path && s.label !== words)) {
      onChange(series.map((s) => (s.path === path ? { ...s, label: words } : s)));
    }
  };

  let waiting: string | null = null;
  if (!topic) {
    waiting = 'Choose a topic: the fields of its messages that are numbers are listed.';
  } else if (!known) {
    waiting = graph ? `${topic} is not in the ROS graph now: type its field below.` : 'Reading the ROS graph…';
  } else if (status?.state === 'error') {
    waiting = status.message;
  } else if (message === undefined) {
    waiting = `Waiting for a message on ${topic}…`;
  } else if (fields.length === 0) {
    waiting = `The messages of ${topic} have no numbers.`;
  }

  return {
    topicText,
    setTopicText,
    topics,
    topic,
    known,
    // Instead of the fields
    waiting,
    filter,
    setFilter,
    matching,
    cut,
    plotted,
    full,
    toggle,
    typed,
    setTyped,
    addTyped,
    relabel,
    remove: (path: string) => onChange(series.filter((other) => other.path !== path)),
  };
}
