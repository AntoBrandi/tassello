import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir, type NetworkInterfaceInfo } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { hasNeighbours, outwardInterfaces } from './network_interfaces.ts';

function info(address: string, internal = false): NetworkInterfaceInfo {
  const family = address.includes(':') ? 'IPv6' : 'IPv4';
  return { address, internal, family, netmask: '', mac: '', cidr: null, scopeid: 0 } as NetworkInterfaceInfo;
}

const INTERFACES = {
  lo: [info('127.0.0.1', true), info('::1', true)],
  wlan0: [info('fd00::5'), info('fe80::1'), info('192.168.1.40')],
  eth0: [info('169.254.3.4'), info('fe80::2')],
  docker0: [info('172.17.0.1')],
  'br-53a3b3700db4': [info('172.19.0.1')],
  veth12ab: [info('10.1.1.1')],
  // A robot's own bridge, of its Ethernet ports
  br0: [info('10.0.0.2')],
  wg0: [info('100.64.1.2')],
};

test('the robot’s networks: neither the computer’s own, nor its containers’', () => {
  assert.deepEqual(outwardInterfaces(undefined, INTERFACES), [
    { name: 'br0', addresses: ['10.0.0.2'] },
    { name: 'wg0', addresses: ['100.64.1.2'] },
    { name: 'wlan0', addresses: ['192.168.1.40', 'fd00::5'] },
  ]);
  assert.equal(outwardInterfaces('0.0.0.0', INTERFACES).length, 3);
});

test('a server listening on one address is reached there only', () => {
  assert.deepEqual(outwardInterfaces('10.0.0.2', INTERFACES), [{ name: 'br0', addresses: ['10.0.0.2'] }]);
  assert.deepEqual(outwardInterfaces('127.0.0.1', INTERFACES), []);
});

test('phones hear announcements on Ethernet and Wi-Fi, not on a VPN', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'tassello-flags-'));
  try {
    for (const [name, flags, heard] of [
      ['wlan0', '0x1003', true],
      // OpenVPN's: multicast, but point to point
      ['tun0', '0x10d1', false],
      ['wg0', '0x91', false],
    ] as const) {
      await writeFile(path.join(dir, name), `${flags}\n`);
      assert.equal(hasNeighbours(name, path.join(dir, name)), heard, name);
    }
    assert.equal(hasNeighbours('gone0', path.join(dir, 'gone0')), true);
  } finally {
    await rm(dir, { recursive: true });
  }
});
