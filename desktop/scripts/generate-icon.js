'use strict';

/**
 * Pure Node.js icon generator (zero external dependencies).
 * Produces crisp 256x256 Keystra app icon PNG + Windows ICO file.
 */
const fs   = require('fs');
const path = require('path');
const zlib = require('zlib');

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf  = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeICOFromPNG(pngBuf, size) {
  // Modern Windows Vista/7/10/11 ICO header containing PNG-encoded 256x256 icon
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(1, 4); // 1 image

  const entry = Buffer.alloc(16);
  entry[0] = size >= 256 ? 0 : size;
  entry[1] = size >= 256 ? 0 : size;
  entry[2] = 0; // color palette
  entry[3] = 0; // reserved
  entry.writeUInt16LE(1, 4);  // planes
  entry.writeUInt16LE(32, 6); // bpp
  entry.writeUInt32LE(pngBuf.length, 8);
  entry.writeUInt32LE(22, 12); // offset = 6 + 16

  return Buffer.concat([header, entry, pngBuf]);
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  const dx = px - (ax + t * vx);
  const dy = py - (ay + t * vy);
  return Math.hypot(dx, dy);
}

function signedDistRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function clampByte(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function renderKeystraIcon() {
  const rgba = Buffer.alloc(SIZE * SIZE * 4);

  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const idx = (y * SIZE + x) * 4;
      const px = x + 0.5;
      const py = y + 0.5;

      // Outer rounded keycap silhouette
      const sdOuter = signedDistRoundedBox(px, py, 128, 128, 114, 114, 46);
      if (sdOuter > 1.5) {
        rgba[idx] = rgba[idx + 1] = rgba[idx + 2] = rgba[idx + 3] = 0;
        continue;
      }

      const outerAlpha = Math.max(0, Math.min(1, 0.5 - sdOuter / 1.8));
      const tGrad = (px * 0.65 + py * 0.35) / SIZE;

      // Rich obsidian keycap base + subtle radial ambient violet glow
      const radial = Math.max(0, 1 - Math.hypot(px - 104, py - 92) / 170);
      let r = 13 + radial * 28;
      let g = 16 + radial * 18;
      let b = 28 + radial * 54;

      // Inner keycap top bezel (slightly inset upward for tactile 3D keycap look)
      const sdInner = signedDistRoundedBox(px, py, 128, 122, 92, 88, 30);
      if (sdInner < 0) {
        r += 7;
        g += 8;
        b += 14;
      }

      // Neon border rim (violet #8b5cf6 -> emerald #10b981 gradient)
      const rim = Math.max(0, 1 - Math.abs(sdOuter + 5.5) / 5.5);
      if (rim > 0) {
        const rr = 139 * (1 - tGrad) + 16 * tGrad;
        const rg = 92 * (1 - tGrad) + 185 * tGrad;
        const rb = 246 * (1 - tGrad) + 129 * tGrad;
        r = r * (1 - rim * 0.85) + rr * (rim * 0.85);
        g = g * (1 - rim * 0.85) + rg * (rim * 0.85);
        b = b * (1 - rim * 0.85) + rb * (rim * 0.85);
      }

      // Bold geometric "K" emblem (3 crisp strokes with glow)
      const dStem = distToSegment(px, py, 86, 68, 86, 178);
      const dUp   = distToSegment(px, py, 94, 124, 166, 70);
      const dDown = distToSegment(px, py, 108, 114, 172, 178);
      const dK    = Math.min(dStem, dUp, dDown);

      // Soft neon bloom around the K
      if (dK < 34) {
        const glow = Math.pow(Math.max(0, 1 - dK / 34), 2.4) * 0.48;
        const gr = 167 * (1 - tGrad) + 52 * tGrad;
        const gg = 139 * (1 - tGrad) + 211 * tGrad;
        const gb = 250 * (1 - tGrad) + 153 * tGrad;
        r += gr * glow;
        g += gg * glow;
        b += gb * glow;
      }

      // Crisp antialiased K foreground stroke (radius ~14px)
      const stroke = Math.max(0, Math.min(1, (14.5 - dK) / 1.8));
      if (stroke > 0) {
        // Stem is bright crisp white-violet; diagonal arms sweep violet -> emerald
        const isArm = dUp < dStem || dDown < dStem;
        const kr = isArm ? 196 * (1 - tGrad) + 52 * tGrad : 244;
        const kg = isArm ? 181 * (1 - tGrad) + 235 * tGrad : 244;
        const kb = isArm ? 253 * (1 - tGrad) + 185 * tGrad : 255;
        r = r * (1 - stroke) + kr * stroke;
        g = g * (1 - stroke) + kg * stroke;
        b = b * (1 - stroke) + kb * stroke;
      }

      // Small glowing status caret bar below the K
      const sdCaret = signedDistRoundedBox(px, py, 128, 204, 34, 4.5, 4);
      const caret = Math.max(0, Math.min(1, 0.5 - sdCaret / 1.5));
      if (caret > 0) {
        r = r * (1 - caret) + 52 * caret;
        g = g * (1 - caret) + 211 * caret;
        b = b * (1 - caret) + 153 * caret;
      }

      rgba[idx]     = clampByte(r);
      rgba[idx + 1] = clampByte(g);
      rgba[idx + 2] = clampByte(b);
      rgba[idx + 3] = clampByte(outerAlpha * 255);
    }
  }

  return rgba;
}

function main() {
  const buildDir = path.join(__dirname, '..', 'build');
  fs.mkdirSync(buildDir, { recursive: true });

  const rgba   = renderKeystraIcon();
  const pngBuf = encodePNG(SIZE, SIZE, rgba);
  const icoBuf = encodeICOFromPNG(pngBuf, SIZE);

  fs.writeFileSync(path.join(buildDir, 'icon.png'), pngBuf);
  fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuf);
  console.log(`Generated Keystra desktop icons in ${buildDir}`);
}

main();
