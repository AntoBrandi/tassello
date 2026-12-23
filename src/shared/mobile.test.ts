import assert from 'node:assert/strict';
import { test } from 'node:test';

import { qrCode } from '../client/widgets/networking/qr.ts';
import { MAX_LINK_BYTES, MODULE_MARK, moduleProblem, parseRobotLink, robotLink, type RobotLink } from './mobile.ts';

const ROBOT: RobotLink = {
  contract: 1,
  id: 'AbCdEfGhIjKlMnOpQrStU_',
  name: 'Warehouse 1',
  addresses: ['192.168.1.40:8080', 'https://robot.example.com', '[fd00::5]:8080'],
  fingerprint: 'f'.repeat(43),
  code: 'c'.repeat(22),
};

test('what the code a phone scans says is read back', () => {
  assert.deepEqual(parseRobotLink(robotLink(ROBOT)), ROBOT);
  const open = { ...ROBOT, fingerprint: null, code: null };
  assert.deepEqual(parseRobotLink(robotLink(open)), open);
});

test('it fits a QR code, whatever the name and the addresses', () => {
  const addresses = Array.from({ length: 30 }, (_, i) => `https://robot-${i}.warehouse.example.com:8443`);
  const link = robotLink({ ...ROBOT, name: '仓库机器人'.repeat(4), addresses });
  assert.ok(link.length <= MAX_LINK_BYTES);
  assert.ok(qrCode(link));
  const read = parseRobotLink(link);
  // Cut between characters, the likeliest addresses kept
  assert.ok(read && read.name.length > 0 && '仓库机器人'.repeat(4).startsWith(read.name));
  assert.deepEqual(read.addresses, addresses.slice(0, read.addresses.length));
  assert.ok(read.addresses.length >= 2);
});

test('anything else is not a robot’s', () => {
  for (const text of [
    '',
    'https://example.com',
    'WIFI:S:robot;;',
    'tassello://robot?',
    robotLink({ ...ROBOT, id: 'short' }),
    robotLink({ ...ROBOT, addresses: [] }),
    robotLink({ ...ROBOT, addresses: ['javascript:alert(1)', 'a b'] }),
    'tassello://robot?v=1&i=AbCdEfGhIjKlMnOpQrStU_&n=%E0%A4%A&a=robot',
  ]) {
    assert.equal(parseRobotLink(text), null, text);
  }
});

test('a module for phones says it was built for them', () => {
  assert.equal(moduleProblem(`${MODULE_MARK}\nexports.default = 1;`), null);
  assert.match(moduleProblem('exports.default = 1;') ?? '', /not built with tasselloMobile/);
  assert.match(moduleProblem(`exports.default = 1; ${MODULE_MARK}`) ?? '', /not built with tasselloMobile/);
  assert.match(moduleProblem('/* tassello-mobile 2 */') ?? '', /newer version of the app/);
});
