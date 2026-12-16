// Generates the PNG app icons in public/ (same drawing as public/icon.svg). Run: node scripts/make-icons.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
};

// Shapes in a 0..100 box, later ones on top: [x, y, w, h, colour]
const shapes = [
  [0, 0, 100, 100, [79, 70, 229]],
  [24, 24, 52, 52, [255, 255, 255]],
  [29, 29, 42, 42, [79, 70, 229]],
  [31, 31, 26, 12, [199, 210, 254]],
  [55, 52, 14, 17, [252, 217, 168]],
];

for (const size of [192, 512]) {
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = ((x + 0.5) / size) * 100;
      const py = ((y + 0.5) / size) * 100;
      let rgb = [0, 0, 0];
      for (const [sx, sy, sw, sh, c] of shapes) if (px >= sx && px < sx + sw && py >= sy && py < sy + sh) rgb = c;
      raw.set(rgb, y * (size * 3 + 1) + 1 + x * 3);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  writeFileSync(new URL(`../public/icon-${size}.png`, import.meta.url), png);
  console.log(`icon-${size}.png`, png.length, 'bytes');
}
