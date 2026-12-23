// What the app for phones and a robot's Tassello agree on: all of it, so that
// an app reaches robots of other versions of Tassello than the one it was made
// with. The rest (the widgets, the WebSocket's protocol) the robot gives the
// app, as it gives browsers the page.
//
//   _tassello._tcp      the robot's announcement on its network (mDNS,
//                       src/server/announce.ts), with ANNOUNCED_KEYS
//   GET /api/identity   RobotIdentity, without signing in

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
