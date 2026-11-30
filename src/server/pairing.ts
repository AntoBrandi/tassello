// Adding a robot to a hub: its certificate checked (pinned if no authority
// vouches for it, once its fingerprint is confirmed), the Tassello it runs
// checked, and an access token got from it: given (a fleet's, made with
// tassello tokens add), or made by signing in on it as one of its
// administrators, whose password the hub does not keep.

import type { AuthStatus, Role } from '../shared/auth.ts';
import { slugify } from '../shared/panel.ts';
import { PROTOCOL_VERSION, type ServerInfo } from '../shared/protocol.ts';
import { HttpError } from './panels.ts';
import { agentFor, actingHeaders, probeCertificate, responseError, robotRequest, type RobotTarget } from './robot_link.ts';
import { checkRobotUrl } from './robots.ts';

// The robot's certificate is not one an authority vouches for: its
// fingerprint, to confirm (and pin)
export class UntrustedCertificate extends Error {
  readonly fingerprint: string;

  constructor(fingerprint: string) {
    super('No authority vouches for the robot’s certificate: check its fingerprint, then confirm it');
    this.fingerprint = fingerprint;
  }
}

export interface PairOptions {
  url: string;
  // The robot's certificate's, as confirmed
  fingerprint?: string | null;
  // A token the robot gave, or an administrator of the robot to make one
  token?: string;
  login?: { username: string; password: string };
  // This hub's name, which the token is named after
  hubName: string;
  // The token's, made: an administrator's, for the buttons to run commands
  role?: Role;
}

export interface Paired {
  url: string;
  token: string;
  fingerprint: string | null;
  info: ServerInfo;
}

function checkInfo(info: unknown): ServerInfo {
  const value = info as Partial<ServerInfo> | null;
  if (!value || typeof value.protocol !== 'number') {
    throw new HttpError(400, 'The robot does not say which Tassello it runs: upgrade it');
  }
  if (value.protocol !== PROTOCOL_VERSION) {
    throw new HttpError(
      400,
      `The robot runs Tassello ${value.version ?? '?'} (protocol ${value.protocol}), this hub protocol ${PROTOCOL_VERSION}: upgrade them to the same`,
    );
  }
  return value as ServerInfo;
}

async function info(robot: RobotTarget, headers: Record<string, string>): Promise<ServerInfo> {
  const answer = await robotRequest(robot, 'GET', '/api/info', { headers });
  if (answer.status === 404) {
    throw new HttpError(400, 'The robot runs an older Tassello, which hubs do not reach: upgrade it');
  }
  if (answer.status === 401) {
    throw new HttpError(400, 'The robot refused this token');
  }
  if (answer.status !== 200) {
    throw new HttpError(502, `The robot answered: ${responseError(answer)}`);
  }
  return checkInfo(answer.body);
}

export async function pairRobot(options: PairOptions): Promise<Paired> {
  const url = checkRobotUrl(options.url);
  let fingerprint: string | null = null;
  if (new URL(url).protocol === 'https:') {
    const probe = await probeCertificate(url).catch((e: unknown) => {
      throw new HttpError(502, `Could not reach the robot: ${(e as Error).message}`);
    });
    if (!probe.trusted) {
      if (options.fingerprint !== probe.fingerprint) {
        throw new UntrustedCertificate(probe.fingerprint);
      }
      fingerprint = probe.fingerprint;
    }
  }
  const agent = agentFor(url, fingerprint);
  const robot: RobotTarget = { url, agent };
  try {
    if (options.token !== undefined) {
      const token = options.token.trim();
      return { url, token, fingerprint, info: await info(robot, actingHeaders(token, null)) };
    }
    if (!options.login) {
      throw new HttpError(400, 'A token of the robot, or a robot administrator’s username and password');
    }
    const cookie = await signIn(robot, options.login);
    const headers: Record<string, string> = cookie ? { Cookie: cookie } : {};
    const found = await info(robot, headers);
    const token = await makeToken(robot, headers, `hub-${slugify(options.hubName)}`.slice(0, 60), options.role ?? 'admin');
    if (cookie) {
      await robotRequest(robot, 'POST', '/api/auth/logout', { headers }).catch(() => {});
    }
    return { url, token, fingerprint, info: found };
  } finally {
    agent.destroy();
  }
}

// The session's cookie; null if the robot has no sign-in (--no-auth)
async function signIn(robot: RobotTarget, login: { username: string; password: string }): Promise<string | null> {
  const answer = await robotRequest(robot, 'POST', '/api/auth/login', { body: login });
  if (answer.status === 404) {
    return null;
  }
  if (answer.status === 401) {
    throw new HttpError(400, 'Wrong username or password, on the robot');
  }
  if (answer.status !== 200) {
    throw new HttpError(answer.status === 429 ? 429 : 502, `The robot answered: ${responseError(answer)}`);
  }
  const status = answer.body as Partial<AuthStatus>;
  if (status.mustChangePassword) {
    throw new HttpError(400, 'That robot user must first choose a new password: sign in on the robot’s own page');
  }
  if (status.user?.role !== 'admin') {
    throw new HttpError(400, 'Only an administrator of the robot can add it to a hub');
  }
  const set = answer.headers['set-cookie'];
  const cookie = (Array.isArray(set) ? set : set ? [set] : []).map((line) => line.split(';')[0]).find((part) => part.includes('='));
  if (!cookie) {
    throw new HttpError(502, 'The robot gave no session');
  }
  return cookie;
}

async function makeToken(robot: RobotTarget, headers: Record<string, string>, base: string, role: Role): Promise<string> {
  for (let n = 1; n <= 50; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    const answer = await robotRequest(robot, 'POST', '/api/auth/tokens', { headers, body: { name, role } });
    if (answer.status === 201) {
      return (answer.body as { token: string }).token;
    }
    if (answer.status !== 409) {
      throw new HttpError(answer.status === 403 ? 400 : 502, `The robot answered: ${responseError(answer)}`);
    }
  }
  throw new HttpError(409, `The robot has too many tokens named ${base}`);
}

// The hub forgets the robot: so does the robot its token (if reached)
export async function forgetToken(robot: RobotTarget, token: string): Promise<void> {
  await robotRequest(robot, 'DELETE', '/api/auth/tokens/self', { headers: actingHeaders(token, null) });
}
