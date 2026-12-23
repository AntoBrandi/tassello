// The plot's chart, on a canvas: its series' lines on one value axis, over
// the span of time of its view, redrawn on every frame while live. Dragged
// across, it zooms into what was dragged over; the wheel zooms around the
// pointer (live: a shorter or longer span to now), Shift+wheel or a
// sideways swipe scrolls through time; two fingers pinch; a double click goes
// back live. The pointer shows the series' values at its time.
//
// Its time is its server's (chartNow) unless given another `now`, e.g. a bag's
// replayed time in ms: live, the right edge follows it; `timeText` writes the
// times of a view that is not live (clockTime by default).

import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';

import { useConnection } from '../../target.tsx';
import { clockTime, MIN_SPAN_MS, panView, viewSpan, zoomView, type View } from './model.ts';
import { chartNow, paintPlot, shareOf, type ChartSeries, type Frame, type PlotColors } from './paint.ts';

export { chartNow, type ChartSeries } from './paint.ts';

// A drag shorter than this is a click
const DRAG_PX = 4;

function readColors(element: HTMLElement): PlotColors {
  const style = getComputedStyle(element);
  const get = (name: string) => style.getPropertyValue(name).trim();
  return {
    series: new Map(Array.from({ length: 8 }, (_, n) => [`--plot-${n + 1}`, get(`--plot-${n + 1}`)])),
    text: get('--text-muted'),
    grid: get('--border'),
    axis: get('--border-strong'),
    crosshair: get('--text-muted'),
    selection: get('--accent-soft'),
    surface: get('--surface'),
    font: `11px ${get('--font')}`,
  };
}

