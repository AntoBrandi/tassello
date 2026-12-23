import { createHash, randomBytes } from 'node:crypto';
import { existsSync, promises as fs, readFileSync, realpathSync } from 'node:fs';
import { STATUS_CODES, type IncomingHttpHeaders } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Duplex } from 'node:stream';

import type { WebSocket } from 'ws';

// What the server logs through: the ROS node's logger (rosout and stdout)
export interface Logger {
  debug(message: string): unknown;
  info(message: string): unknown;
  warn(message: string): unknown;
  error(message: string): unknown;
}

// A message's time, in ms (of the robot's clock, or of the simulation's)
export interface Stamp {
  sec: number;
  nanosec: number;
}

export function milliseconds(stamp: Stamp): number {
  return stamp.sec * 1000 + stamp.nanosec / 1e6;
}

// The share directory of a ROS package, from the ament index of the sourced
// workspaces (like `ros2 pkg prefix --share`); null if not installed.
export function packageShareDirectory(name: string): string | null {
  for (const prefix of (process.env.AMENT_PREFIX_PATH ?? '').split(':')) {
    if (prefix && existsSync(path.join(prefix, 'share/ament_index/resource_index/packages', name))) {
      return path.join(prefix, 'share', name);
    }
  }
  return null;
}

// ~/.local/share/tassello/panels
export function defaultPanelsDirectory(): string {
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(data, 'tassello', 'panels');
}

// The users and their sessions: apart from the panels, which are copied
// between robots
export function defaultAuthDirectory(): string {
  const data = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(data, 'tassello', 'auth');
}

// Tassello's package folder, where its package.json is: the server runs from
// src/server (development) or dist/server (built), both two levels down
export function tasselloRoot(): string {
  return path.resolve(import.meta.dirname, '..', '..');
}

// Topic names as the ROS graph reports them: absolute, no trailing slash
// Tassello's version, from its package.json
let version: string | null = null;
export function tasselloVersion(): string {
  if (version === null) {
    try {
      version = String((JSON.parse(readFileSync(path.join(tasselloRoot(), 'package.json'), 'utf8')) as { version?: unknown }).version ?? '');
    } catch {
      version = '';
    }
  }
  return version;
}

export function absoluteTopic(topic: string): string {
  const trimmed = topic.trim().replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

// Whether the page that opened a WebSocket is one of the dashboard's own.
// Browsers say which site a page is from (Origin), and another site's page
// cannot change it; the dashboard's is the host the page reached: the Host
// header, or the X-Forwarded-Host of a reverse proxy. Programs other than
// browsers send no Origin.
export function ownPage(headers: IncomingHttpHeaders): boolean {
  if (headers.origin === undefined) {
    return true;
  }
  let host: string;
  try {
    host = new URL(headers.origin).host.toLowerCase();
  } catch {
    // "null": a sandboxed frame, a file
    return false;
  }
  const forwarded = headers['x-forwarded-host'];
  const proxied = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0].trim();
  return [headers.host, proxied].some((reached) => reached?.toLowerCase() === host);
}

// Folders whose files the dashboard never reads for a page, by their real
// paths: the users' (their password hashes), which even an operator's File
// Manager must not hand over
const secretFolders: string[] = [];

export function keepSecret(folder: string): void {
  let real = path.resolve(folder);
  try {
    real = realpathSync(real);
  } catch {
    // Not made yet: as named
  }
  secretFolders.push(real);
}

// The file, or what its links lead to, is in a secret folder
export async function isSecret(file: string): Promise<boolean> {
  const real = await fs.realpath(file).catch(() => path.resolve(file));
  return secretFolders.some((folder) => real === folder || real.startsWith(folder + path.sep));
}

// The secret folders in folder, relative to it: what an archive of it leaves out
export function secretsUnder(folder: string): string[] {
  const base = path.resolve(folder);
  const prefix = base === path.sep ? base : base + path.sep;
  return secretFolders.filter((secret) => secret.startsWith(prefix)).map((secret) => path.relative(base, secret));
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// Colours and cursor movements of terminal output
const ANSI_ESCAPES = /\x1b\[[0-9;?]*[ -/]*[@-~]/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI_ESCAPES, '');
}

