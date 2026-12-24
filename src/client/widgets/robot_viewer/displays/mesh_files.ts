// Mesh files read and measured in short turns, so that a large one holds up
// neither the view nor what else is on the panel, a joystick for one: a phone's
// engine takes a second for what a page's does in a few milliseconds.

import { Box3, BufferAttribute, BufferGeometry, Sphere, Vector3 } from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

// Below the 50 ms between two commands of a joystick. A phone gives one turn a
// frame: much shorter ones would leave a large mesh waiting for its frames.
const TURN_MS = 24;
// Faces, or vertices, between two looks at the clock
const STEP = 1024;

const HEADER_BYTES = 84;
const FACE_BYTES = 50;

// Work that yields where it may be interrupted
export async function inTurns<T>(work: Generator<void, T>): Promise<T> {
  for (;;) {
    const end = performance.now() + TURN_MS;
    do {
      const { done, value } = work.next();
      if (done) {
        return value;
      }
    } while (performance.now() < end);
    await new Promise((resolve) => setTimeout(resolve));
  }
}

// As three.js's STLLoader reads it, which reads the text ones, and those with
// colours
export function* readStl(data: ArrayBuffer): Generator<void, BufferGeometry> {
  const faces = data.byteLength < HEADER_BYTES ? 0 : new DataView(data).getUint32(80, true);
  const plain = data.byteLength === HEADER_BYTES + faces * FACE_BYTES && !hasColours(data);
  const geometry = plain ? yield* readBinary(data, faces) : new STLLoader().parse(data);
  yield* measure(geometry);
  return geometry;
}

function hasColours(data: ArrayBuffer): boolean {
  return String.fromCharCode(...new Uint8Array(data, 0, 80)).includes('COLOR=');
}

function* readBinary(data: ArrayBuffer, faces: number): Generator<void, BufferGeometry> {
  // A face is 12 floats and 2 bytes: every other one starts between two floats,
  // and is read from a copy 2 bytes on. A DataView would do, several times slower.
  const even = new Float32Array(data, 0, data.byteLength >> 2);
  const odd = new Float32Array(data.slice(2), 0, (data.byteLength - 2) >> 2);
  const vertices = new Float32Array(faces * 9);
  const normals = new Float32Array(faces * 9);
  for (let face = 0, to = 0; face < faces; face++) {
    if (face % STEP === STEP - 1) {
      yield;
    }
    const from = face % 2 === 0 ? even : odd;
    let at = (HEADER_BYTES + face * FACE_BYTES) >> 2;
    const x = from[at++];
    const y = from[at++];
    const z = from[at++];
    for (const end = to + 9; to < end; to += 3) {
      vertices[to] = from[at++];
      vertices[to + 1] = from[at++];
      vertices[to + 2] = from[at++];
      normals[to] = x;
      normals[to + 1] = y;
      normals[to + 2] = z;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(vertices, 3));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  return geometry;
}

// Its bounding box and sphere, which three.js asks for once it is shown, and
// works out vertex by vertex through several calls each. Left to it if its
// positions are not plain numbers.
export function* measure(geometry: BufferGeometry): Generator<void, void> {
  const position = geometry.getAttribute('position');
  if (!(position instanceof BufferAttribute) || !(position.array instanceof Float32Array) || position.itemSize !== 3) {
    return;
  }
  const { array } = position;
  if (array.length === 0 || geometry.morphAttributes.position) {
    return;
  }
  let [minX, minY, minZ] = array;
  let [maxX, maxY, maxZ] = array;
  for (let i = 0; i < array.length; i += 3) {
    if (i % (STEP * 3) === 0) {
      yield;
    }
    const x = array[i];
    const y = array[i + 1];
    const z = array[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const box = new Box3(new Vector3(minX, minY, minZ), new Vector3(maxX, maxY, maxZ));
  const center = box.getCenter(new Vector3());
  const { x: cx, y: cy, z: cz } = center;
  let farthest = 0;
  // Of all: not a number if one of them is not, which no comparison tells
  let sum = 0;
  for (let i = 0; i < array.length; i += 3) {
    if (i % (STEP * 3) === 0) {
      yield;
    }
    const x = array[i] - cx;
    const y = array[i + 1] - cy;
    const z = array[i + 2] - cz;
    const distance = x * x + y * y + z * z;
    if (distance > farthest) farthest = distance;
    sum += distance;
  }
  // Else three.js says what is wrong with it
  if (Number.isFinite(sum)) {
    geometry.boundingBox = box;
    geometry.boundingSphere = new Sphere(center, Math.sqrt(farthest));
  }
}
