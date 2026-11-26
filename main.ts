// The World in One Image — Wednesday 25 November 2026
//
// A program that draws a one-page newspaper poster summing up the world's
// news of Wednesday 25 November 2026 and writes it to /output/entry.png.
// Everything is drawn by this file: its own raster canvas, its own stroke
// typeface, its own illustrations and its own PNG encoder. Node standard
// library only, no network, no assets on disk — so every run writes
// exactly the same bytes.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------- PNG out

const crcTable: number[] = (() => {
  const t: number[] = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t.push(c >>> 0);
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(kind: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(kind, 4, "ascii");
  const body = Buffer.concat([head.subarray(4), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([head, data, tail]);
}

function encodePng(width: number, height: number, rgb: Uint8Array): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    raw.set(rgb.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw, { level: 9 })),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------- canvas
// The poster is composed on a 1024x1024 page, rasterised at 2x and box
// downsampled, which smooths every stroke edge.

type Rgb = [number, number, number];

const PAGE = 1024;
const SS = 2;
const DW = PAGE * SS;
const pix = new Uint8Array(DW * DW * 3);

function paint(x: number, y: number, c: Rgb): void {
  if (x < 0 || y < 0 || x >= DW || y >= DW) return;
  const i = (y * DW + x) * 3;
  pix[i] = c[0];
  pix[i + 1] = c[1];
  pix[i + 2] = c[2];
}

// All drawing calls below take page coordinates (1024 across).

function fillRect(x: number, y: number, w: number, h: number, c: Rgb): void {
  const x0 = Math.round(x * SS), y0 = Math.round(y * SS);
  const x1 = Math.round((x + w) * SS), y1 = Math.round((y + h) * SS);
  for (let yy = y0; yy < y1; yy++)
    for (let xx = x0; xx < x1; xx++) paint(xx, yy, c);
}

function fillCircle(cx: number, cy: number, r: number, c: Rgb): void {
  const ccx = cx * SS, ccy = cy * SS, rr = r * SS;
  const x0 = Math.floor(ccx - rr), x1 = Math.ceil(ccx + rr);
  const y0 = Math.floor(ccy - rr), y1 = Math.ceil(ccy + rr);
  for (let yy = y0; yy <= y1; yy++)
    for (let xx = x0; xx <= x1; xx++) {
      const dx = xx - ccx, dy = yy - ccy;
      if (dx * dx + dy * dy <= rr * rr) paint(xx, yy, c);
    }
}

// A thick segment with round caps: every device pixel whose distance to
// the segment is within half the width is painted.
function strokeSeg(
  x1: number, y1: number, x2: number, y2: number, w: number, c: Rgb,
): void {
  const ax = x1 * SS, ay = y1 * SS, bx = x2 * SS, by = y2 * SS;
  const hw = (w * SS) / 2;
  const minx = Math.floor(Math.min(ax, bx) - hw - 1);
  const maxx = Math.ceil(Math.max(ax, bx) + hw + 1);
  const miny = Math.floor(Math.min(ay, by) - hw - 1);
  const maxy = Math.ceil(Math.max(ay, by) + hw + 1);
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  for (let yy = miny; yy <= maxy; yy++)
    for (let xx = minx; xx <= maxx; xx++) {
      let t = len2 === 0 ? 0 : ((xx - ax) * dx + (yy - ay) * dy) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const px = ax + t * dx - xx, py = ay + t * dy - yy;
      if (px * px + py * py <= hw * hw) paint(xx, yy, c);
    }
}

function strokePath(pts: number[][], w: number, c: Rgb): void {
  if (pts.length === 1) {
    fillCircle(pts[0][0], pts[0][1], w / 2, c);
    return;
  }
  for (let i = 0; i + 1 < pts.length; i++)
    strokeSeg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, c);
}

function fillPoly(pts: number[][], c: Rgb): void {
  let miny = Infinity, maxy = -Infinity;
  for (const p of pts) {
    if (p[1] < miny) miny = p[1];
    if (p[1] > maxy) maxy = p[1];
  }
  const y0 = Math.max(0, Math.floor(miny * SS)), y1 = Math.min(DW - 1, Math.ceil(maxy * SS));
  for (let yy = y0; yy <= y1; yy++) {
    const cy = yy / SS;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if ((a[1] <= cy && b[1] > cy) || (b[1] <= cy && a[1] > cy))
        xs.push(a[0] + ((cy - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const x0 = Math.round(xs[i] * SS), x1 = Math.round(xs[i + 1] * SS);
      for (let xx = x0; xx <= x1; xx++) paint(xx, yy, c);
    }
  }
}

function downsample(): Uint8Array {
  const out = new Uint8Array(PAGE * PAGE * 3);
  for (let y = 0; y < PAGE; y++)
    for (let x = 0; x < PAGE; x++) {
      let r = 0, g = 0, b = 0;
      for (let oy = 0; oy < SS; oy++)
        for (let ox = 0; ox < SS; ox++) {
          const i = ((y * SS + oy) * DW + x * SS + ox) * 3;
          r += pix[i];
          g += pix[i + 1];
          b += pix[i + 2];
        }
      const o = (y * PAGE + x) * 3, n = SS * SS;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
    }
  return out;
}

// ---------------------------------------------------------------- typeface
// A stroke typeface drawn for this poster. Each glyph is a set of strokes
// on a 6-wide cell: capitals span y 0..7, lower case sits on y 2.4..7 with
// ascenders to 0.4 and descenders to 9.4. Paths use M (move), L (line) and
// Q (quadratic curve), in cell units.

const GLYPHS: Record<string, string> = {
  A: "M0,7 L3,0 L6,7 M1.1,4.7 L4.9,4.7",
  B: "M0,7 L0,0 L3.3,0 Q5.9,0 5.9,1.7 Q5.9,3.4 3.3,3.4 L0,3.4 M3.3,3.4 Q6.1,3.4 6.1,5.2 Q6.1,7 3.3,7 L0,7",
  C: "M5.7,1.3 Q4.6,0 3.1,0 Q0.1,0 0.1,3.5 Q0.1,7 3.1,7 Q4.7,7 5.7,5.7",
  D: "M0,7 L0,0 L2.8,0 Q6,0 6,3.5 Q6,7 2.8,7 L0,7",
  E: "M5.6,0 L0,0 L0,7 L5.6,7 M0,3.5 L4.5,3.5",
  F: "M5.6,0 L0,0 L0,7 M0,3.5 L4.3,3.5",
  G: "M5.7,1.3 Q4.6,0 3.1,0 Q0.1,0 0.1,3.5 Q0.1,7 3.2,7 Q5.3,7 5.9,5.5 L5.9,4.1 L3.7,4.1",
  H: "M0,0 L0,7 M6,0 L6,7 M0,3.5 L6,3.5",
  I: "M3,0 L3,7 M1.3,0 L4.7,0 M1.3,7 L4.7,7",
  J: "M6,0 L6,5 Q6,7 3.9,7 Q1.7,7 0.9,5.5",
  K: "M0,0 L0,7 M5.7,0 L0.3,3.6 M1.9,2.7 L5.9,7",
  L: "M0,0 L0,7 L5.6,7",
  M: "M0,7 L0,0 L3,3.3 L6,0 L6,7",
  N: "M0,7 L0,0 L6,7 L6,0",
  O: "M3,0 Q6,0 6,3.5 Q6,7 3,7 Q0,7 0,3.5 Q0,0 3,0",
  P: "M0,7 L0,0 L3.5,0 Q5.9,0 5.9,1.9 Q5.9,3.8 3.5,3.8 L0,3.8",
  Q: "M3,0 Q6,0 6,3.5 Q6,7 3,7 Q0,7 0,3.5 Q0,0 3,0 M4.1,5.3 L6.3,7.5",
  R: "M0,7 L0,0 L3.5,0 Q5.9,0 5.9,1.9 Q5.9,3.8 3.5,3.8 L0,3.8 M3.3,3.8 L6,7",
  S: "M5.6,1.2 Q4.7,0 3.1,0 Q0.6,0 0.6,1.9 Q0.6,3.3 3.1,3.7 Q5.6,4.1 5.6,5.4 Q5.6,7 3,7 Q1.2,7 0.4,5.8",
  T: "M0,0 L6,0 M3,0 L3,7",
  U: "M0,0 L0,4.7 Q0,7 3,7 Q6,7 6,4.7 L6,0",
  V: "M0,0 L3,7 L6,0",
  W: "M0,0 L1.5,7 L3,2.7 L4.5,7 L6,0",
  X: "M0,0 L6,7 M6,0 L0,7",
  Y: "M0,0 L3,3.4 L6,0 M3,3.4 L3,7",
  Z: "M0,0 L6,0 L0,7 L6,7",
  a: "M4.8,2.6 L4.8,7 M4.8,4.3 Q4.2,2.4 2.6,2.4 Q0.4,2.4 0.4,4.7 Q0.4,7 2.6,7 Q4.2,7 4.8,5.7",
  b: "M0.6,0.2 L0.6,7 M0.6,4.5 Q1.4,2.4 3.2,2.4 Q5.4,2.4 5.4,4.7 Q5.4,7 3.2,7 Q1.4,7 0.6,5.9",
  c: "M5,3.3 Q4.4,2.4 3,2.4 Q0.6,2.4 0.6,4.7 Q0.6,7 3,7 Q4.4,7 5,6.1",
  d: "M5.4,0.2 L5.4,7 M5.4,5.9 Q4.6,7 2.8,7 Q0.6,7 0.6,4.7 Q0.6,2.4 2.8,2.4 Q4.6,2.4 5.4,4.3",
  e: "M0.6,4.5 L5.2,4.5 Q5.4,2.4 2.9,2.4 Q0.6,2.4 0.6,4.7 Q0.6,7 3,7 Q4.5,7 5.2,6.1",
  f: "M4.9,1.1 Q4.3,0.2 3,0.4 Q1.8,0.6 1.8,2.5 L1.8,7 M0.4,2.7 L4.5,2.7",
  g: "M5.4,2.6 L5.4,7.5 Q5.4,9.4 3.2,9.4 Q1.3,9.4 0.7,8.3 M5.4,5.9 Q4.6,7 2.8,7 Q0.6,7 0.6,4.7 Q0.6,2.4 2.8,2.4 Q4.6,2.4 5.4,4.3",
  h: "M0.6,0.2 L0.6,7 M0.6,4.5 Q1.4,2.4 3.2,2.4 Q5.2,2.4 5.2,4.6 L5.2,7",
  i: "M2.8,2.6 L2.8,7 M2.8,0.7",
  j: "M3.4,2.6 L3.4,7.7 Q3.4,9.4 1.9,9.4 Q0.9,9.4 0.5,8.6 M3.4,0.7",
  k: "M0.6,0.2 L0.6,7 M5,2.6 L0.9,5.1 M2.3,4.1 L5.2,7",
  l: "M2.8,0.2 L2.8,7",
  m: "M0.4,2.6 L0.4,7 M0.4,4.5 Q1,2.4 2.8,2.4 Q4.4,2.4 4.4,4.6 L4.4,7 M4.4,4.5 Q5,2.4 6.8,2.4 Q8.4,2.4 8.4,4.6 L8.4,7",
  n: "M0.4,2.6 L0.4,7 M0.4,4.5 Q1.2,2.4 3.2,2.4 Q5.2,2.4 5.2,4.6 L5.2,7",
  o: "M3,2.4 Q5.4,2.4 5.4,4.7 Q5.4,7 3,7 Q0.6,7 0.6,4.7 Q0.6,2.4 3,2.4",
  p: "M0.6,2.6 L0.6,9.4 M0.6,4.3 Q1.4,2.4 3.2,2.4 Q5.4,2.4 5.4,4.7 Q5.4,7 3.2,7 Q1.4,7 0.6,5.9",
  q: "M5.4,2.6 L5.4,9.4 M5.4,5.9 Q4.6,7 2.8,7 Q0.6,7 0.6,4.7 Q0.6,2.4 2.8,2.4 Q4.6,2.4 5.4,4.3",
  r: "M0.6,2.6 L0.6,7 M0.6,4.5 Q1.2,2.5 3.3,2.4 Q4.5,2.4 5.1,3.1",
  s: "M5,3.3 Q4.4,2.4 3,2.4 Q1,2.4 1,3.7 Q1,4.7 3,5 Q5,5.3 5,6.1 Q5,7 3,7 Q1.5,7 0.6,6.1",
  t: "M2.8,0.5 L2.8,5.9 Q2.8,7 4.2,7 Q4.9,7 5.3,6.7 M0.6,2.7 L5,2.7",
  u: "M0.6,2.6 L0.6,5 Q0.6,7 2.8,7 Q4.6,7 5.4,5.7 L5.4,2.6 M5.4,5.5 L5.4,7",
  v: "M0.4,2.6 L2.9,7 L5.4,2.6",
  w: "M0.1,2.6 L1.3,7 L3,3.7 L4.7,7 L5.9,2.6",
  x: "M0.6,2.6 L5.2,7 M5.2,2.6 L0.6,7",
  y: "M0.4,2.6 L2.8,6.2 L5.4,2.6 M2.8,6.2 L2,8.6 Q1.6,9.5 0.6,9.3",
  z: "M0.6,2.6 L5.2,2.6 L0.6,7 L5.2,7",
  "0": "M3,0 Q5.8,0 5.8,3.5 Q5.8,7 3,7 Q0.2,7 0.2,3.5 Q0.2,0 3,0",
  "1": "M1.5,1.7 L3.4,0.2 L3.4,7 M1.3,7 L5.3,7",
  "2": "M0.8,1.5 Q1.1,0 3,0 Q5.4,0 5.4,1.9 Q5.4,3.7 0.6,7 L5.8,7",
  "3": "M0.8,1.3 Q1.6,0 3,0 Q5.2,0 5.2,1.7 Q5.2,3.2 3.2,3.4 Q5.4,3.7 5.4,5.3 Q5.4,7 3,7 Q1.5,7 0.6,5.9",
  "4": "M3.9,7 L3.9,0 L0.4,5.1 L5.8,5.1",
  "5": "M5.4,0 L1,0 L0.8,3.3 Q2,2.8 3.4,2.9 Q5.6,3.1 5.6,5.1 Q5.6,7 3.2,7 Q1.5,7 0.6,6",
  "6": "M4.9,1.3 Q3.9,0.2 2.6,0.7 Q0.6,1.5 0.6,4.1 Q0.6,7 3,7 Q5.4,7 5.4,5.1 Q5.4,3.1 3.2,3.1 Q1.7,3.1 0.8,4.3",
  "7": "M0.4,0 L5.8,0 L2.6,7",
  "8": "M3,3.3 Q0.9,3.1 0.9,1.6 Q0.9,0 3,0 Q5.1,0 5.1,1.6 Q5.1,3.1 3,3.3 Q5.3,3.7 5.3,5.2 Q5.3,7 3,7 Q0.7,7 0.7,5.2 Q0.7,3.7 3,3.3",
  "9": "M1.1,5.7 Q2.1,6.8 3.4,6.3 Q5.4,5.5 5.4,3 Q5.4,0 3,0 Q0.6,0 0.6,2.1 Q0.6,4.1 2.8,4.1 Q4.3,4.1 5.1,2.9",
  ".": "M3,6.9",
  ",": "M3.2,6.5 Q3.4,7.4 2.5,8.3",
  ":": "M3,2.1 M3,5.7",
  ";": "M3,2.1 M3.2,5.4 Q3.4,6.4 2.5,7.3",
  "'": "M3.1,0.1 L2.6,1.9",
  "’": "M3.1,0.1 L2.6,1.9",
  "-": "M1,4.4 L5,4.4",
  "–": "M0.8,4.4 L5.2,4.4",
  "—": "M0.2,4.4 L5.8,4.4",
  "(": "M4.5,0 Q2.1,1.9 2.1,3.5 Q2.1,5.1 4.5,7",
  ")": "M1.5,0 Q3.9,1.9 3.9,3.5 Q3.9,5.1 1.5,7",
  "!": "M3,0 L3,4.9 M3,6.9",
  "?": "M0.8,1.5 Q1.1,0 3,0 Q5.2,0 5.2,1.7 Q5.2,3.1 3,3.9 L3,5.1 M3,6.9",
  "%": "M0.7,1.3 Q0.7,0.3 1.7,0.3 Q2.7,0.3 2.7,1.3 Q2.7,2.3 1.7,2.3 Q0.7,2.3 0.7,1.3 M5.7,0.2 L0.3,6.8 M3.3,5.7 Q3.3,4.7 4.3,4.7 Q5.3,4.7 5.3,5.7 Q5.3,6.7 4.3,6.7 Q3.3,6.7 3.3,5.7",
  "$": "M5.4,1.3 Q4.6,0.2 3.1,0.2 Q0.8,0.2 0.8,1.9 Q0.8,3.2 3.1,3.6 Q5.4,4 5.4,5.3 Q5.4,6.8 3,6.8 Q1.4,6.8 0.6,5.7 M3.1,0 L3.1,7",
  "€": "M5.7,1.3 Q4.6,0 3.1,0 Q0.1,0 0.1,3.5 Q0.1,7 3.1,7 Q4.7,7 5.7,5.7 M0.2,2.8 L4.4,2.8 M0.2,4.4 L4.4,4.4",
  "+": "M3,1.5 L3,5.7 M0.9,3.6 L5.1,3.6",
  "/": "M5.3,0.2 L0.7,6.8",
  "·": "M3,3.9",
  "•": "M3,3.6",
  "▲": "M3,1.4 L5.5,6.1 L0.5,6.1 L3,1.4",
  "▼": "M0.5,1.4 L5.5,1.4 L3,6.1 L0.5,1.4",
  '"': "M1.9,0.1 L1.5,1.9 M4.3,0.1 L3.9,1.9",
  "°": "M3,0.5 Q4.2,0.5 4.2,1.7 Q4.2,2.9 3,2.9 Q1.8,2.9 1.8,1.7 Q1.8,0.5 3,0.5",
};

// Advance widths in cell units (default 6.4); narrow letters get less.
const ADV: Record<string, number> = {
  " ": 3.4, i: 3.6, l: 3.6, j: 3.8, m: 9.2, ".": 3.2, ",": 3.2,
  ":": 3.2, ";": 3.2, "'": 2.6, "’": 2.6, "!": 3.4, "·": 3.2,
  "(": 4.2, ")": 4.2, "/": 4.6, '"': 4.4, "°": 4.4,
};

const strokeCache = new Map<string, number[][][]>();

function glyphStrokes(ch: string): number[][][] {
  const hit = strokeCache.get(ch);
  if (hit) return hit;
  const src = GLYPHS[ch];
  const strokes: number[][][] = [];
  if (src) {
    // Tokens look like "M0,7", "L3,0", "Q5.9,0": the command letter is
    // glued to its first coordinate pair; a Q's end point is the next token.
    const toks = src.split(" ");
    const pair = (s: string) => s.split(",").map(Number);
    let cur: number[][] = [];
    let px = 0, py = 0;
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i];
      const cmd = t[0];
      if (cmd === "M") {
        const [x, y] = pair(t.slice(1));
        cur = [[x, y]];
        strokes.push(cur);
        px = x; py = y;
      } else if (cmd === "L") {
        const [x, y] = pair(t.slice(1));
        cur.push([x, y]);
        px = x; py = y;
      } else if (cmd === "Q") {
        const [cx, cy] = pair(t.slice(1));
        const [x, y] = pair(toks[++i]);
        const steps = 7;
        for (let s = 1; s <= steps; s++) {
          const u = s / steps, v = 1 - u;
          cur.push([
            v * v * px + 2 * v * u * cx + u * u * x,
            v * v * py + 2 * v * u * cy + u * u * y,
          ]);
        }
        px = x; py = y;
      }
    }
  }
  strokeCache.set(ch, strokes);
  return strokes;
}

function advance(ch: string): number {
  return ADV[ch] ?? 6.4;
}

// Width of a string at a given cap height (page px).
function textWidth(text: string, size: number, spacing = 0): number {
  let units = 0;
  for (const ch of text) units += advance(ch);
  return (units / 7) * size + spacing * Math.max(0, text.length - 1);
}

// Draw text with its cap top at (x, y); size is the cap height in page px.
// Returns the width drawn.
function drawText(
  text: string, x: number, y: number, size: number, c: Rgb,
  opts: { bold?: boolean; spacing?: number; align?: "left" | "center" | "right" } = {},
): number {
  const spacing = opts.spacing ?? 0;
  const w = textWidth(text, size, spacing);
  let pen = x;
  if (opts.align === "center") pen = x - w / 2;
  if (opts.align === "right") pen = x - w;
  const scale = size / 7;
  const sw = size * (opts.bold ? 0.155 : 0.112);
  for (const ch of text) {
    const adv = advance(ch);
    const shift = ((adv - 6) / 2) * scale;
    for (const stroke of glyphStrokes(ch)) {
      const pts = stroke.map(([gx, gy]) => [pen + shift + gx * scale, y + gy * scale]);
      strokePath(pts, sw, c);
    }
    pen += adv * scale + spacing;
  }
  return w;
}

// Greedy word wrap to a maximum width; returns the lines.
function wrapText(text: string, size: number, maxW: number, spacing = 0): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const trial = line === "" ? word : line + " " + word;
    if (line !== "" && textWidth(trial, size, spacing) > maxW) {
      lines.push(line);
      line = word;
    } else line = trial;
  }
  if (line !== "") lines.push(line);
  return lines;
}

