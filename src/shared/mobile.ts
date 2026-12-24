// What the app for phones and a robot's Tassello agree on: all of it, so that
// an app reaches robots of other versions of Tassello than the one it was made
// with. The rest (the widgets, the WebSocket's protocol) the robot gives the
// app, as it gives browsers the page.
//
//   _tassello._tcp      the robot's announcement on its network (mDNS,
//                       src/server/announce.ts), with ANNOUNCED_KEYS
//   GET /api/identity   RobotIdentity, without signing in
//   /api/auth/devices   the phones' keys (src/shared/auth.ts)
//   GET /api/status     RobotSummary, for the list of robots, a viewer's
//   GET /api/mobile     MobileCode: what the app runs to show the robot's widgets,
//                       a viewer's
//   MobileHost          what that code gets from the app
//   RobotLink           what the code a phone scans says

// Raised when what is above changes in a way an app must know of
export const MOBILE_CONTRACT = 1;

export const MDNS_TYPE = 'tassello';

// The announcement's TXT record. The name is the service's own.
export const ANNOUNCED_KEYS = {
  // RobotIdentity's
  id: 'id',
  // MOBILE_CONTRACT
  contract: 'v',
  // "1": served over HTTPS
  tls: 'tls',
} as const;

// Which robot this is, for who has not signed in yet
export interface RobotIdentity {
  // Made at random at its first start, kept: the robot's, whatever its address
  id: string;
  // Of tassello --name, else the computer's
  name: string;
  // The MOBILE_CONTRACT it speaks
  contract: number;
  // Sign-in is on
  auth: boolean;
  // A hub (tassello --hub)
  hub: boolean;
}

// 16 random bytes, base64url
export const ROBOT_ID_PATTERN = /^[A-Za-z0-9_-]{22}$/;

// A DNS label's: the name of an mDNS service
export const MAX_ROBOT_NAME_BYTES = 63;

// What is wrong with a robot's name, null if nothing
export function robotNameProblem(name: string): string | null {
  if (!name.trim()) {
    return 'empty';
  }
  if (/\p{Cc}/u.test(name)) {
    return 'it has control characters';
  }
  return new TextEncoder().encode(name.trim()).length > MAX_ROBOT_NAME_BYTES ? `at most ${MAX_ROBOT_NAME_BYTES} bytes` : null;
}

// ── The list of robots ──

// How the robot is, at a glance; null for what it does not say
export interface RobotSummary {
  // 0 to 100
  battery: number | null;
  charging: boolean | null;
  emergencyStop: boolean | null;
  // null: none received
  diagnostics: DiagnosticsSummary | null;
}

export interface DiagnosticsSummary {
  // The worst of them: errors, then statuses no longer received, then warnings
  level: 'ok' | 'warning' | 'error' | 'stale';
  errors: number;
  warnings: number;
  stale: number;
  // null when all is well
  worst: { name: string; message: string } | null;
}

// ── The widgets' code ──

export interface MobileCode {
  // The MOBILE_CONTRACT it was made for
  contract: number;
  // To run in this order: Tassello's own, then the plugins'
  modules: MobileModule[];
}

export interface MobileModule {
  // The plugin's package name; null: Tassello's own
  plugin: string | null;
  // null, or its name if it is a part of the module, which is run when first
  // asked for, by require('./name'): what is large, and seldom shown
  part: string | null;
  version: string;
  // Plain JavaScript, at this path of the robot, a viewer's
  url: string;
  // The SHA-256 of the file, hex: a phone that has it does not fetch it again,
  // and runs nothing else
  hash: string;
  size: number;
}

// What a module starts with, so that the app knows it was built for phones:
// tasselloMobile() of tassello/vite puts it. Of others the app's JavaScript
// engine would run some code wrongly, without an error (docs/mobile.md).
export const MODULE_MARK = `/* tassello-mobile ${MOBILE_CONTRACT} */`;

