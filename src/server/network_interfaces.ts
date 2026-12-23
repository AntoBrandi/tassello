// The robot's networks as phones reach them: which interfaces it announces
// itself on (announce.ts), and its addresses there.

import { readFileSync } from 'node:fs';
import os from 'node:os';

type Interfaces = NodeJS.Dict<os.NetworkInterfaceInfo[]>;

// Containers' and virtual machines' own networks, inside the computer
const INSIDE = /^(?:docker|br-[0-9a-f]{12}$|veth|virbr|vnet|lxc|lxdbr|cni|flannel|cali|podman)/;
// <linux/if.h>
const IFF_POINTOPOINT = 0x10;
const IFF_MULTICAST = 0x1000;

// Whether phones may be on the interface's network, to hear an announcement:
// not on a VPN's, a link to its server (OpenVPN's tun says it carries
// multicast; WireGuard's does not)
export function hasNeighbours(name: string, flagsFile = `/sys/class/net/${name}/flags`): boolean {
  let flags: number;
  try {
    flags = Number(readFileSync(flagsFile, 'utf8').trim());
  } catch {
    // Not Linux, or gone since
    return true;
  }
  return (flags & IFF_MULTICAST) !== 0 && (flags & IFF_POINTOPOINT) === 0;
}

export interface ReachedInterface {
  name: string;
  // Its IPv4 ones first; no link-local ones
  addresses: string[];
}

// Those that lead out of the computer, by name; only: the address the server
// listens on, if not all of them
export function outwardInterfaces(only?: string, all: Interfaces = os.networkInterfaces()): ReachedInterface[] {
  const everywhere = only === undefined || only === '' || only === '0.0.0.0' || only === '::';
  return Object.entries(all)
    .flatMap(([name, infos]) => {
      const addresses = (infos ?? [])
        .filter((info) => !info.internal && !/^fe80:|^169\.254\./i.test(info.address))
        .filter((info) => everywhere || info.address === only)
        .sort((a, b) => Number(a.family === 'IPv6') - Number(b.family === 'IPv6'))
        .map((info) => info.address);
      return INSIDE.test(name) || addresses.length === 0 ? [] : [{ name, addresses }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}