// Draw wrapped text; returns the y just past the last line.
function drawWrapped(
  text: string, x: number, y: number, size: number, maxW: number,
  lineH: number, c: Rgb, opts: { bold?: boolean; spacing?: number } = {},
): number {
  let cy = y;
  for (const line of wrapText(text, size, maxW, opts.spacing ?? 0)) {
    drawText(line, x, cy, size, c, opts);
    cy += lineH;
  }
  return cy;
}

// ---------------------------------------------------------------- palette

const PAPER: Rgb = [246, 241, 229];
const CARD: Rgb = [253, 250, 241];
const INK: Rgb = [28, 26, 23];
const GRAY: Rgb = [88, 82, 72];
const NAVY: Rgb = [17, 35, 55];
const NAVY_TEXT: Rgb = [234, 239, 245];
const STEEL: Rgb = [148, 179, 206];
const RED: Rgb = [172, 44, 36];
const BLUE: Rgb = [33, 84, 160];
const TEAL: Rgb = [13, 110, 100];
const PLUM: Rgb = [104, 52, 160];
const SEA: Rgb = [30, 66, 95];
const SHIP: Rgb = [9, 19, 30];
const SHIP_MID: Rgb = [35, 57, 80];
const ORANGE: Rgb = [233, 106, 23];
const YELLOW: Rgb = [246, 186, 33];
const SMOKE: Rgb = [116, 130, 144];

