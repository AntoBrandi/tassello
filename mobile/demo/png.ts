// The pictures of the demo robot, as PNG files whose pixels are not compressed:
// they go no further than the phone's memory

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c;
});
const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
// Of a stored block of deflate
const MOST = 0xffff;

// Pixels of one byte each, of a palette (r, g, b of each colour), or of two,
// a grey and how opaque it is
export function png(width: number, height: number, pixels: Uint8Array, palette: Uint8Array | null): Uint8Array {
  const stride = width * (palette ? 1 : 2);
  const raw = (stride + 1) * height;
  const blocks = Math.ceil(raw / MOST);
  const packed = 2 + blocks * 5 + raw + 4;
  const file = new Uint8Array(8 + 25 + (palette ? 12 + palette.length : 0) + 12 + packed + 12);
  const view = new DataView(file.buffer);
  file.set(SIGNATURE);
  let at = 8;
  const chunk = (type: string, size: number, fill: (start: number) => void) => {
    view.setUint32(at, size);
    for (let i = 0; i < 4; i++) {
      file[at + 4 + i] = type.charCodeAt(i);
    }
    fill(at + 8);
    let crc = 0xffffffff;
    for (let i = at + 4, end = at + 8 + size; i < end; i++) {
      crc = CRC[(crc ^ file[i]) & 0xff] ^ (crc >>> 8);
    }
    view.setUint32(at + 8 + size, ~crc >>> 0);
    at += 12 + size;
  };
  chunk('IHDR', 13, (start) => {
    view.setUint32(start, width);
    view.setUint32(start + 4, height);
    file.set([8, palette ? 3 : 4, 0, 0, 0], start + 8);
  });
  if (palette) {
    chunk('PLTE', palette.length, (start) => file.set(palette, start));
  }
  chunk('IDAT', packed, (start) => {
    file.set([0x78, 0x01], start);
    let to = start + 2;
    // Each row after a byte, 0: as it is
    const rows = new Uint8Array(raw);
    for (let y = 0; y < height; y++) {
      rows.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
    }
    let a = 1;
    let b = 0;
    for (let i = 0; i < raw; ) {
      const size = Math.min(MOST, raw - i);
      file[to] = i + size === raw ? 1 : 0;
      view.setUint16(to + 1, size, true);
      view.setUint16(to + 3, ~size & 0xffff, true);
      file.set(rows.subarray(i, i + size), to + 5);
      to += 5 + size;
      for (const end = i + size; i < end; ) {
        // Adler-32, taken modulo before it overflows
        for (const stop = Math.min(end, i + 3800); i < stop; i++) {
          a += rows[i];
          b += a;
        }
        a %= 65521;
        b %= 65521;
      }
    }
    view.setUint32(to, ((b << 16) | a) >>> 0);
  });
  chunk('IEND', 0, () => {});
  return file;
}
