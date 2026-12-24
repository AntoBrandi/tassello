import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BufferAttribute, BufferGeometry } from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

import { inTurns, measure, readStl } from './mesh_files.ts';

// Of faces of any numbers, with the header given
function binary(faces: number, header = ''): ArrayBuffer {
  const data = new ArrayBuffer(84 + faces * 50);
  new Uint8Array(data).set(new TextEncoder().encode(header));
  const view = new DataView(data);
  view.setUint32(80, faces, true);
  for (let face = 0; face < faces; face++) {
    for (let i = 0; i < 12; i++) {
      view.setFloat32(84 + face * 50 + i * 4, Math.sin(face * 12 + i) * 3 + i, true);
    }
    view.setUint16(84 + face * 50 + 48, face, true);
  }
  return data;
}

function sameAsThree(geometry: BufferGeometry, data: ArrayBuffer): void {
  const expected = new STLLoader().parse(data);
  assert.deepEqual(Object.keys(geometry.attributes), Object.keys(expected.attributes));
  for (const name of Object.keys(expected.attributes)) {
    assert.deepEqual(geometry.getAttribute(name).array, expected.getAttribute(name).array, name);
  }
  expected.computeBoundingBox();
  expected.computeBoundingSphere();
  assert.deepEqual(geometry.boundingBox, expected.boundingBox);
  assert.ok(geometry.boundingSphere!.center.distanceTo(expected.boundingSphere!.center) < 1e-6);
  assert.ok(Math.abs(geometry.boundingSphere!.radius - expected.boundingSphere!.radius) < 1e-6);
}

test('a binary STL is read as three.js reads it', async () => {
  for (const faces of [1, 2, 3, 1023, 1024, 1025, 5000]) {
    const data = binary(faces);
    sameAsThree(await inTurns(readStl(data)), data);
  }
});

test('an STL with colours keeps them', async () => {
  const data = binary(10, 'made by COLOR=abcd');
  const geometry = await inTurns(readStl(data));
  assert.ok(geometry.getAttribute('color'));
  sameAsThree(geometry, data);
});

test('a text STL is read too', async () => {
  const facet = 'facet normal 0 0 1\nouter loop\nvertex 0 0 0\nvertex 1 0 0\nvertex 0 2 0\nendloop\nendfacet\n';
  const data = new TextEncoder().encode(`solid part\n${facet}${facet}endsolid part\n`).buffer as ArrayBuffer;
  sameAsThree(await inTurns(readStl(data)), data);
});

test('an STL without faces has nothing to measure', async () => {
  const geometry = await inTurns(readStl(binary(0)));
  assert.equal(geometry.getAttribute('position').count, 0);
  assert.equal(geometry.boundingBox, null);
});

test('positions that are not numbers are left to three.js', async () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, NaN, 1, 1]), 3));
  await inTurns(measure(geometry));
  assert.equal(geometry.boundingSphere, null);
});

test('long work lets the rest run in between', async () => {
  let others = 0;
  const other = setInterval(() => others++, 1);
  // Over once the rest has run three times, or given up on
  function* work(): Generator<void, string> {
    for (const end = performance.now() + 5000; performance.now() < end; ) {
      if (others >= 3) {
        return 'done';
      }
      yield;
    }
    return 'never let go';
  }
  assert.equal(await inTurns(work()), 'done');
  clearInterval(other);
});