// Why the app does not run a module, null if it does
export function moduleProblem(code: string): string | null {
  const contract = Number(/^\/\* tassello-mobile (\d{1,6}) \*\//.exec(code)?.[1] ?? 0);
  if (contract === 0) {
    return 'its module for phones was not built with tasselloMobile() of tassello/vite';
  }
  return contract > MOBILE_CONTRACT ? 'its module for phones is for a newer version of the app' : null;
}

// ── What runs the widgets' code ──
//
// The app runs the modules in a JavaScript engine of that robot's alone, each
// as CommonJS. They get from the app, by require, React, React Native's parts
// that draw and are touched, react-native-svg, Skia, Gesture Handler, and
// `host` of tassello/host. Tassello's own exports a MobileEntry; the plugins'
// get its `native` as tassello/native, and export their plugin by default. For
// a view to draw in with WebGL 2 there is tassello/gl; and of three.js and
// tassello/viewer, which the plugins' displays are made with, the exports of
// VIEWER_PART, run once one of them is used.

export interface MobileHost {
  // The MOBILE_CONTRACT the app speaks
  contract: number;
  // The robot, as the app knows it; its address as RobotLink's
  robot: { name: string; address: string };
  // Of the robot's REST API (path: /api/...), as the phone's user
  request(method: string, path: string, body: string | null): Promise<MobileAnswer>;
  // What it answers a GET as it is, an image or a mesh, up to 64 MB
  bytes(path: string): Promise<{ status: number; body: ArrayBuffer }>;
  // A file of the robot's (path: /api/...), kept where the user says on the
  // phone, by this name unless they say another; null: they said nowhere
  save(path: string, name: string, progress: (bytes: number) => void): MobileTransfer<MobileAnswer | null>;
  // Text, kept as save does; false: nowhere
  saveText(text: string, name: string): Promise<boolean>;
  // Files the user chooses on the phone, none if they choose not to
  pick(): Promise<MobileFile[]>;
  // One of them, of text (UTF-8), up to 8 MB
  readText(file: MobileFile): Promise<string>;
  // One of them, as the body of a POST
  upload(file: MobileFile, path: string, progress: (bytes: number) => void): MobileTransfer<MobileAnswer>;
  // A WebSocket of the robot's (path: /ws...)
  open(path: string, listener: MobileSocketListener): MobileSocket;
  // So many bytes that nobody can guess, up to 1024
  random(size: number): ArrayBuffer;
  // What the robot's code had the phone keep, by its name; null: nothing. The
  // app forgets it with the robot.
  kept(key: string): string | null;
  // null: no longer. false: not kept, 256 K characters being the most of all.
  keep(key: string, text: string | null): boolean;
  // To the phone's clipboard
  copy(text: string): void;
  // The text there, '' if none
  paste(): Promise<string>;
  // In the phone's browser, an http or https address
  openUrl(url: string): void;
  // Back to the app's list of robots
  close(): void;
  // The panels are on the screen: the app takes its "Loading…" away
  drawn(): void;
}

export interface MobileAnswer {
  status: number;
  // JSON, or text
  body: string;
}

export interface MobileFile {
  // The app's
  id: string;
  name: string;
  // -1: not known
  size: number;
}

export interface MobileTransfer<Outcome> {
  // Rejected if it did not get to the end
  result: Promise<Outcome>;
  cancel(): void;
}

export interface MobileSocketListener {
  opened(): void;
  text(text: string): void;
  bytes(data: ArrayBuffer): void;
  // code: a WebSocket's, SOCKET_SIGNED_OUT when the phone's key ended
  closed(code: number, reason: string): void;
}

export interface MobileSocket {
  // false: not open
  send(text: string): boolean;
  close(): void;
}

export const SOCKET_SIGNED_OUT = 4401;

export interface MobileEntry {
  // A React component
  Panels: (props: { plugins: MobilePluginModule[] }) => unknown;
  native: object;
}

// The demo robot's module (dist/demo/demo.js): the app holds it, with
// Tassello's own, for who has no robot at hand. The host it makes of the app's
// answers as a robot would.
export interface MobileDemo {
  demoHost(app: MobileHost): MobileHost;
}

// Of Tassello's own module, and what it exports
export const VIEWER_PART = 'viewer.js';
export interface MobileViewer {
  three: object;
  viewer: object;
}

// A plugin's module, run
export interface MobilePluginModule {
  name: string;
  version: string;
  // Its default export; undefined if it has none, or failed
  plugin: unknown;
  // Why it failed
  error: string | null;
}

// ── The robot's proof ──

// What the robot answers a phone's nonce with: the HMAC-SHA256 of this text
// (base64url), whose key is the SHA-256 of the phone's key, which both know.
// fingerprint: of the certificate the phone sees, null over HTTP.
export function proofText(robotId: string, nonce: string, fingerprint: string | null): string {
  return `tassello-proof\n${robotId}\n${nonce}\n${fingerprint ?? ''}`;
}

export const NONCE_PATTERN = /^[A-Za-z0-9_-]{22,128}$/;

// ── The code a phone scans ──

// A robot to add, as a QR code says it: tassello://robot?v=1&i=<id>&n=<name>
// &f=<fingerprint>&c=<code>&a=<address>,<address>…
export interface RobotLink {
  // MOBILE_CONTRACT
  contract: number;
  id: string;
  name: string;
  // Where it may be reached, the likeliest first: "192.168.1.40:8080", or
  // "https://robot.example.com" over HTTPS
  addresses: string[];
  // The SHA-256 of its certificate, base64url; null over HTTP
  fingerprint: string | null;
  // Signs its user in, once, for a few minutes; null with sign-in off
  code: string | null;
}

const LINK = 'tassello://robot?';
// What the page's QR codes hold (src/client/widgets/networking/qr.ts)
export const MAX_LINK_BYTES = 331;
// The name's, percent-encoded: the addresses need the room
const MAX_LINK_NAME = 60;
const ADDRESS_PATTERN = /^(?:https:\/\/)?(?:\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::\d{1,5})?$/i;

// As many of the addresses as fit
export function robotLink(robot: RobotLink): string {
  let name = '';
  for (const character of robot.name) {
    const longer = name + encodeURIComponent(character);
    if (longer.length > MAX_LINK_NAME) {
      break;
    }
    name = longer;
  }
  let link = `${LINK}v=${robot.contract}&i=${robot.id}&n=${name}`;
  link += robot.fingerprint ? `&f=${robot.fingerprint}` : '';
  link += robot.code ? `&c=${robot.code}` : '';
  let separator = '&a=';
  for (const address of robot.addresses.filter((address) => ADDRESS_PATTERN.test(address))) {
    if (link.length + separator.length + address.length <= MAX_LINK_BYTES) {
      link += separator + address;
      separator = ',';
    }
  }
  return link;
}

// null: not a robot's. Without URL, which the app's JavaScript engine has only
// in part.
export function parseRobotLink(text: string): RobotLink | null {
  if (!text.startsWith(LINK)) {
    return null;
  }
  const fields = new Map<string, string>();
  for (const part of text.slice(LINK.length).split('&')) {
    const at = part.indexOf('=');
    try {
      fields.set(part.slice(0, at), decodeURIComponent(part.slice(at + 1)));
    } catch {
      return null;
    }
  }
  const contract = Number(fields.get('v'));
  const id = fields.get('i') ?? '';
  const addresses = (fields.get('a') ?? '').split(',').filter((address) => ADDRESS_PATTERN.test(address));
  if (!Number.isInteger(contract) || contract < 1 || !ROBOT_ID_PATTERN.test(id) || addresses.length === 0) {
    return null;
  }
  return {
    contract,
    id,
    name: fields.get('n') || 'Robot',
    addresses,
    fingerprint: fields.get('f') || null,
    code: fields.get('c') || null,
  };
}
