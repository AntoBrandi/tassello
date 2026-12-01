// TCP connections carried by a hub's link (/hub-link): the hub's robots reach
// a port of the hub's computer at their own 127.0.0.1, though the network
// lets the hub reach them and not them reach it (a VPN, a NAT). The robot's
// Tassello listens on its loopback for each port the hub forwards; each
// connection made there opens a stream over the link, which the hub connects
// to its own port. The bytes go as they are: HTTP, its long waits and its
// uploads, anything over TCP.
//
// On the link, binary messages are a stream's bytes (frame: its id, then
// them), text ones the link's JSON (link.forward, link.forwarding, link.open,
// link.end in src/shared/protocol.ts).

import { EventEmitter } from 'node:events';
import net from 'node:net';

import { WebSocket } from 'ws';

import type { LinkMessage } from '../shared/protocol.ts';
import { errorMessage, type Logger } from './util.ts';

// What a robot may listen on: no port of the system's
export const MIN_FORWARD_PORT = 1024;

export function isForwardPort(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= MIN_FORWARD_PORT && (value as number) <= 65535;
}

// How a robot listens for a port its hub forwards: error null once it does
export interface ForwardStatus {
  port: number;
  error: string | null;
}

// A stream's bytes on the link: its id (4 bytes, big-endian), then them
export function frame(stream: number, data: Buffer): Buffer {
  const header = Buffer.allocUnsafe(4);
  header.writeUInt32BE(stream, 0);
  return Buffer.concat([header, data]);
}

export function unframe(data: Buffer): { stream: number; data: Buffer } | null {
  return data.length < 4 ? null : { stream: data.readUInt32BE(0), data: data.subarray(4) };
}

// The link's own buffer, past which the connections stop being read until
// it is sent: a fast sender does not fill the hub's memory
const HIGH_WATER = 1024 * 1024;
const LOW_WATER = 256 * 1024;
const DRAIN_POLL_MS = 20;

// The streams of one link, on either side: each a local TCP connection
export class StreamMux {
  private readonly ws: WebSocket;
  private readonly sockets = new Map<number, net.Socket>();
  // Ended by the other side: not told back
  private readonly endedThere = new Set<number>();
  // Those whose writes wait: the link is not read meanwhile
  private readonly blocked = new Set<number>();
  private paused = false;
  private drainTimer: NodeJS.Timeout | null = null;
  private readonly sendEnd: (stream: number, error: string | null) => void;

  constructor(ws: WebSocket, sendEnd: (stream: number, error: string | null) => void) {
    this.ws = ws;
    this.sendEnd = sendEnd;
  }

  get size(): number {
    return this.sockets.size;
  }

  add(stream: number, socket: net.Socket): void {
    this.sockets.set(stream, socket);
    socket.setNoDelay(true);
    if (this.paused) {
      socket.pause();
    }
    let error: string | null = null;
    socket.on('data', (data: Buffer) => {
      if (this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(frame(stream, data));
        this.watchBuffer();
      }
    });
    socket.on('drain', () => this.unblock(stream));
    socket.on('error', (e) => {
      error = errorMessage(e);
    });
    socket.on('close', () => {
      if (this.sockets.get(stream) !== socket) {
        return;
      }
      this.sockets.delete(stream);
      this.unblock(stream);
      if (!this.endedThere.delete(stream)) {
        this.sendEnd(stream, error);
      }
    });
  }

  // A stream's bytes from the link
  onFrame(data: Buffer): void {
    const framed = unframe(data);
    const socket = framed && this.sockets.get(framed.stream);
    if (!framed || !socket || socket.destroyed) {
      return;
    }
    if (!socket.write(framed.data) && !this.blocked.has(framed.stream)) {
      this.blocked.add(framed.stream);
      if (this.blocked.size === 1) {
        this.ws.pause();
      }
    }
  }

  // The other side's connection ended: this one ends once what it sent is
  // written, or at once if it failed
  end(stream: number, error: string | null): void {
    const socket = this.sockets.get(stream);
    if (!socket) {
      return;
    }
    this.endedThere.add(stream);
    if (error) {
      socket.destroy();
    } else {
      socket.end();
    }
  }

  destroy(stream: number): void {
    this.sockets.get(stream)?.destroy();
  }

  // The link closed: its connections with it
  closeAll(): void {
    if (this.drainTimer) {
      clearInterval(this.drainTimer);
      this.drainTimer = null;
    }
    for (const [stream, socket] of this.sockets) {
      this.endedThere.add(stream);
      socket.destroy();
    }
    this.sockets.clear();
    this.blocked.clear();
  }

  private unblock(stream: number): void {
    if (this.blocked.delete(stream) && this.blocked.size === 0 && this.ws.isPaused) {
      this.ws.resume();
    }
  }

  private watchBuffer(): void {
    if (this.paused || this.ws.bufferedAmount < HIGH_WATER) {
      return;
    }
    this.paused = true;
    for (const socket of this.sockets.values()) {
      socket.pause();
    }
    this.drainTimer = setInterval(() => {
      if (this.ws.bufferedAmount > LOW_WATER && this.ws.readyState === WebSocket.OPEN) {
        return;
      }
      clearInterval(this.drainTimer!);
      this.drainTimer = null;
      this.paused = false;
      for (const socket of this.sockets.values()) {
        socket.resume();
      }
    }, DRAIN_POLL_MS);
  }
}

// How often a robot tries again a port it could not listen on (taken by
// another hub's link, or by the link before this one, not closed yet)
const RETRY_LISTEN_MS = 5000;

