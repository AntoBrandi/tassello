// What the page's modules (src/client) use of a browser, over what the app
// gives: they reach the robot from a phone unchanged, as the plugins' do. As
// much of it as they use.

import { AppState } from 'react-native';
import { host } from 'tassello/host';

import { notify } from '../../src/client/notifications.tsx';
import { SOCKET_SIGNED_OUT, type MobileSocket } from '../../src/shared/mobile.ts';
import type { RobotImage } from './context2d.ts';
import { decodeImage } from './files.ts';
import { goTo, setSignedOut, startAgain } from './session.ts';
import { download } from './transfers.ts';

const ORIGIN = 'http://robot';

// Without its .. and . steps, as a browser asks for it: a mesh names its
// textures from where it is
function pathOf(url: string): string {
  const [, path, query] = /^([^?]*)(.*)$/s.exec(url.replace(/^(?:https?|wss?):\/\/robot(?=\/|$)/, '') || '/')!;
  if (!/(^|\/)\.\.?(\/|$)/.test(path)) {
    return path + query;
  }
  const steps: string[] = [];
  for (const step of path.split('/').slice(1)) {
    if (step === '..') {
      steps.pop();
    } else if (step !== '.') {
      steps.push(step);
    }
  }
  return `/${steps.join('/')}${query}`;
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

// More of them come with the viewer (viewer/browser.ts)
export const elements: Record<string, () => object> = { a: () => new Link() };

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
  createElement(name: string): object {
    const make = elements[name];
    if (!make) {
      throw new Error(`Phones have no <${name}>`);
    }
    return make();
  },
  createElementNS: (_namespace: string, name: string): object => page.createElement(name),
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

async function robotFetch(url: string | { url: string }, init: { method?: string; body?: unknown } = {}) {
  if (typeof url !== 'string') {
    return robotFile(url.url);
  }
  if (init.body !== undefined && typeof init.body !== 'string') {
    throw new TypeError('A phone sends the robot text only');
  }
  const { status, body } = await host.request(init.method ?? 'GET', pathOf(url), init.body ?? null);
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

// As three.js's loaders ask for one: a mesh, which may be bytes
async function robotFile(url: string) {
  const { status, body } = await host.bytes(pathOf(url));
  if (status === 401) {
    setSignedOut();
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 404 ? 'there is no such file' : '',
    url,
    arrayBuffer: async () => body,
    text: async () => new TextDecoder().decode(body),
  };
}

// Of one part: a frame's bytes, or text to save
class RobotFile {
  readonly type: string;
  readonly text: string | null;
  private readonly bytes: Uint8Array;

  constructor(parts: (Uint8Array | string)[], options: { type?: string } = {}) {
    const [part = new Uint8Array()] = parts;
    this.text = typeof part === 'string' ? part : null;
    this.bytes = typeof part === 'string' ? new Uint8Array() : part;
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
  const image = decodeImage(new Uint8Array(await file.arrayBuffer()));
  if (!image) {
    throw new Error('Not an image phones can read');
  }
  return image;
}

// ── What the page has the browser save (src/client/download.ts) ──

const kept = new Map<string, RobotFile>();
let keptCount = 0;

class Link {
  href = '';
  download = '';

  click(): void {
    const text = kept.get(this.href)?.text;
    if (text !== undefined && text !== null) {
      host.saveText(text, this.download).then(
        (saved) => saved && notify(`Saved ${this.download}`),
        (e: unknown) => notify(`Could not save ${this.download}: ${e instanceof Error ? e.message : e}`, 'error'),
      );
    } else if (!this.href.startsWith('blob:')) {
      void download(pathOf(this.href), this.download);
    }
  }
}

const files = {
  createObjectURL(file: RobotFile): string {
    const url = `blob:${++keptCount}`;
    kept.set(url, file);
    return url;
  },
  revokeObjectURL: (url: string) => void kept.delete(url),
};
Object.assign(URL, files);

// ── The page itself ──

const location = {
  protocol: 'http:',
  host: 'robot',
  href: `${ORIGIN}/`,
  reload: startAgain,
  replace: startAgain,
  // Another panel (src/client/panel_hash.ts)
  set hash(hash: string) {
    goTo(hash);
  },
};

const clipboard = { writeText: async (text: string) => host.copy(text) };

const crypto = {
  getRandomValues<Values extends Uint8Array | Uint16Array | Uint32Array>(values: Values): Values {
    new Uint8Array(values.buffer, values.byteOffset, values.byteLength).set(new Uint8Array(host.random(values.byteLength)));
    return values;
  },
};

// The app is closed by Android when it needs the room, not by its user: what a
// page keeps for as long as its tab is kept as the rest
function storage(prefix: string) {
  return {
    getItem: (key: string) => host.kept(prefix + key),
    setItem(key: string, text: string) {
      if (!host.keep(prefix + key, String(text))) {
        throw new Error('The phone keeps no more of this robot');
      }
    },
    removeItem: (key: string) => void host.keep(prefix + key, null),
  };
}

const provided: Record<string, unknown> = {
  localStorage: storage(''),
  sessionStorage: storage('session:'),
  crypto,
  location,
  // The terminal's emulator asks what it runs on
  navigator: { clipboard, userAgent: 'Android', platform: 'Android' },
  isSecureContext: true,
  document: page,
  WebSocket: RobotSocket,
  fetch: robotFetch,
  Blob: RobotFile,
  createImageBitmap,
};
for (const [name, value] of Object.entries(provided)) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
