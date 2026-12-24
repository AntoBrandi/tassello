// The certificate `tassello --tls` signs for itself

import { createPublicKey, randomBytes, sign, type KeyObject } from 'node:crypto';
import type { NetworkInterfaceInfo } from 'node:os';
import {
  bitString,
  boolean,
  explicit,
  implicit,
  integer,
  octetString,
  oid,
  sequence,
  set,
  time,
  utf8,
} from './der.ts';

export interface CertificateNames {
  dns: string[];
  ips: string[];
}

const DAY = 86_400_000;
// Apple refuses a server certificate whose whole validity, first day to last, is longer
const VALID_DAYS = 825;
// A BIT STRING of digitalSignature alone: its one bit, then 7 unused ones, as strict DER wants
const DIGITAL_SIGNATURE = Buffer.from([0x03, 0x02, 0x07, 0x80]);

// 169.254/16 and fe80::/10, which only reach the same link
const LINK_LOCAL = /^(169\.254\.|fe[89ab][0-9a-f]:)/i;

export function certificateNames(
  hostname: string,
  interfaces: NodeJS.Dict<NetworkInterfaceInfo[]>,
): CertificateNames {
  const mdns = hostname.toLowerCase().endsWith('.local') ? [] : [`${hostname}.local`];
  const dns = new Map<string, string>();
  for (const name of [hostname, ...mdns, 'localhost']) {
    if (!dns.has(name.toLowerCase())) {
      dns.set(name.toLowerCase(), name);
    }
  }
  const reachable = Object.values(interfaces)
    .flatMap((addresses) => addresses ?? [])
    .filter(({ address, internal }) => !internal && !LINK_LOCAL.test(address))
    .map(({ address }) => address);
  return { dns: [...dns.values()], ips: [...new Set([...reachable, '127.0.0.1', '::1'])] };
}

function ipv4Bytes(ip: string): number[] {
  return ip.split('.').map(Number);
}

// The bytes of the groups on one side of a `::`, the last of which may be an IPv4 address
function groupBytes(groups: string): number[] {
  if (!groups) {
    return [];
  }
  return groups.split(':').flatMap((group) => {
    if (group.includes('.')) {
      return ipv4Bytes(group);
    }
    const value = parseInt(group, 16);
    return [value >> 8, value & 0xff];
  });
}

export function ipBytes(ip: string): Buffer {
  if (!ip.includes(':')) {
    return Buffer.from(ipv4Bytes(ip));
  }
  const [head, tail] = ip.split('::');
  const start = groupBytes(head);
  if (tail === undefined) {
    return Buffer.from(start);
  }
  const end = groupBytes(tail);
  const zeros = new Array<number>(16 - start.length - end.length).fill(0);
  return Buffer.from([...start, ...zeros, ...end]);
}

function extension(id: string, value: Buffer, critical = false): Buffer {
  return sequence(oid(id), ...(critical ? [boolean(true)] : []), octetString(value));
}

// A PEM certificate for the key, signed by the key itself
export function makeCertificate(key: KeyObject, names: CertificateNames, now: Date): string {
  const serial = randomBytes(16);
  // Positive and never zero
  serial[0] = (serial[0] & 0x7f) | 0x01;
  const algorithm = sequence(oid('1.2.840.10045.4.3.2')); // ecdsa-with-SHA256
  const name = sequence(set(sequence(oid('2.5.4.3'), utf8(names.dns[0]))));
  // A day early, for a client whose clock is behind
  const from = new Date(now.getTime() - DAY);
  const to = new Date(from.getTime() + VALID_DAYS * DAY);

  const alternativeNames = sequence(
    ...names.dns.map((dns) => implicit(2, Buffer.from(dns, 'ascii'))),
    ...names.ips.map((ip) => implicit(7, ipBytes(ip))),
  );
  const extensions = sequence(
    extension('2.5.29.19', sequence(), true), // basicConstraints: not a CA
    extension('2.5.29.15', DIGITAL_SIGNATURE, true), // keyUsage
    extension('2.5.29.37', sequence(oid('1.3.6.1.5.5.7.3.1'))), // extKeyUsage: serverAuth
    extension('2.5.29.17', alternativeNames), // subjectAltName
  );

  const tbs = sequence(
    explicit(0, integer(2)), // version 3
    integer(serial),
    algorithm,
    name, // issuer
    sequence(time(from), time(to)),
    name, // subject
    createPublicKey(key).export({ type: 'spki', format: 'der' }),
    explicit(3, extensions),
  );
  const certificate = sequence(tbs, algorithm, bitString(sign('sha256', tbs, key)));

  const lines = certificate.toString('base64').match(/.{1,64}/g)!;
  return `-----BEGIN CERTIFICATE-----\n${lines.join('\n')}\n-----END CERTIFICATE-----\n`;
}