// A ROS message as JSON: rclnodejs gives numeric arrays as typed arrays, which
// JSON.stringify writes as objects, and 64 bit integers as BigInt, which it
// refuses
export function toJson(value: unknown): unknown {
  if (typeof value === 'bigint') {
    return Number(value);
  }
  if (ArrayBuffer.isView(value)) {
    return Array.from(value as unknown as ArrayLike<number | bigint>, (v) => (typeof v === 'bigint' ? Number(v) : v));
  }
  if (Array.isArray(value)) {
    return value.map(toJson);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, toJson(v)]));
  }
  return value;
}

// Of a file as it is on disk: changes when it is written, in place or by a
// rename over it
export function fileVersion(stat: { size: number; mtimeMs: number; ino: number }): string {
  return `${stat.size}-${stat.mtimeMs}-${stat.ino}`;
}

// Writes a file only the server's user reads (0600), whole or not at all: a
// temporary file renamed over it. Returns its version (fileVersion).
export async function writePrivateFile(file: string, text: string): Promise<string> {
  const temporary = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await fs.writeFile(temporary, text, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporary, file);
  } catch (e) {
    await fs.rm(temporary, { force: true });
    throw e;
  }
  return fileVersion(await fs.stat(file));
}

// Of a file's content
export function contentVersion(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

// Writes the file anew, at once: a temporary file renamed over it, keeping
// its mode; in place if that cannot be (a folder the server cannot write in,
// a file of another user's)
export async function replaceFile(file: string, text: string): Promise<void> {
  const stat = await fs.stat(file);
  if (stat.uid === process.getuid?.()) {
    const temporary = path.join(path.dirname(file), `.${path.basename(file)}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      await fs.writeFile(temporary, text, { mode: stat.mode & 0o7777, flag: 'wx' });
      await fs.rename(temporary, file);
      return;
    } catch {
      await fs.rm(temporary, { force: true });
    }
  }
  await fs.writeFile(file, text);
}

export const DEFAULT_FRAME_ANCESTORS = "'none'";

// A CSP source list of sites whose pages may frame the dashboard: 'none',
// 'self', or origins such as https://ops.example.com or https://*.example.com
const FRAME_SOURCE = /^(?:'self'|https?:|https?:\/\/(?:\*\.)?[a-z0-9.-]+(?::(?:\d{1,5}|\*))?)$/i;

// Throws what is wrong with a --frame-ancestors list; else the list
export function checkFrameAncestors(value: string): string {
  const sources = value.trim().split(/\s+/).filter(Boolean);
  if (sources.length === 1 && sources[0] === "'none'") {
    return "'none'";
  }
  const wrong = sources.find((source) => !FRAME_SOURCE.test(source));
  if (sources.length === 0 || wrong !== undefined) {
    throw new Error(
      `--frame-ancestors: ${wrong === undefined ? 'empty' : `"${wrong}" is not`} 'none', 'self' or an origin such as https://ops.example.com`,
    );
  }
  return sources.join(' ');
}

// Who may frame the page: nobody unless sites are given, then those only
// (X-Frame-Options cannot list them, so it is left out)
export function frameHeaders(frameAncestors: string): Record<string, string> {
  return frameAncestors === DEFAULT_FRAME_ANCESTORS
    ? { 'Content-Security-Policy': "frame-ancestors 'none'", 'X-Frame-Options': 'DENY' }
    : { 'Content-Security-Policy': `frame-ancestors ${frameAncestors}` };
}

// Connections that miss a ping for this long are dropped: a page whose
// network vanished never closes its socket by itself
const HEARTBEAT_MS = 10_000;

// Drops a connection that stops answering pings
export function keepAlive(ws: WebSocket, what: string, logger: Logger): void {
  let alive = true;
  ws.on('pong', () => {
    alive = true;
  });
  const heartbeat = setInterval(() => {
    if (!alive) {
      logger.warn(`${what} stopped answering: dropping it`);
      ws.terminate();
      return;
    }
    alive = false;
    ws.ping();
  }, HEARTBEAT_MS);
  ws.on('close', () => clearInterval(heartbeat));
}

// A WebSocket upgrade refused, with an HTTP answer
export function refuseUpgrade(socket: Duplex, status: number, reason: string): void {
  if (socket.writable) {
    const body = `${reason}\n`;
    socket.write(
      `HTTP/1.1 ${status} ${STATUS_CODES[status] ?? ''}\r\nConnection: close\r\n` +
        `Content-Type: text/plain; charset=utf-8\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
    );
  }
  socket.destroy();
}