export function PlotChart({
  series,
  view,
  onView,
  defaultSpan,
  range,
  disabled,
  label,
  message,
  now: givenNow,
  timeText = clockTime,
}: {
  // Those shown
  series: ChartSeries[];
  view: View;
  onView: (view: View) => void;
  // Of the view live, on a double click
  defaultSpan: number;
  // Of the value axis, fixed; null: fitted to what is shown
  range: { min: number; max: number } | null;
  disabled: boolean;
  label: string;
  // Instead of the lines: waiting for messages
  message: string | null;
  // The time, in ms, of the right edge while live: by default, the server's
  // the widget reaches
  now?: () => number;
  // A time in ms of a view not live, written for a tick or the pointer
  timeText?: (at: number, step: number) => string;
}) {
  const connection = useConnection();
  const now = givenNow ?? (() => chartNow(connection));
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const frame = useRef<Frame>({ left: 0, right: 1, top: 0, bottom: 1, from: 0, to: 1 });
  // What the frame shows, read by the drawing loop and the handlers
  const props = useRef({ series, view, range, onView, defaultSpan, disabled, now, timeText });
  props.current = { series, view, range, onView, defaultSpan, disabled, now, timeText };
  // In the area's pixels
  const hover = useRef<number | null>(null);
  const selection = useRef<{ from: number; to: number } | null>(null);
  const pointers = useRef(new Map<number, number>());
  const drag = useRef<{ start: number; moved: boolean; pinch: number | null } | null>(null);
  const dirty = useRef(true);
  dirty.current = true;

  // At once: the next wheel or pinch event, before the next render, goes
  // on from it
  const change = (next: View) => {
    props.current.view = next;
    dirty.current = true;
    props.current.onView(next);
  };

  useEffect(() => {
    const area = areaRef.current!;
    const canvas = canvasRef.current!;
    const context = canvas.getContext('2d')!;
    let colors = readColors(area);
    const scheme = matchMedia('(prefers-color-scheme: light)');
    const onScheme = () => {
      colors = readColors(area);
      dirty.current = true;
    };
    scheme.addEventListener('change', onScheme);
    const observer = new ResizeObserver(() => {
      dirty.current = true;
    });
    observer.observe(area);

    const paint = () => {
      const { series, view, range } = props.current;
      const [width, height] = [area.clientWidth, area.clientHeight];
      const ratio = devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.clearRect(0, 0, width, height);
      const painted = paintPlot(context, width, height, {
        series,
        view,
        range,
        now: props.current.now(),
        timeText: props.current.timeText,
        colors,
        pointer: hover.current,
        chosen: selection.current,
      });
      if (painted) {
        frame.current = painted.frame;
      }
      const tooltip = tooltipRef.current;
      if (!painted || !tooltip) {
        return;
      }
      const { reading } = painted;
      tooltip.hidden = !reading;
      if (reading) {
        const { x } = reading;
        tooltip.style.left = x > width / 2 ? '' : `${x + 12}px`;
        tooltip.style.right = x > width / 2 ? `${width - x + 12}px` : '';
        tooltip.querySelector('.plot-tooltip-time')!.textContent = reading.time;
        tooltip.querySelectorAll('strong').forEach((cell, index) => {
          cell.textContent = reading.values[index] ?? '';
        });
      }
    };

    let request = 0;
    const loop = () => {
      request = requestAnimationFrame(loop);
      if (dirty.current || props.current.view.live) {
        dirty.current = false;
        paint();
      }
    };
    request = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(request);
      observer.disconnect();
      scheme.removeEventListener('change', onScheme);
    };
  }, []);

  // In the area's pixels, and as a share of the plot's width
  const local = (clientX: number) => clientX - areaRef.current!.getBoundingClientRect().left;
  const share = (x: number) => shareOf(frame.current, x);
  const timeAt = (x: number) => frame.current.from + share(x) * (frame.current.to - frame.current.from);

  // Not React's onWheel, which is passive: the page would scroll
  useEffect(() => {
    const area = areaRef.current!;
    const onWheel = (event: WheelEvent) => {
      const { view, disabled } = props.current;
      if (disabled) {
        return;
      }
      event.preventDefault();
      const scale = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? 400 : 1;
      const [dx, dy] = [event.deltaX * scale, event.deltaY * scale];
      const { left, right } = frame.current;
      if (event.shiftKey || Math.abs(dx) > Math.abs(dy)) {
        change(panView(view, props.current.now(), (Math.abs(dx) > Math.abs(dy) ? dx : dy) / Math.max(1, right - left)));
      } else {
        change(zoomView(view, props.current.now(), Math.exp(dy * 0.0015), share(local(event.clientX))));
      }
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => area.removeEventListener('wheel', onWheel);
  }, []);

  const down = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || (event.pointerType === 'mouse' && event.button !== 0)) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, local(event.clientX));
    const xs = [...pointers.current.values()];
    if (xs.length === 2) {
      drag.current = { start: 0, moved: true, pinch: Math.abs(xs[0] - xs[1]) };
      selection.current = null;
    } else if (xs.length === 1) {
      drag.current = { start: xs[0], moved: false, pinch: null };
      hover.current = xs[0];
    }
    dirty.current = true;
  };

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const x = local(event.clientX);
    const current = drag.current;
    if (!pointers.current.has(event.pointerId) || !current) {
      if (event.pointerType === 'mouse') {
        hover.current = x;
        dirty.current = true;
      }
      return;
    }
    pointers.current.set(event.pointerId, x);
    if (current.pinch !== null) {
      const xs = [...pointers.current.values()];
      if (xs.length === 2) {
        const distance = Math.max(10, Math.abs(xs[0] - xs[1]));
        change(zoomView(props.current.view, props.current.now(), current.pinch / distance, share((xs[0] + xs[1]) / 2)));
        current.pinch = distance;
      }
      return;
    }
    if (Math.abs(x - current.start) > DRAG_PX) {
      current.moved = true;
    }
    if (current.moved) {
      selection.current = { from: current.start, to: x };
      hover.current = null;
    } else {
      hover.current = x;
    }
    dirty.current = true;
  };

  const up = (event: PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(event.pointerId);
    const current = drag.current;
    const chosen = selection.current;
    if (pointers.current.size > 0 || !current) {
      return;
    }
    drag.current = null;
    selection.current = null;
    dirty.current = true;
    if (current.pinch === null && chosen && Math.abs(chosen.to - chosen.from) > DRAG_PX) {
      const [from, to] = [timeAt(Math.min(chosen.from, chosen.to)), timeAt(Math.max(chosen.from, chosen.to))];
      const middle = (from + to) / 2;
      const span = Math.max(MIN_SPAN_MS, to - from);
      change({ live: false, from: middle - span / 2, to: middle + span / 2 });
    }
  };

  const leave = (event: PointerEvent<HTMLDivElement>) => {
    // A finger's tap leaves its values shown
    if (event.pointerType === 'mouse' && !drag.current) {
      hover.current = null;
      dirty.current = true;
    }
  };

  const key = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    // Held, a key repeats before the next render
    const view = props.current.view;
    const now = props.current.now();
    const changes: Record<string, () => View | null> = {
      ' ': () => (view.live ? { live: false, ...viewSpan(view, now) } : { live: true, span: viewSpan(view, now).to - viewSpan(view, now).from }),
      ArrowLeft: () => panView(view, now, -0.1),
      ArrowRight: () => panView(view, now, 0.1),
      '+': () => zoomView(view, now, 0.5, 0.5),
      '=': () => zoomView(view, now, 0.5, 0.5),
      '-': () => zoomView(view, now, 2, 0.5),
      Escape: () => (view.live && view.span === defaultSpan ? null : { live: true, span: defaultSpan }),
    };
    const next = changes[event.key]?.();
    if (next) {
      event.preventDefault();
      event.stopPropagation();
      change(next);
    }
  };

  return (
    <div
      ref={areaRef}
      className={`plot-area${disabled ? ' disabled' : ''}`}
      role="img"
      aria-label={label}
      tabIndex={disabled ? -1 : 0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={leave}
      onBlur={() => {
        hover.current = null;
        dirty.current = true;
      }}
      onDoubleClick={() => !disabled && change({ live: true, span: defaultSpan })}
      onKeyDown={key}
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      {message && <div className="plot-message">{message}</div>}
      <div ref={tooltipRef} className="plot-tooltip" hidden>
        <div className="plot-tooltip-time" />
        {series.map((s) => (
          <div key={s.key} className="plot-tooltip-row">
            <span className="plot-key" style={{ background: `var(${s.color})` }} aria-hidden="true" />
            <strong />
            <span>{s.name}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
