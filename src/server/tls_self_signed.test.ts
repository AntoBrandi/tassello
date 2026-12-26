import assert from 'node:assert/strict';
import { createPrivateKey, generateKeyPairSync, X509Certificate } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir, type NetworkInterfaceInfo } from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { certificateNames, EARLIEST, ipBytes, makeCertificate, ownCertificate } from './tls_self_signed.ts';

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

// A folder for ownCertificate to make, gone after the test
async function newFolder(t: TestContext) {
  const temporary = await mkdtemp(path.join(tmpdir(), 'tassello-tls-'));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const dir = path.join(temporary, 'tls');
  return { dir, certFile: path.join(dir, 'cert.pem'), keyFile: path.join(dir, 'key.pem') };
}

const host = { now, hostname: 'robot1', interfaces: {} };

function daysLater(days: number): Date {
  return new Date(now.getTime() + days * 86_400_000);
}

test('The first call makes a key and a certificate only the owner reads', async (t) => {
  const { dir, certFile, keyFile } = await newFolder(t);

  const own = await ownCertificate(dir, host);

  assert.equal(own.made, 'first');
  assert.equal(own.cert, await readFile(certFile, 'utf8'));
  assert.equal(own.key, await readFile(keyFile, 'utf8'));
  assert.match(own.key, /^-----BEGIN PRIVATE KEY-----\n/);
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(certFile)).mode & 0o777, 0o600);
  assert.equal((await stat(keyFile)).mode & 0o777, 0o600);
  assert.equal(own.fingerprint, new X509Certificate(own.cert).fingerprint256);
});

test('The certificate is kept when the host name and addresses change', async (t) => {
  const { dir, certFile } = await newFolder(t);
  const first = await ownCertificate(dir, host);

  const second = await ownCertificate(dir, {
    now,
    hostname: 'robot2',
    interfaces: { eth0: [address('IPv4', '10.0.0.7')] },
  });

  assert.equal(second.made, 'kept');
  assert.equal(second.fingerprint, first.fingerprint);
  assert.equal(second.key, first.key);
  assert.equal(await readFile(certFile, 'utf8'), first.cert);
});

test('A certificate with fewer than 30 days left is renewed with the same key', async (t) => {
  const { dir, keyFile } = await newFolder(t);
  const first = await ownCertificate(dir, host);

  assert.equal((await ownCertificate(dir, { ...host, now: daysLater(790) })).made, 'kept');
  const renewed = await ownCertificate(dir, { ...host, now: daysLater(800) });

  assert.equal(renewed.made, 'renewed');
  assert.notEqual(renewed.fingerprint, first.fingerprint);
  assert.equal(await readFile(keyFile, 'utf8'), first.key);
});

test('A certificate is kept by a clock set before it is valid', async (t) => {
  const { dir } = await newFolder(t);
  await ownCertificate(dir, host);

  const earlier = await ownCertificate(dir, { ...host, now: daysLater(-5 * 365) });

  assert.equal(earlier.made, 'kept');
});

test('A first start with the clock in the past makes a certificate that lasts once it is set', async (t) => {
  for (const past of ['1970-01-01T00:01:00Z', '2023-06-01T00:00:00Z']) {
    const { dir } = await newFolder(t);
    const first = await ownCertificate(dir, { ...host, now: new Date(past) });
    const { validFrom, validTo } = new X509Certificate(first.cert);

    assert.equal(first.made, 'first');
    assert.equal(Date.parse(validFrom), EARLIEST.getTime() - 86_400_000);
    assert.equal(Date.parse(validTo) - Date.parse(validFrom), 825 * 86_400_000);
    const clockSet = await ownCertificate(dir, { ...host, now: new Date(EARLIEST.getTime() + 365 * 86_400_000) });
    assert.equal(clockSet.made, 'kept');
    assert.equal(clockSet.fingerprint, first.fingerprint);
  }
});

test('A missing or broken certificate is made again with the same key', async (t) => {
  const { dir, certFile, keyFile } = await newFolder(t);
  const first = await ownCertificate(dir, host);

  await rm(certFile);
  assert.equal((await ownCertificate(dir, host)).made, 'renewed');
  await writeFile(certFile, 'garbage');
  const again = await ownCertificate(dir, host);

  assert.equal(again.made, 'renewed');
  assert.equal(await readFile(certFile, 'utf8'), again.cert);
  assert.equal(await readFile(keyFile, 'utf8'), first.key);
});

test('A certificate made for another key is made again', async (t) => {
  const { dir, certFile } = await newFolder(t);
  const first = await ownCertificate(dir, host);
  await writeFile(certFile, makeCertificate(privateKey, names, now));

  const again = await ownCertificate(dir, host);

  assert.equal(again.made, 'renewed');
  assert.equal(again.key, first.key);
  assert.equal(new X509Certificate(again.cert).checkPrivateKey(createPrivateKey(again.key)), true);
});

test('A key that is not a P-256 key is replaced', async (t) => {
  const { dir, keyFile } = await newFolder(t);
  await ownCertificate(dir, host);
  const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  const unusable = ['garbage', rsa.export({ type: 'pkcs8', format: 'pem' }).toString()];

  for (const pem of unusable) {
    await writeFile(keyFile, pem);
    const own = await ownCertificate(dir, host);

    assert.equal(own.made, 'new-key');
    assert.equal(await readFile(keyFile, 'utf8'), own.key);
    const key = createPrivateKey(own.key);
    assert.equal(key.asymmetricKeyDetails?.namedCurve, 'prime256v1');
    assert.equal(new X509Certificate(own.cert).checkPrivateKey(key), true);
  }
});

test('A key that cannot be read is an error, not a key to replace', async (t) => {
  const { dir, keyFile } = await newFolder(t);
  await ownCertificate(dir, host);
  await rm(keyFile);
  await mkdir(keyFile);

  await assert.rejects(ownCertificate(dir, host), { code: 'EISDIR' });
});