// A starburst for an explosion: alternating outer and inner points.
function burst(cx: number, cy: number, rOut: number, rIn: number, n: number, c: Rgb): void {
  const pts: number[][] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? rOut : rIn;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  fillPoly(pts, c);
}

// A sea mine: a dark ball with short spikes, sitting in the water.
function mine(cx: number, cy: number, r: number): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    strokeSeg(cx, cy, cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4), 2.4, SHIP);
  }
  fillCircle(cx, cy, r, SHIP);
}

// The lead illustration: two tankers in a strait, bursts at their hulls,
// mines in the water and a dashed unofficial route threading past them.
function drawStrait(x: number, y: number, w: number, h: number): void {
  const seaY = y + h * 0.62;
  fillRect(x, seaY, w, y + h - seaY, SEA);
  for (let i = 0; i < 5; i++) {
    const wy = seaY + 12 + i * 13;
    strokeSeg(x + 14 + (i % 2) * 26, wy, x + 52 + (i % 2) * 26, wy, 2, STEEL);
    strokeSeg(x + w - 66 + (i % 2) * 18, wy + 4, x + w - 30 + (i % 2) * 18, wy + 4, 2, STEEL);
  }
  // dashed route through the strait
  for (let i = 0; i < 9; i++) {
    const t0 = i / 9, t1 = t0 + 0.055;
    const rx = (t: number) => x + 8 + t * (w - 16);
    const ry = (t: number) => seaY + 44 - Math.sin(t * Math.PI) * 16 + t * 10;
    strokeSeg(rx(t0), ry(t0), rx(t1), ry(t1), 2.2, YELLOW);
  }
  // far tanker, smaller and higher
  fillPoly([[x + 128, y + 118], [x + 226, y + 118], [x + 218, y + 130], [x + 136, y + 130]], SHIP);
  fillRect(x + 142, y + 110, 62, 8, SHIP_MID);
  fillRect(x + 150, y + 101, 11, 9, [150, 74, 54]);
  fillRect(x + 164, y + 101, 11, 9, [70, 96, 128]);
  fillRect(x + 190, y + 98, 13, 20, SHIP_MID);
  burst(x + 126, y + 124, 15, 6, 8, ORANGE);
  burst(x + 126, y + 124, 8, 3.4, 8, YELLOW);
  fillCircle(x + 118, y + 104, 8, SMOKE);
  fillCircle(x + 108, y + 92, 11, SMOKE);
  // near tanker, big in the foreground
  fillPoly([[x + 12, y + 158], [x + 190, y + 158], [x + 176, y + 180], [x + 26, y + 180]], SHIP);
  fillRect(x + 24, y + 150, 154, 8, SHIP_MID);
  const boxes: Rgb[] = [[150, 74, 54], [70, 96, 128], [110, 116, 74], [128, 104, 60]];
  for (let i = 0; i < 4; i++) fillRect(x + 34 + i * 26, y + 139, 22, 11, boxes[i]);
  for (let i = 0; i < 3; i++) fillRect(x + 47 + i * 26, y + 128, 22, 11, boxes[(i + 1) % 4]);
  fillRect(x + 146, y + 122, 22, 28, SHIP_MID);
  fillRect(x + 151, y + 127, 5, 5, YELLOW);
  fillRect(x + 160, y + 127, 5, 5, YELLOW);
  strokeSeg(x + 66, y + 150, x + 66, y + 118, 3, SHIP_MID);
  burst(x + 194, y + 166, 19, 7.5, 9, ORANGE);
  burst(x + 194, y + 166, 10, 4, 9, YELLOW);
  burst(x + 96, y + 172, 12, 5, 8, ORANGE);
  fillCircle(x + 206, y + 140, 9, SMOKE);
  fillCircle(x + 218, y + 124, 13, SMOKE);
  fillCircle(x + 96, y + 148, 8, SMOKE);
  // mines in the water
  mine(x + 52, seaY + 34, 7);
  mine(x + 128, seaY + 48, 7);
  mine(x + 214, seaY + 30, 7);
}

