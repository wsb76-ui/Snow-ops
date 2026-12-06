const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < size; x++) {
      const px = row + 1 + x * 4;
      const nx = (x / size) * 2 - 1;
      const ny = (y / size) * 2 - 1;
      const inDisc = nx * nx + ny * ny < 0.82;
      raw[px] = inDisc ? 14 : 0;
      raw[px + 1] = inDisc ? 28 : 0;
      raw[px + 2] = inDisc ? 48 : 0;
      raw[px + 3] = inDisc ? 255 : 0;
      const arm = Math.abs(nx) < 0.08 || Math.abs(ny) < 0.08 || Math.abs(nx - ny) < 0.08 || Math.abs(nx + ny) < 0.08;
      const flake = arm && nx * nx + ny * ny < 0.55 && nx * nx + ny * ny > 0.02;
      if (flake) {
        raw[px] = 245;
        raw[px + 1] = 185;
        raw[px + 2] = 66;
      }
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

const dir = path.join(__dirname, '..', 'web');
fs.writeFileSync(path.join(dir, 'icon-180.png'), png(180));
fs.writeFileSync(path.join(dir, 'icon-192.png'), png(192));
fs.writeFileSync(path.join(dir, 'icon-512.png'), png(512));
console.log('icons written');
