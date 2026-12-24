import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bitString, boolean, explicit, implicit, integer, octetString, oid, sequence, set, time, utf8 } from './der.ts';

const hex = (bytes: Buffer) => bytes.toString('hex');

test('integer strips leading zeros and keeps the number positive', () => {
  assert.equal(hex(integer(Buffer.from([0x80]))), '02020080');
  assert.equal(hex(integer(Buffer.from([0, 0, 5]))), '020105');
  assert.equal(hex(integer(2)), '020102');
  assert.equal(hex(integer(0)), '020100');
  assert.equal(hex(integer(256)), '02020100');
});

test('oid encodes an object identifier', () => {
  assert.equal(hex(oid('1.2.840.10045.4.3.2')), '06082a8648ce3d040302');
});

test('lengths of 128 and more use the long form', () => {
  assert.equal(hex(sequence(octetString(Buffer.alloc(200))).subarray(0, 6)), '3081cb0481c8');
  assert.equal(hex(octetString(Buffer.alloc(300)).subarray(0, 4)), '0482012c');
});

test('time is UTCTime up to 2049 and GeneralizedTime from 2050', () => {
  const ascii = (bytes: Buffer) => bytes.subarray(2).toString('ascii');
  const utc = time(new Date('2026-12-24T00:00:00Z'));
  assert.equal(hex(utc.subarray(0, 2)), '170d');
  assert.equal(ascii(utc), '261224000000Z');
  const general = time(new Date('2050-01-01T00:00:00Z'));
  assert.equal(hex(general.subarray(0, 2)), '180f');
  assert.equal(ascii(general), '20500101000000Z');
});

test('the other types carry their tags', () => {
  assert.equal(hex(set(integer(2))), '3103020102');
  assert.equal(hex(utf8('é')), '0c02c3a9');
  assert.equal(hex(bitString(Buffer.from([0x80]))), '03020080');
  assert.equal(hex(boolean(true)), '0101ff');
  assert.equal(hex(boolean(false)), '010100');
  assert.equal(hex(explicit(3, Buffer.from([5]))), 'a30105');
  assert.equal(hex(implicit(2, Buffer.from('a'))), '820161');
});
