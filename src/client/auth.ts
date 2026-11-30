// Who is signed in on the page, and the sign-in's REST API (see
// src/shared/auth.ts). Read once when the page loads: signing in or out, or a
// change of role, loads the page again.

import type { AuthStatus, AuthUser, NewToken, Role, TokenInfo, UserInfo } from '../shared/auth.ts';
import { LOCAL_PROVIDER, roleAtLeast } from '../shared/auth.ts';
import { DASHBOARD_CLIENT_HEADER } from '../shared/protocol.ts';

let status: AuthStatus | null = null;

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      [DASHBOARD_CLIENT_HEADER]: '',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      message = ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      // Not our JSON error
    }
    throw new Error(message);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export async function loadAuth(): Promise<AuthStatus> {
  status = await request<AuthStatus>('GET', '/api/auth/session');
  return status;
}

// Who signed in: an administrator if sign-in is off
export function currentUser(): AuthUser | null {
  return status?.user ?? null;
}

// Signed in with Tassello's own users: a password to change here
export function hasLocalPassword(): boolean {
  return currentUser()?.provider === LOCAL_PROVIDER;
}

// The label of the provider a user signs in with
export function providerLabel(id: string): string {
  return status?.providers.find((p) => p.id === id)?.label ?? id;
}

export function signInEnabled(): boolean {
  return status?.enabled ?? false;
}

// The page shows what the user may do; the server refuses the rest anyway
export function may(role: Role): boolean {
  const user = currentUser();
  return user !== null && roleAtLeast(user.role, role);
}

// Loads the page again: the sign-in, or the dashboard as who they are now
// Signing out: the page is leaving (perhaps for the identity provider's
// logout), and must not load itself again meanwhile, which would cancel that
let leaving = false;

function restart(): void {
  if (leaving) {
    return;
  }
  const url = new URL(location.href);
  if (url.searchParams.has('signin')) {
    url.searchParams.delete('signin');
    location.replace(url);
  } else {
    location.reload();
  }
}

// A hub (tassello --hub): its panels and widgets may reach other robots
export function isHub(): boolean {
  return status?.hub ?? false;
}

// This server's name
export function serverHostname(): string {
  return status?.hostname ?? '';
}

// Watching without signing in (--anonymous-role viewer)
export function isGuest(): boolean {
  return status?.anonymous ?? false;
}

// The sign-in page, for a guest
export function signInUrl(): string {
  const url = new URL(location.href);
  url.searchParams.set('signin', '');
  return url.toString();
}

export const auth = {
  login: (username: string, password: string, provider?: string) =>
    request<AuthStatus>('POST', '/api/auth/login', { username, password, provider }).then(restart),
  // Signed in at an identity provider: signed out there too, which sends
  // the browser back to the dashboard
  // The server closes this page's connection as it signs out, which would
  // reload the page (checkSession) over the way to the provider's logout
  logout: () => {
    leaving = true;
    return request<{ redirect?: string } | undefined>('POST', '/api/auth/logout').then(
      (answer) => {
        if (answer?.redirect) {
          location.assign(answer.redirect);
        } else {
          location.reload();
        }
      },
      () => location.reload(),
    );
  },
  changePassword: (current: string, password: string) =>
    request<void>('POST', '/api/auth/password', { current, password }),
  listUsers: () => request<UserInfo[]>('GET', '/api/auth/users'),
  addUser: (user: { username: string; displayName: string; role: Role; password: string }) =>
    request<UserInfo>('POST', '/api/auth/users', user),
  updateUser: (
    username: string,
    changes: { displayName?: string; role?: Role; password?: string; disabled?: boolean },
  ) => request<UserInfo>('PATCH', `/api/auth/users/${encodeURIComponent(username)}`, changes),
  removeUser: (username: string) => request<void>('DELETE', `/api/auth/users/${encodeURIComponent(username)}`),
  // The access tokens this server gave hubs
  listTokens: () => request<TokenInfo[]>('GET', '/api/auth/tokens'),
  addToken: (name: string, role: Role) => request<NewToken>('POST', '/api/auth/tokens', { name, role }),
  removeToken: (id: string) => request<void>('DELETE', `/api/auth/tokens/${encodeURIComponent(id)}`),
};

let checking = false;

// The connection dropped or a request was refused: if the session ended (or
// the role changed), the page starts again
export async function checkSession(): Promise<void> {
  if (!status?.enabled || checking || leaving) {
    return;
  }
  checking = true;
  try {
    const now = await request<AuthStatus>('GET', '/api/auth/session');
    if (!now.user || now.user.role !== status.user?.role || now.user.username !== status.user.username) {
      restart();
    }
  } catch {
    // The robot is unreachable: the connection retries
  } finally {
    checking = false;
  }
}

// A password made for someone else, to give them: 16 characters of 64, 96
// bits (64 divides 256: each as likely)
export function makePassword(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
}

// Why the identity provider's sign-in failed: the server sends the page back
// with ?signin-error=, taken off the address at once
export function takeSignInError(): string | null {
  const url = new URL(location.href);
  const error = url.searchParams.get('signin-error');
  if (error !== null) {
    url.searchParams.delete('signin-error');
    history.replaceState(null, '', url);
  }
  return error;
}
