// Static 8x8 Bayer field: transparent brand-colour pixels, no runtime canvas or GPU work.
import { writeFileSync } from 'node:fs';
import { Buffer } from 'node:buffer';
import { deflateSync } from 'node:zlib';
let bayer = [[0]];
while (bayer.length < 8) {
  const n = bayer.length;
  bayer = Array.from({ length: n * 2 }, (_, y) =>
    Array.from(
      { length: n * 2 },
      (_, x) =>
        4 * bayer[y % n][x % n] +
        [
          [0, 2],
          [3, 1],
        ][Math.floor(y / n)][Math.floor(x / n)],
    ),
  );
}
const width = 1280,
  height = 960;
const raw = Buffer.alloc((width * 4 + 1) * height);
const glow = (x, y, cx, cy, sx, sy) => Math.exp(-(((x - cx) / sx) ** 2 + ((y - cy) / sy) ** 2) * 2);
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const u = x / width,
      v = y / height;
    const blue = 0.6 * glow(u, v, 0.04, 0.88, 0.6, 0.6);
    const coral = 0.52 * glow(u, v, 0.94, 0.12, 0.62, 0.5);
    // Fade the density to zero on every edge, so the bitmap never reads as a rectangle.
    const edge = Math.max(0, Math.min(1, Math.min(u, 1 - u, v, 1 - v) / 0.16));
    const fade = edge * edge * (3 - 2 * edge);
    const density = Math.max(blue, coral) * fade;
    if (density < (bayer[y % 8][x % 8] + 0.5) / 64) continue;
    const i = y * (width * 4 + 1) + 1 + x * 4;
    const rgb = blue >= coral ? [53, 81, 111] : [240, 75, 45];
    raw.set([...rgb, 22], i);
  }
}
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const tag = Buffer.from(type);
  const out = Buffer.alloc(data.length + 12);
  out.writeUInt32BE(data.length);
  tag.copy(out, 4);
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([tag, data])), out.length - 4);
  return out;
}
const header = Buffer.alloc(13);
header.writeUInt32BE(width, 0);
header.writeUInt32BE(height, 4);
header[8] = 8;
header[9] = 6;
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', header),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
writeFileSync(new URL('../public/images/dither-field.png', import.meta.url), png);
console.log('Static Bayer texture:', png.length, 'bytes');
