// What the page's modules (src/client) use of a browser, over what the app
// gives: they reach the robot from a phone unchanged, as the plugins' do. As
// much of it as they use.

import { AppState } from 'react-native';
import { Skia } from '@shopify/react-native-skia';
import { host } from 'tassello/host';

import { SOCKET_SIGNED_OUT, type MobileSocket } from '../../src/shared/mobile.ts';
import { RobotImage } from './context2d.ts';
import { setSignedOut, startAgain } from './session.ts';

const ORIGIN = 'http://robot';

function pathOf(url: string): string {
  return url.replace(/^(?:https?|wss?):\/\/robot(?=\/|$)/, '') || '/';
}

// ── While the panels are on the screen ──

const shown = () => AppState.currentState !== 'background';
const visibilityListeners = new Set<() => void>();
// The robot's sockets last: what is let go of when hidden, e.g. a pad driving
// it, is told to it before
const socketListeners = new Set<() => void>();
AppState.addEventListener('change', () => {
  visibilityListeners.forEach((listener) => listener());
  socketListeners.forEach((listener) => listener());
});

const page = {
  get visibilityState() {
    return shown() ? 'visible' : 'hidden';
  },
  addEventListener(type: string, listener: () => void) {
    if (type === 'visibilitychange') {
      visibilityListeners.add(listener);
    }
  },
  removeEventListener(_type: string, listener: () => void) {
    visibilityListeners.delete(listener);
  },
};

// ── The robot's WebSockets ──

// Closed while the panels are not on the screen, whatever they were doing: a
// robot driven from a phone in a pocket is not driven
class RobotSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 3;

  readyState: number = RobotSocket.CONNECTING;
  binaryType = 'arraybuffer';
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;
  onclose: ((event: { code: number; reason: string }) => void) | null = null;
  private socket: MobileSocket | null = null;

  constructor(url: string) {
    const path = pathOf(url);
    const start = () => {
      if (!shown()) {
        this.end(1001, '');
      } else if (!this.socket && this.readyState === RobotSocket.CONNECTING) {
        this.open(path);
      }
    };
    this.stop = () => socketListeners.delete(start);
    socketListeners.add(start);
    if (shown()) {
      this.open(path);
    }
  }

  send(data: string): void {
    this.socket?.send(data);
  }

  close(): void {
    this.end(1000, '');
  }

  private readonly stop: () => void;

  private open(path: string): void {
    this.socket = host.open(path, {
      opened: () => {
        if (this.readyState === RobotSocket.CONNECTING) {
          this.readyState = RobotSocket.OPEN;
          this.onopen?.();
        }
      },
      text: (data) => this.onmessage?.({ data }),
      bytes: (data) => this.onmessage?.({ data }),
      closed: (code, reason) => {
        if (code === SOCKET_SIGNED_OUT) {
          setSignedOut();
        }
        this.end(code, reason);
      },
    });
  }

  private end(code: number, reason: string): void {
    // One that waits for the panels to be shown again goes on waiting
    if (this.readyState === RobotSocket.CLOSED || (code === 1001 && !this.socket)) {
      return;
    }
    this.readyState = RobotSocket.CLOSED;
    this.stop();
    this.socket?.close();
    this.onclose?.({ code, reason });
  }
}

// ── Its REST API, and files ──

async function robotFetch(url: string, init: { method?: string; body?: unknown } = {}) {
  if (init.body !== undefined && typeof init.body !== 'string') {
    throw new TypeError('A phone sends the robot text only');
  }
  const { status, body } = await host.request(init.method ?? 'GET', pathOf(String(url)), init.body ?? null);
  if (status === 401) {
    setSignedOut();
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: '',
    text: async () => body,
    json: async () => JSON.parse(body) as unknown,
  };
}

class RobotFile {
  readonly type: string;
  private readonly bytes: Uint8Array;

  constructor(parts: Uint8Array[], options: { type?: string } = {}) {
    [this.bytes = new Uint8Array()] = parts;
    this.type = options.type ?? '';
  }

  get size(): number {
    return this.bytes.length;
  }

  // Its own: what it was made of is of the whole message
  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.bytes.slice().buffer as ArrayBuffer;
  }
}

// Of a frame, or a file: drawn on a surface (surface.tsx)
async function createImageBitmap(file: RobotFile): Promise<RobotImage> {
  const data = Skia.Data.fromBytes(new Uint8Array(await file.arrayBuffer()));
  const image = Skia.Image.MakeImageFromEncoded(data);
  data.dispose();
  if (!image) {
    throw new Error('Not an image phones can read');
  }
  return new RobotImage(image);
}

const provided: Record<string, unknown> = {
  location: { protocol: 'http:', host: 'robot', href: `${ORIGIN}/`, reload: startAgain, replace: startAgain },
  document: page,
  WebSocket: RobotSocket,
  fetch: robotFetch,
  Blob: RobotFile,
  createImageBitmap,
};
for (const [name, value] of Object.entries(provided)) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
