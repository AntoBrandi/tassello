// A playback's controls, apart from their markup: its rates, where it is
// while it is sought, what a bag being played on the robot is asked

import { useEffect, useRef, useState } from 'react';

import { playbackPosition, type BagsRequest, type Playback } from '../../../shared/rosbag.ts';
import type { Connection } from '../../connection.ts';
import { notify } from '../../notifications.tsx';
import { useConnection } from '../../target.tsx';
import { errorMessage } from '../file_manager/folders.ts';
import { baseName } from './model.ts';

const RATES = [0.1, 0.25, 0.5, 1, 2, 4, 8, 16];
// Seeks sent while the slider is dragged, at most this often
const SEEK_MS = 120;

// Those offered, with the one it has
export function ratesWith(rate: number): number[] {
  return RATES.includes(rate) ? RATES : [...RATES, rate].sort((a, b) => a - b);
}

// Where a slider shows the playback, and the seeks its dragging sends
export function useSeek(position: number, onSeek: (position: number) => void) {
  // Where the slider is dragged, and the seek to send
  const [draft, setDraft] = useState<number | null>(null);
  const pending = useRef<number | null>(null);
  const lastSeek = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
      }
    },
    [],
  );

  const send = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (pending.current !== null) {
      lastSeek.current = Date.now();
      onSeek(pending.current);
      pending.current = null;
    }
  };
  return {
    shown: draft ?? position,
    dragged: draft !== null,
    seek: (time: number) => {
      setDraft(time);
      pending.current = time;
      const wait = lastSeek.current + SEEK_MS - Date.now();
      if (wait <= 0) {
        send();
      } else {
        timer.current ??= setTimeout(send, wait);
      }
    },
    release: () => {
      send();
      setDraft(null);
    },
  };
}

// On the robot the connection reaches
export function act(connection: Connection, request: BagsRequest, failure: string): Promise<boolean> {
  return connection.bagsAction(request).then(
    () => true,
    (e: unknown) => {
      notify(`${failure}: ${errorMessage(e)}`, 'error');
      return false;
    },
  );
}

// ros2 bag play on the robot, as every page sees it
export function useRobotPlayback(playback: Playback, now: number) {
  const connection = useConnection();
  // What the page asked last, shown until the robot says
  const [asked, setAsked] = useState<Partial<Playback> | null>(null);
  useEffect(() => setAsked(null), [playback.state, playback.rate, playback.position, playback.at]);
  const shown: Playback = { ...playback, ...asked };
  const ask = (changes: Partial<Playback>) => {
    const at = connection.serverNow();
    setAsked({ ...asked, position: playbackPosition(shown, at), at, ...changes });
  };
  const name = baseName(playback.path);
  const control = (request: BagsRequest) => void act(connection, request, `Could not ${request.action} ${name}`);
  const ended = playback.state === 'ended';
  return {
    name,
    ended,
    // Instead of its controls: it is not playing yet, or no longer
    note: playback.state === 'starting' ? `Opening ${name}…` : ended ? (playback.error ?? `Played ${name} whole`) : null,
    playing: shown.state === 'playing',
    position: playbackPosition(shown, now),
    rate: shown.rate,
    onPlay: (playing: boolean) => {
      ask({ state: playing ? 'playing' : 'paused' });
      control({ action: playing ? 'resume' : 'pause' });
    },
    onSeek: (position: number) => {
      ask({ position });
      control({ action: 'seek', position });
    },
    onRate: (rate: number) => {
      ask({ rate });
      control({ action: 'rate', rate });
    },
    stop: () => control({ action: 'stop-playback' }),
    // As it was played
    again: () =>
      control({
        action: 'play',
        path: playback.path,
        rate: playback.rate,
        loop: playback.loop,
        topics: playback.topics,
        startOffset: playback.startOffset,
        clock: playback.clock,
        startPaused: playback.startPaused,
      }),
  };
}
