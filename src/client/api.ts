// The server's REST API (see src/server/http.ts): this server's own (api: the
// panels, the plugins, a hub's robots), and what a target's widgets reach
// (targetApi: its topics, files and uploads), on this server or on a robot of
// a hub, through the hub (/robots/<id>/api/..., src/server/hub.ts).

import type {
  FsAnalysis,
  FsConflict,
  FsDetails,
  FsDisk,
  FsListing,
  FsOperation,
  FsPlaces,
  FsResult,
  FsSaved,
  FsText,
} from '../shared/file_manager.ts';
import type { Role } from '../shared/auth.ts';
import type { Panel, PanelSummary, TopicInfo } from '../shared/panel.ts';
import type { PanelFile } from './panel_files.ts';
import { DASHBOARD_CLIENT_HEADER, type PluginInfo, type ServerInfo } from '../shared/protocol.ts';
import { robotBase, targetKey, type RobotInfo, type Target } from '../shared/robots.ts';
import { checkSession } from './auth.ts';
import { home, shownConnection } from './connections.ts';

// An error the server answered with: its HTTP status, and what it says.
// Unreachable, fetch's TypeError instead.
// What went wrong, as shown to the user
export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export class ApiError extends Error {
  readonly status: number;
  // What else the server said, e.g. a robot's certificate's fingerprint
  readonly body: Record<string, unknown>;

  constructor(status: number, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

// So that the server's change notification can name us as the author: the
// page's connection to this server's
export function clientHeader(): Record<string, string> {
  return { [DASHBOARD_CLIENT_HEADER]: home().clientId ?? '' };
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...clientHeader(),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    if (response.status === 401) {
      // Signed out meanwhile: back to the sign-in
      void checkSession();
    }
    let message = `${response.status} ${response.statusText}`;
    let answer: Record<string, unknown> = {};
    try {
      answer = (await response.json()) as Record<string, unknown>;
      message = typeof answer.error === 'string' ? answer.error : message;
    } catch {
      // Not our JSON error, e.g. the server is down behind Vite's proxy
    }
    throw new ApiError(response.status, message, answer);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

const panelUrl = (id: string) => `/api/panels/${encodeURIComponent(id)}`;

// The robot's files a page browses for (see src/server/files.ts): images,
// behavior trees (XML), rosbags (their folders or files), parameter files
// (YAML), or folders only
export type FileKind = 'image' | 'behavior-tree' | 'bag' | 'yaml' | 'folder';

export interface DirectoryListing {
  dir: string;
  parent: string | null;
  entries: { name: string; kind: 'dir' | FileKind }[];
}

async function upload(base: string, file: Blob): Promise<{ name: string }> {
  const response = await fetch(`${base}/api/uploads`, {
    method: 'POST',
    headers: clientHeader(),
    body: file,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? `${response.status} ${response.statusText}`);
  }
  return (await response.json()) as { name: string };
}

// The URL of an image the widgets name: a robot path (/..., ~/...), a
// package's file (package://<package>/<path>), or an upload (uploads/<name>);
// null if none of them. base: of the target's API ('' or /robots/<id>).
function imageUrlOf(base: string, image: string): string | null {
  const value = image.trim();
  if (value.startsWith('uploads/')) {
    return `${base}/api/uploads/${encodeURIComponent(value.slice('uploads/'.length))}`;
  }
  const packaged = /^package:\/\/([^/]+)\/(.+)$/.exec(value);
  if (packaged) {
    return packageUrlOf(base, packaged[1], packaged[2]);
  }
  if (value.startsWith('/') || value.startsWith('~/')) {
    return `${base}/api/files?path=${encodeURIComponent(value)}`;
  }
  return null;
}

function packageUrlOf(base: string, pkg: string, file: string): string {
  return `${base}/api/packages/${encodeURIComponent(pkg)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

// What the shown panel reaches' (the widgets have theirs: useApi())
export function imageUrl(image: string): string | null {
  return shownApi().imageUrl(image);
}

// This server's own: its panels, its plugins, a hub's robots
export const api = {
  listPanels: () => request<PanelSummary[]>('GET', '/api/panels'),
  getPanel: (id: string) => request<Panel>('GET', panelUrl(id)),
  // minRole: viewers' if not given (an imported file of before)
  createPanel: (panel: PanelFile) => request<Panel>('POST', '/api/panels', panel),
  savePanel: (panel: Panel) => request<Panel>('PUT', panelUrl(panel.id), panel),
  deletePanel: (id: string) => request<void>('DELETE', panelUrl(id)),
  listPlugins: () => request<PluginInfo[]>('GET', '/api/plugins'),
  // A hub's (tassello --hub)
  listRobots: () => request<RobotInfo[]>('GET', '/api/robots'),
  // 409 with a fingerprint: a certificate to confirm
  addRobot: (robot: NewRobot) => request<{ robot: RobotInfo; info: ServerInfo }>('POST', '/api/robots', robot),
  updateRobot: (id: string, changes: Partial<Pick<RobotInfo, 'name' | 'tags' | 'minRole'>>) =>
    request<RobotInfo>('PUT', `/api/robots/${encodeURIComponent(id)}`, changes),
  removeRobot: (id: string) => request<void>('DELETE', `/api/robots/${encodeURIComponent(id)}`),
  // A robot's own panels, to import (administrators)
  listRobotPanels: (robot: string) => request<PanelSummary[]>('GET', `${robotBase(robot)}/api/panels`),
  getRobotPanel: (robot: string, id: string) =>
    request<Panel>('GET', `${robotBase(robot)}/api/panels/${encodeURIComponent(id)}`),
};

// A robot added to a hub: with a token it gave, or by signing in on it as one
// of its administrators
export interface NewRobot {
  id: string;
  name: string;
  url: string;
  tags: string[];
  minRole: Role;
  token?: string;
  login?: { username: string; password: string };
  // Of its certificate, confirmed
  fingerprint?: string;
  // Of the token made by signing in
  role?: Role;
}

// <base>/api/fs/<action>?…, a parameter repeated for each of a list's values
function fsUrl(base: string, action: string, parameters: Record<string, string | string[] | null | undefined> = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(parameters)) {
    for (const item of value === null || value === undefined ? [] : [value].flat()) {
      query.append(key, item);
    }
  }
  const text = query.toString();
  return `${base}/api/fs/${action}${text ? `?${text}` : ''}`;
}

export interface Upload {
  // The server's result: the file's path, or (skipped) its name in conflicts
  result: Promise<FsResult>;
  abort: () => void;
}

// The file manager's API (see src/shared/file_manager.ts): any file of the
// robot. Polled reads resolve with undefined while what they know is current.
function fsApiOf(base: string) {
  const uploadUrl = (folder: string, name: string, conflict: FsConflict) => fsUrl(base, 'upload', { path: folder, name, conflict });
  return {
    places: () => request<FsPlaces>('GET', fsUrl(base, 'places')),
    list: (path: string, known?: string) => request<FsListing | undefined>('GET', fsUrl(base, 'list', { path, known })),
    details: (path: string) => request<FsDetails>('GET', fsUrl(base, 'details', { path })),
    disks: () => request<FsDisk[]>('GET', fsUrl(base, 'disks')),
    analyze: (path: string) => request<FsAnalysis>('GET', fsUrl(base, 'analysis', { path })),
    readText: (path: string, stamp?: string) => request<FsText | undefined>('GET', fsUrl(base, 'text', { path, stamp })),
    saveText: (path: string, text: string, baseStamp: string | null, create = false) =>
      request<FsSaved>('PUT', fsUrl(base, 'text'), { path, text, base: baseStamp, create }),
    operate: (operation: FsOperation) => request<FsResult>('POST', fsUrl(base, 'op'), operation),
    // A file as it is; folders, or several entries of a folder, as a .tar.gz
    downloadUrl: (paths: string[]) => fsUrl(base, 'download', { path: paths }),
    // An image, to show; stamp: of the version wanted, for the browser's cache
    viewUrl: (path: string, stamp?: string) => fsUrl(base, 'view', { path, v: stamp }),
    // A file into the folder, as name: within folders of its own (sub/name),
    // made as needed
    uploadUrl,
    // With its progress, in bytes sent
    upload(folder: string, name: string, file: Blob, conflict: FsConflict, onProgress: (sent: number) => void): Upload {
      const xhr = new XMLHttpRequest();
      const result = new Promise<FsResult>((resolve, reject) => {
        xhr.open('POST', uploadUrl(folder, name, conflict));
        for (const [header, value] of Object.entries(clientHeader())) {
          xhr.setRequestHeader(header, value);
        }
        xhr.upload.onprogress = (event) => onProgress(event.loaded);
        xhr.onload = () => {
          let body: (FsResult & { error?: string }) | null = null;
          try {
            body = JSON.parse(xhr.responseText) as FsResult & { error?: string };
          } catch {
            // Not our JSON: an error page of a proxy
          }
          if (xhr.status >= 200 && xhr.status < 300 && body) {
            resolve(body);
          } else {
            reject(new Error(body?.error ?? `${xhr.status} ${xhr.statusText}`));
          }
        };
        xhr.onerror = () => reject(new Error('Cannot reach the robot'));
        xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'));
        xhr.send(file);
      });
      return { result, abort: () => xhr.abort() };
    },
  };
}

export type FsApi = ReturnType<typeof fsApiOf>;

// What a target's widgets reach of its server's REST API: this server's, or a
// robot's through the hub
export interface TargetApi {
  // '' or /robots/<id>
  base: string;
  // Of the target's ROS domain
  listTopics(): Promise<TopicInfo[]>;
  listFiles(dir: string, kind?: FileKind): Promise<DirectoryListing>;
  // An image or a behavior tree, kept by the target's server; resolves with
  // its value for a widget: uploads/<name>
  uploadFile(file: Blob): Promise<string>;
  imageUrl(image: string): string | null;
  // A file of a ROS package's share directory (package://<package>/<path>)
  packageUrl(pkg: string, path: string): string;
  info(): Promise<ServerInfo>;
  fs: FsApi;
}

const targetApis = new Map<string, TargetApi>();

export function targetApi(target: Target): TargetApi {
  const key = targetKey(target);
  let made = targetApis.get(key);
  if (!made) {
    const base = robotBase(target.robot);
    const domain = target.domainId === null ? '' : `?domain=${target.domainId}`;
    made = {
      base,
      listTopics: () => request<TopicInfo[]>('GET', `${base}/api/topics${domain}`),
      listFiles: (dir, kind = 'image') =>
        request<DirectoryListing>('GET', `${base}/api/files/list?${new URLSearchParams({ dir, kind })}`),
      uploadFile: async (file) => `uploads/${(await upload(base, file)).name}`,
      imageUrl: (image) => imageUrlOf(base, image),
      packageUrl: (pkg, path) => packageUrlOf(base, pkg, path),
      info: () => request<ServerInfo>('GET', `${base}/api/info`),
      fs: fsApiOf(base),
    };
    targetApis.set(key, made);
  }
  return made;
}

// The shown panel's target's API: what the plugins of before reach
export function shownApi(): TargetApi {
  return targetApi(shownConnection().target);
}

// The shown panel's target's file manager API (the widgets have theirs:
// useApi().fs), for the plugins of before
export const fsApi: FsApi = new Proxy({} as FsApi, {
  get: (_object, key) => targetApi(shownConnection().target).fs[key as keyof FsApi],
});