// ---------------------------------------------------------------- poster

function rule(x: number, y: number, w: number, thick: number): void {
  fillRect(x, y, w, thick, INK);
}

function chipLabel(
  x: number, y: number, label: string, loc: string, color: Rgb, rightEdge: number,
): void {
  fillRect(x, y + 1, 10, 10, color);
  drawText(label, x + 17, y - 2, 15.5, color, { bold: true, spacing: 0.6 });
  drawText(loc, rightEdge, y - 2, 13.5, GRAY, { bold: true, spacing: 0.8, align: "right" });
}

function storyCard(
  x: number, y: number, w: number, h: number, color: Rgb,
  label: string, loc: string, headline: string, body: string,
): void {
  fillRect(x, y, w, h, CARD);
  fillRect(x, y, w, 6, color);
  strokeSeg(x, y + h - 0.5, x + w, y + h - 0.5, 1.4, INK);
  chipLabel(x + 14, y + 15, label, loc, color, x + w - 14);
  drawWrapped(headline, x + 14, y + 40, 22.5, w - 28, 27.5, INK, { bold: true });
  drawWrapped(body, x + 14, y + 100, 14, w - 28, 17.5, [52, 49, 44]);
}

function alsoLine(label: string, text: string, y: number): void {
  const lw = drawText(label, 52, y, 14, RED, { bold: true, spacing: 0.4 });
  drawText("— " + text, 52 + lw + 8, y, 14, INK);
}