// The robot's side: listens on its loopback for the ports the hub forwards,
// each connection there a stream to the hub
export class RobotForwards {
  readonly mux: StreamMux;
  private readonly listeners = new Map<number, { server: net.Server | null; error: string | null; retry: NodeJS.Timeout | null }>();
  private readonly streamPorts = new Map<number, number>();
  private nextStream = 1;
  private closed = false;
  private readonly send: (message: LinkMessage) => void;
  private readonly logger: Logger;
  private readonly what: string;

  constructor(ws: WebSocket, send: (message: LinkMessage) => void, logger: Logger, what: string) {
    this.send = send;
    this.logger = logger;
    this.what = what;
    this.mux = new StreamMux(ws, (stream, error) => {
      this.streamPorts.delete(stream);
      send({ type: 'link.end', stream, error });
    });
  }

  // The hub's ports: listened on, those no longer forwarded closed
  set(ports: number[]): void {
    if (this.closed) {
      return;
    }
    const wanted = new Set(ports.filter(isForwardPort));
    for (const port of [...this.listeners.keys()]) {
      if (!wanted.has(port)) {
        this.unlisten(port);
      }
    }
    for (const port of wanted) {
      if (!this.listeners.has(port)) {
        this.listeners.set(port, { server: null, error: 'Not listening yet', retry: null });
        this.listen(port);
      }
    }
    this.report();
  }

  // Ports refused: said for each
  refuse(ports: number[], why: string): void {
    this.send({ type: 'link.forwarding', forwards: ports.map((port) => ({ port, error: why })) });
  }

  close(): void {
    this.closed = true;
    for (const port of [...this.listeners.keys()]) {
      this.unlisten(port);
    }
    this.mux.closeAll();
  }

  private listen(port: number): void {
    const entry = this.listeners.get(port);
    if (!entry || this.closed) {
      return;
    }
    entry.retry = null;
    const server = net.createServer((socket) => {
      const stream = this.nextStream;
      this.nextStream = this.nextStream >= 0xffffffff ? 1 : this.nextStream + 1;
      this.streamPorts.set(stream, port);
      this.send({ type: 'link.open', stream, port });
      this.mux.add(stream, socket);
    });
    entry.server = server;
    server.on('listening', () => {
      entry.error = null;
      this.logger.info(`${this.what}: 127.0.0.1:${port} reaches the hub's port ${port}`);
      this.report();
    });
    server.on('error', (e) => {
      const error = `127.0.0.1:${port}: ${errorMessage(e)}`;
      if (entry.error !== error) {
        this.logger.warn(`${this.what}: cannot listen on ${error}`);
      }
      entry.error = error;
      entry.server = null;
      server.close();
      this.report();
      if (this.listeners.get(port) === entry && !this.closed) {
        entry.retry = setTimeout(() => this.listen(port), RETRY_LISTEN_MS);
      }
    });
    server.listen(port, '127.0.0.1');
  }

  private unlisten(port: number): void {
    const entry = this.listeners.get(port);
    if (!entry) {
      return;
    }
    this.listeners.delete(port);
    if (entry.retry) {
      clearTimeout(entry.retry);
    }
    entry.server?.close();
    for (const [stream, of] of this.streamPorts) {
      if (of === port) {
        this.mux.destroy(stream);
      }
    }
  }

  private report(): void {
    this.send({
      type: 'link.forwarding',
      forwards: [...this.listeners].map(([port, entry]) => ({ port, error: entry.error })),
    });
  }
}

// The ports a hub forwards to its robots, each to a host of the hub's side
// (its own 127.0.0.1 unless said): from its command line and its plugins,
// each as many times as asked, until each asking stops
export class ForwardRegistry extends EventEmitter<{ changed: [] }> {
  private readonly entries = new Map<number, { host: string; count: number }>();

  // Returns what stops this asking
  add(port: number, host = '127.0.0.1'): () => void {
    if (!isForwardPort(port)) {
      throw new Error(`A forwarded port is an integer from ${MIN_FORWARD_PORT} to 65535, not ${String(port)}`);
    }
    const target = host.trim();
    if (!target) {
      throw new Error('A forwarded port needs the host it reaches');
    }
    const entry = this.entries.get(port);
    if (entry && entry.host !== target) {
      throw new Error(`Port ${port} is forwarded to ${entry.host} already, not to ${target}`);
    }
    if (entry) {
      entry.count++;
    } else {
      this.entries.set(port, { host: target, count: 1 });
      this.emit('changed');
    }
    let stopped = false;
    return () => {
      if (stopped) {
        return;
      }
      stopped = true;
      const now = this.entries.get(port);
      if (now && --now.count === 0) {
        this.entries.delete(port);
        this.emit('changed');
      }
    };
  }

  // Port: the host it reaches
  get map(): ReadonlyMap<number, string> {
    return new Map([...this.entries].map(([port, { host }]) => [port, host]));
  }
}

// A command line's --forward: [host:]port
export function parseForward(text: string): { port: number; host: string } {
  const at = text.lastIndexOf(':');
  const host = at < 0 ? '127.0.0.1' : text.slice(0, at).replace(/^\[(.*)\]$/, '$1');
  const port = Number(at < 0 ? text : text.slice(at + 1));
  if (!isForwardPort(port) || !host) {
    throw new Error(`--forward ${text}: [host:]port, the port from ${MIN_FORWARD_PORT} to 65535`);
  }
  return { port, host };
}
