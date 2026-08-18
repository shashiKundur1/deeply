// Build Android adaptive-icon foreground: emblem only, transparent, 66% safe zone.
import fs from 'fs';
import zlib from 'zlib';
import { execSync } from 'child_process';

const SRC = 'app/assets/icon-only.png';
// decode via sips to raw RGBA through a PNG round-trip is messy; use pure PNG decode
function readPNG(path) {
  const buf = fs.readFileSync(path);
  let pos = 8, idat = [], w, h, bd, ct;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos), type = buf.toString('ascii', pos + 4, pos + 8);
    if (type === 'IHDR') { w = buf.readUInt32BE(pos + 8); h = buf.readUInt32BE(pos + 12); bd = buf[pos + 16]; ct = buf[pos + 17]; }
    if (type === 'IDAT') idat.push(buf.subarray(pos + 8, pos + 8 + len));
    pos += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const ch = ct === 6 ? 4 : ct === 2 ? 3 : 1;
  const stride = w * ch;
  const out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    const line = Buffer.from(raw.subarray(y * (stride + 1) + 1, y * (stride + 1) + 1 + stride));
    for (let i = 0; i < stride; i++) {
      const a = i >= ch ? line[i - ch] : 0, b = prev[i], c = i >= ch ? prev[i - ch] : 0;
      if (filter === 1) line[i] = (line[i] + a) & 255;
      else if (filter === 2) line[i] = (line[i] + b) & 255;
      else if (filter === 3) line[i] = (line[i] + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        line[i] = (line[i] + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)) & 255;
      }
    }
    for (let x = 0; x < w; x++) {
      out[(y * w + x) * 4] = line[x * ch];
      out[(y * w + x) * 4 + 1] = line[x * ch + (ch > 1 ? 1 : 0)];
      out[(y * w + x) * 4 + 2] = line[x * ch + (ch > 2 ? 2 : 0)];
      out[(y * w + x) * 4 + 3] = ch === 4 ? line[x * ch + 3] : 255;
    }
    prev = line;
  }
  return { w, h, px: out };
}

function writePNG(path, w, h, px) {
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0;
    px.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const chunks = [Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])];
  const mk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  chunks.push(mk('IHDR', ihdr), mk('IDAT', zlib.deflateSync(raw, { level: 9 })), mk('IEND', Buffer.alloc(0)));
  fs.writeFileSync(path, Buffer.concat(chunks));
}
let T = null;
function crc32(buf) {
  if (!T) { T = []; for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c; } }
  let c = 0xffffffff;
  for (const b of buf) c = T[(c ^ b) & 255] ^ (c >>> 8);
  return c ^ 0xffffffff;
}

// 1. knock out the plum background (uniform dark), keep the warm emblem
const { w, h, px } = readPNG(SRC);
const BG = [29, 22, 38];
for (let i = 0; i < w * h; i++) {
  const r = px[i * 4], g = px[i * 4 + 1], b = px[i * 4 + 2];
  const d = Math.hypot(r - BG[0], g - BG[1], b - BG[2]);
  if (d < 42) px[i * 4 + 3] = 0;
  else if (d < 70) px[i * 4 + 3] = Math.round(255 * (d - 42) / 28); // soft edge
}

// 2. find emblem bounds
let minX = w, minY = h, maxX = 0, maxY = 0;
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
  if (px[(y * w + x) * 4 + 3] > 24) { if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
}
const ew = maxX - minX + 1, eh = maxY - minY + 1;
console.log('emblem bounds', ew, 'x', eh);

// 3. compose onto 432x432 foreground with emblem at 50% of canvas (inside 66% safe zone)
const FG = 432, target = Math.round(FG * 0.50);
const scale = target / Math.max(ew, eh);
const out = Buffer.alloc(FG * FG * 4); // transparent
const offX = Math.round((FG - ew * scale) / 2), offY = Math.round((FG - eh * scale) / 2);
for (let y = 0; y < FG; y++) for (let x = 0; x < FG; x++) {
  const sx = Math.round((x - offX) / scale) + minX, sy = Math.round((y - offY) / scale) + minY;
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
  const si = (sy * w + sx) * 4, di = (y * FG + x) * 4;
  out[di] = px[si]; out[di + 1] = px[si + 1]; out[di + 2] = px[si + 2]; out[di + 3] = px[si + 3];
}
fs.writeFileSync('/tmp/.keep', '');
writePNG('brand/adaptive-foreground.png', FG, FG, out);
console.log('wrote brand/adaptive-foreground.png');

// 4. emit all mipmap densities
const dens = { 'mdpi': 108, 'hdpi': 162, 'xhdpi': 216, 'xxhdpi': 324, 'xxxhdpi': 432 };
for (const [d, size] of Object.entries(dens)) {
  const dir = `app/android/app/src/main/res/mipmap-${d}`;
  execSync(`sips -z ${size} ${size} brand/adaptive-foreground.png --out ${dir}/ic_launcher_foreground.png > /dev/null 2>&1`);
}
console.log('mipmap foregrounds written');