function drawPoster(): void {
  fillRect(0, 0, PAGE, PAGE, PAPER);
  // frame
  fillRect(16, 16, PAGE - 32, 3, INK);
  fillRect(16, PAGE - 19, PAGE - 32, 3, INK);
  fillRect(16, 16, 3, PAGE - 32, INK);
  fillRect(PAGE - 19, 16, 3, PAGE - 32, INK);

  // masthead
  drawText("WEDNESDAY'S WORLD NEWS · IN ONE IMAGE", PAGE / 2, 36, 15, GRAY, {
    bold: true, spacing: 1.6, align: "center",
  });
  rule(52, 43, 136, 1.6);
  rule(836, 43, 136, 1.6);
  drawText("25 NOVEMBER 2026", PAGE / 2, 60, 62, INK, { bold: true, align: "center" });
  rule(34, 134, PAGE - 68, 5);
  rule(34, 143, PAGE - 68, 1.6);

  // lead panel
  fillRect(34, 156, PAGE - 68, 268, NAVY);
  drawStrait(52, 172, 268, 236);
  fillRect(344, 174, 128, 27, RED);
  drawText("TOP STORY", 408, 179, 15.5, [255, 255, 255], { bold: true, spacing: 1, align: "center" });
  drawText("STRAIT OF HORMUZ · IRAN", 486, 177, 15.5, STEEL, { bold: true, spacing: 0.8 });
  drawWrapped(
    "Two tankers hit mines in the Strait of Hormuz",
    344, 212, 36, 622, 44, NAVY_TEXT, { bold: true },
  );
  drawWrapped(
    "Iran's Guards say two oil tankers struck naval mines and caught fire on an unofficial route — fears rise for energy supplies.",
    344, 356, 16.5, 622, 21, [198, 213, 228],
  );

  // story cards
  const cw = (PAGE - 68 - 18) / 2;
  storyCard(34, 438, cw, 156, RED, "WAR · SAUDI ARABIA", "RAS TANURA",
    "Houthis hit Saudi refinery at Ras Tanura",
    "A spokesman says the strike set the refinery ablaze, a day after the Riyadh tower attack hurt 11.");
  storyCard(52 + cw, 438, cw, 156, BLUE, "LAW · UNITED STATES", "NEW YORK",
    "Jury convicts Huawei over trade secrets",
    "Guilty of conspiracy to steal trade secrets and bank fraud; cleared of racketeering charges.");
  storyCard(34, 608, cw, 156, TEAL, "WAR AT SEA · LIBYA", "BENGHAZI",
    "Ukraine sinks Russian warship in Libya",
    "Kyiv says its drones sank the warship in Benghazi port; two Libyan officers were killed.");
  storyCard(52 + cw, 608, cw, 156, PLUM, "WAR · UKRAINE", "ODESA",
    "Russian strike kills two in Odesa",
    "Three more were hurt, one a child, as flats burned in Kyiv. Leaked data: Russia's toll nears 490,000.");

  // also today
  drawText("ALSO TODAY", 52, 780, 18, RED, { bold: true, spacing: 1.6 });
  rule(232, 788, PAGE - 284, 1.6);
  const also: [string, string][] = [
    ["SUDAN", "RSF drone strikes kill 19 civilians, wound 20 in two cities."],
    ["GAZA", "Israel kills Hamas chief Abuelouf, his wife and two children."],
    ["CLIMATE", "COP31 ends with no deal; Pope Leo XIV warns on extreme weather."],
    ["PACIFIC", "Solomon Islands, Australia sign pact barring foreign bases."],
    ["SPACE", "China takes Pakistan's first astronaut to orbit — a first."],
    ["COLOMBIA", "Troops free Cartagena supermarket hostages; one attacker killed."],
    ["UNITED STATES", "Abrego Garcia heads to Spain after 20-month deportation fight."],
    ["SPORT", "Top court returns Africa Cup title to Senegal on appeal."],
  ];
  also.forEach(([label, text], i) => alsoLine(label, text, 806 + i * 17.5));

  // footer
  rule(34, 958, PAGE - 68, 1.6);
  drawText(
    "MARKETS — Nikkei ▼2.8% · SoftBank ▼15% · Euro-area inflation 4.0%",
    PAGE / 2, 965, 13.5, INK, { bold: true, align: "center" },
  );
  drawText(
    "Reported on Wednesday 25 November 2026 · Sources: Just Security · Open Chronicle · Principia · One Turn",
    PAGE / 2, 987, 11, GRAY, { align: "center" },
  );
}

// ---------------------------------------------------------------- main

function main(): void {
  drawPoster();
  const png = encodePng(PAGE, PAGE, downsample());
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "entry.png"), png);
}

main();
