// What the page's ViewerView and phones' share: what they are given, and what
// they say around the view

import type { ReactNode } from 'react';

import type { DisplayInstance } from '../../../shared/panel.ts';
import type { DisplayNote, ViewMode } from './display.ts';
import type { ViewPan } from './model.ts';
import type { ViewerState } from './Viewer.ts';

export interface ViewerViewProps {
  // The frame the view is in; '' for Auto: the robot model's root link, else
  // the root of the TF tree. A display whose frame is the fixed frame needs no
  // TF to be shown.
  fixedFrame: string;
  view: ViewMode;
  // In the order they are drawn (later on top), as the Robot Viewer's list
  displays: DisplayInstance[];
  // Given: the toolbar has the 3D/2D switch, and the fixed frame's menu
  onViewChange?: (view: ViewMode) => void;
  onFixedFrameChange?: (frame: string) => void;
  // How close the home view is (where the view opens, and Reset goes back
  // to): 1 (the default) fits what the displays focus on (the robot), 2 is
  // twice as close, 0.5 twice as far
  zoom?: number;
  // Given: scrolling on the view (pinching a touchpad) chooses the zoom, told
  // when a scroll ends, while the view stays at its home; dragging does not
  // move it. E.g. while the panel is edited, when the view is not used.
  onZoomChange?: (zoom: number) => void;
  // Where the home view is centred: this far from what the displays focus
  // on (the robot), in metres along the fixed frame's x and y; 0, 0 (the
  // default) on it
  pan?: ViewPan;
  // Given: dragging the view with the right button (or the middle one)
  // chooses the pan, told when the drag ends, while the view stays at its
  // home. E.g. while the panel is edited, with onZoomChange.
  onPanChange?: (pan: ViewPan) => void;
  // The toolbar's switch and menu greyed out, e.g. while the panel is edited
  disabled?: boolean;
  // Said in the middle while there are no displays
  emptyMessage?: string;
  // Drawn over the view, e.g. the widget's own controls
  children?: ReactNode;
  // The widget's own tools, in the toolbar before Reset (a separator
  // between): overlay-button buttons, as the Navigation widget's Pose
  // estimate and Goal
  tools?: ReactNode;
  // In the toolbar right after Reset: of the view, as Follow the robot
  viewTools?: ReactNode;
}

export interface ViewerWords {
  // Instead of the view: nothing to show, and why
  problem: { level: 'waiting' | 'error'; message: string } | null;
  // What is loading
  info: DisplayNote[];
  // Those in the highlight colour first
  notes: DisplayNote[];
}

// state: null before the viewer said any
export function viewerWords(state: ViewerState | null, emptyMessage: string): ViewerWords {
  if (!state) {
    return { problem: null, info: [], notes: [] };
  }
  const shown = state.displays.some((d) => d.level === 'ok' || d.level === 'warn');
  const blocking = shown ? undefined : state.displays.find((d) => d.level === 'waiting' || d.level === 'error');
  const notes: DisplayNote[] = [];
  if (state.frameError) {
    notes.push({ text: state.frameError, tone: 'warn' });
  }
  for (const display of state.displays) {
    if (display.level !== 'ok' && display !== blocking) {
      notes.push({ text: `${display.name}: ${display.message}`, tone: 'warn' });
    }
    notes.push(...display.notes);
  }
  return {
    problem:
      state.displays.length === 0
        ? { level: 'waiting', message: emptyMessage }
        : blocking
          ? { level: blocking.level === 'error' ? 'error' : 'waiting', message: blocking.message }
          : null,
    info: notes.filter((note) => note.tone === 'info'),
    notes: [
      ...notes.filter((note) => note.tone === 'accent'),
      ...notes.filter((note) => note.tone !== 'accent' && note.tone !== 'info'),
    ],
  };
}

// The fixed frame's menu: the one chosen is listed though TF does not have it
export function frameOptions(state: ViewerState | null, chosen: string): { value: string; label: string }[] {
  const frames = state?.frames ?? [];
  return [
    { value: '', label: state?.autoFrame ? `Auto (${state.autoFrame})` : 'Auto' },
    ...(chosen && !frames.includes(chosen) ? [chosen, ...frames] : frames).map((frame) => ({ value: frame, label: frame })),
  ];
}
