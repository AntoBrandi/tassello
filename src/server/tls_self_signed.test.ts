import assert from 'node:assert/strict';
import { generateKeyPairSync, X509Certificate } from 'node:crypto';
import type { NetworkInterfaceInfo } from 'node:os';
import { test } from 'node:test';
import { certificateNames, ipBytes, makeCertificate } from './tls_self_signed.ts';

function address(family: 'IPv4' | 'IPv6', ip: string, internal = false): NetworkInterfaceInfo {
  const common = { address: ip, netmask: '', mac: '00:00:00:00:00:00', internal, cidr: null };
  return family === 'IPv4' ? { ...common, family } : { ...common, family, scopeid: 0 };
}

test('The certificate names the host and the addresses others reach it at', () => {
  const names = certificateNames('robot1', {
    eth0: [address('IPv4', '192.168.1.20'), address('IPv6', 'fe80::1'), address('IPv6', 'fd00::5')],
    lo: [address('IPv4', '127.0.0.1', true)],
    usb: [address('IPv4', '169.254.3.4')],
  });
  assert.deepEqual(names, {
    dns: ['robot1', 'robot1.local', 'localhost'],
    ips: ['192.168.1.20', 'fd00::5', '127.0.0.1', '::1'],
  });
});

test('A .local host name is not given a second .local', () => {
  assert.deepEqual(certificateNames('Robot.LOCAL', {}).dns, ['Robot.LOCAL', 'localhost']);
});

test('A name is listed once, whatever its case', () => {
  assert.deepEqual(certificateNames('localhost', {}).dns, ['localhost', 'localhost.local']);
});

test('An address is written as its 4 or 16 bytes', () => {
  assert.equal(ipBytes('10.0.0.1').toString('hex'), '0a000001');
  assert.equal(ipBytes('::1').toString('hex'), `${'00'.repeat(15)}01`);
  assert.equal(ipBytes('::').toString('hex'), '00'.repeat(16));
  assert.equal(ipBytes('fd00::5').toString('hex'), `fd00${'00'.repeat(12)}0005`);
  assert.equal(ipBytes('fd00::').toString('hex'), `fd00${'00'.repeat(14)}`);
  assert.equal(ipBytes('::ffff:10.0.0.1').toString('hex'), `${'00'.repeat(10)}ffff0a000001`);
  assert.equal(
    ipBytes('2001:db8:1:2:3:4:5:6').toString('hex'),
    '20010db8000100020003000400050006',
  );
});

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const now = new Date('2026-12-24T12:00:00Z');
const names = {
  dns: ['robot1', 'robot1.local', 'localhost'],
  ips: ['192.168.1.20', '::1'],
};

test('A certificate is a self-signed server certificate for those names', () => {
  const certificate = new X509Certificate(makeCertificate(privateKey, names, now));

  assert.equal(certificate.subject, 'CN=robot1');
  assert.equal(certificate.issuer, 'CN=robot1');
  assert.equal(
    certificate.subjectAltName,
    'DNS:robot1, DNS:robot1.local, DNS:localhost, ' +
      'IP Address:192.168.1.20, IP Address:0:0:0:0:0:0:0:1',
  );
  assert.deepEqual(new Date(certificate.validFrom), new Date('2026-12-23T12:00:00Z'));
  // 825 days from the first to the last, so 824 from now
  assert.deepEqual(new Date(certificate.validTo), new Date(now.getTime() + 824 * 86_400_000));
  assert.equal(
    Date.parse(certificate.validTo) - Date.parse(certificate.validFrom),
    825 * 86_400_000,
  );
  assert.equal(certificate.ca, false);
  // Node calls the extended key usage keyUsage
  assert.deepEqual(certificate.keyUsage, ['1.3.6.1.5.5.7.3.1']);
  assert.equal(certificate.checkPrivateKey(privateKey), true);
  assert.equal(certificate.verify(publicKey), true);
});

test('The key usage is a critical digitalSignature in strict DER', () => {
  const { raw } = new X509Certificate(makeCertificate(privateKey, names, now));
  const extension = Buffer.from('0603551d0f0101ff040403020780', 'hex');
  assert.equal(raw.includes(extension), true);
});

test('Each certificate has its own serial number', () => {
  const serial = () =>
    new X509Certificate(makeCertificate(privateKey, names, now)).serialNumber;
  assert.notEqual(serial(), serial());
});
