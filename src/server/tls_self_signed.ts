// The certificate `tassello --tls` signs for itself

import {
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  randomBytes,
  sign,
  X509Certificate,
  type KeyObject,
} from 'node:crypto';
import { chmod, mkdir, readFile } from 'node:fs/promises';
import os, { type NetworkInterfaceInfo } from 'node:os';
import path from 'node:path';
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
import { writePrivateFile } from './util.ts';

export interface CertificateNames {
  dns: string[];
  ips: string[];
}

const DAY = 86_400_000;
// Apple refuses a server certificate whose whole validity, first day to last, is longer
const VALID_DAYS = 825;
// A kept certificate with less time left than this is made anew
const RENEW_DAYS = 30;
// No clock is right before this day: moved forward at each release. A board with
// no clock battery starts in the past: a certificate dated then would have expired
// once the clock is set, and its successor would not be the one hubs and phones pinned
export const EARLIEST = new Date('2026-12-26T00:00:00Z');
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

export interface OwnCertificate {
  cert: string;
  key: string;
  fingerprint: string;
  // 'first': there was no key. 'renewed': a new certificate for the kept key.
  // 'new-key': the key there was could not be used.
  made: 'kept' | 'first' | 'renewed' | 'new-key';
}

// Undefined only if there is no such file: one that cannot be read is an error
async function readIfThere(file: string): Promise<string | undefined> {
  try {
    return await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw e;
  }
}

// The P-256 private key in the PEM, if it is one
function usableKey(pem: string): KeyObject | undefined {
  try {
    const key = createPrivateKey(pem);
    // Only an EC key has a named curve
    return key.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? key : undefined;
  } catch {
    return undefined;
  }
}

// The certificate in the PEM, if it is the key's and has long enough left.
// Its names and its first day do not matter: a robot's addresses and clock change.
function reusable(pem: string, key: KeyObject, now: Date): X509Certificate | undefined {
  try {
    const certificate = new X509Certificate(pem);
    const left = Date.parse(certificate.validTo) - now.getTime();
    return certificate.checkPrivateKey(key) && left >= RENEW_DAYS * DAY ? certificate : undefined;
  } catch {
    return undefined;
  }
}

// The key and certificate kept in dir, made or renewed as needed. The key stays
// for as long as it is usable, so whoever trusts it need not do so again.
export async function ownCertificate(
  dir: string,
  {
    now = new Date(),
    hostname = os.hostname(),
    interfaces = os.networkInterfaces(),
  }: {
    now?: Date;
    hostname?: string;
    interfaces?: NodeJS.Dict<NetworkInterfaceInfo[]>;
  } = {},
): Promise<OwnCertificate> {
  const today = now < EARLIEST ? EARLIEST : now;
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');

  let made: OwnCertificate['made'] = 'renewed';
  let keyPem = await readIfThere(keyFile);
  let key = keyPem === undefined ? undefined : usableKey(keyPem);
  if (keyPem === undefined || !key) {
    made = keyPem === undefined ? 'first' : 'new-key';
    key = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
    keyPem = key.export({ type: 'pkcs8', format: 'pem' }).toString();
    await writePrivateFile(keyFile, keyPem);
  } else {
    const cert = await readIfThere(certFile);
    const kept = cert === undefined ? undefined : reusable(cert, key, today);
    if (cert !== undefined && kept) {
      return { cert, key: keyPem, fingerprint: kept.fingerprint256, made: 'kept' };
    }
  }

  const cert = makeCertificate(key, certificateNames(hostname, interfaces), today);
  await writePrivateFile(certFile, cert);
  return { cert, key: keyPem, fingerprint: new X509Certificate(cert).fingerprint256, made };
}
