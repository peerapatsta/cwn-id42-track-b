// ตัวอ่าน PNG ขนาดเล็ก · ใช้ zlib ของ Node เท่านั้น ไม่เพิ่ม dependency
//
// ทำไมต้องมี: APP-SPEC ข้อ 6 บังคับว่า "S และ W ไม่อยู่ในชื่อไฟล์ — web ต้องอ่านจากไฟล์ภาพจริงเสมอ
// ทั้ง mock และ gpu" กติกา R3/R4 ของแทร็ก B จึงต้องนับพิกเซลจากไฟล์จริง ไม่ใช่เดาจากชื่อไฟล์
//   S = ด้านสั้นของภาพ · W = จำนวนพิกเซลที่ R,G,B ≥ 230 ทุกช่อง · P = จำนวนพิกเซลทั้งหมด
//
// รองรับ: bit depth 1/2/4/8/16 · color type 0 (เทา) 2 (RGB) 3 (palette) 4 (เทา+alpha) 6 (RGBA)
//          ทั้งแบบไม่ interlace และ Adam7 · ตัวกรองสแกนไลน์ครบ 5 แบบ (None/Sub/Up/Average/Paeth)
// ค่า alpha ไม่มีผล เพราะกติกาพูดถึงเฉพาะช่อง R,G,B

import { inflateSync } from "node:zlib";

/** เกณฑ์ "ขาว" ตามโจทย์: R,G,B ≥ 230 ทุกช่อง */
export const WHITE_MIN = 230;

export interface ImageStats {
  /** S = ด้านสั้นของภาพ (พิกเซล) */
  shortSide: number;
  /** W = จำนวนพิกเซลที่ R,G,B ≥ 230 */
  whitePixels: number;
  /** P = จำนวนพิกเซลทั้งหมด */
  totalPixels: number;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function isPng(b: Buffer): boolean {
  return b.length >= 8 && b.subarray(0, 8).equals(PNG_MAGIC);
}

/** จำนวนช่องสีต่อพิกเซลของแต่ละ color type */
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** Adam7: [xStart, yStart, xStep, yStep] ของแต่ละรอบ */
const ADAM7: [number, number, number, number][] = [
  [0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4],
  [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2],
];

/** ขนาดภาพจาก IHDR อย่างเดียว (ใช้ตอนต้องการแค่ S) */
export function pngSize(b: Buffer): { width: number; height: number } {
  if (!isPng(b) || b.length < 24) throw new Error("PNG: ลายเซ็นไฟล์ไม่ถูกต้อง");
  if (b.toString("latin1", 12, 16) !== "IHDR") throw new Error("PNG: ไม่พบ IHDR");
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** คืนค่าสแกนไลน์กลับเป็นค่าจริง (แก้ค่าใน row โดยตรง) · prev = สแกนไลน์ก่อนหน้าที่คืนค่าแล้ว */
function unfilter(row: Buffer, prev: Buffer | null, type: number, bpp: number): void {
  const n = row.length;
  switch (type) {
    case 0: // None
      return;
    case 1: // Sub
      for (let i = bpp; i < n; i++) row[i] = (row[i] + row[i - bpp]) & 0xff;
      return;
    case 2: // Up
      if (!prev) return;
      for (let i = 0; i < n; i++) row[i] = (row[i] + prev[i]) & 0xff;
      return;
    case 3: // Average
      for (let i = 0; i < n; i++) {
        const left = i >= bpp ? row[i - bpp] : 0;
        const up = prev ? prev[i] : 0;
        row[i] = (row[i] + ((left + up) >> 1)) & 0xff;
      }
      return;
    case 4: // Paeth
      for (let i = 0; i < n; i++) {
        const left = i >= bpp ? row[i - bpp] : 0;
        const up = prev ? prev[i] : 0;
        const ul = prev && i >= bpp ? prev[i - bpp] : 0;
        row[i] = (row[i] + paeth(left, up, ul)) & 0xff;
      }
      return;
    default:
      throw new Error(`PNG: ตัวกรองสแกนไลน์ไม่รู้จัก (${type})`);
  }
}

/** ค่าดิบของ sample ลำดับที่ index ในสแกนไลน์ */
function sampleAt(row: Buffer, index: number, bitDepth: number): number {
  if (bitDepth === 8) return row[index];
  if (bitDepth === 16) return (row[index * 2] << 8) | row[index * 2 + 1];
  const perByte = 8 / bitDepth;              // 1 → 8, 2 → 4, 4 → 2
  const byte = row[Math.floor(index / perByte)];
  const shift = 8 - bitDepth * ((index % perByte) + 1);
  return (byte >> shift) & ((1 << bitDepth) - 1);
}

/** ปรับค่า sample ให้เป็นสเกล 0–255 (1→×255, 2→×85, 4→×17, 16→หารด้วย 257 โดยปัดแบบ >>8) */
function to8(v: number, bitDepth: number): number {
  if (bitDepth === 8) return v;
  if (bitDepth === 16) return v >> 8;
  return v * (255 / ((1 << bitDepth) - 1));
}

function countWhiteRow(
  row: Buffer, pixels: number, bitDepth: number, colorType: number, palette: Buffer | null,
): number {
  const ch = CHANNELS[colorType];
  let n = 0;
  for (let x = 0; x < pixels; x++) {
    let r: number, g: number, b: number;
    if (colorType === 3) {
      const o = sampleAt(row, x, bitDepth) * 3;
      if (!palette || o + 2 >= palette.length) continue;
      r = palette[o]; g = palette[o + 1]; b = palette[o + 2];
    } else if (colorType === 0 || colorType === 4) {
      r = g = b = to8(sampleAt(row, x * ch, bitDepth), bitDepth);
    } else {
      const base = x * ch;
      r = to8(sampleAt(row, base, bitDepth), bitDepth);
      g = to8(sampleAt(row, base + 1, bitDepth), bitDepth);
      b = to8(sampleAt(row, base + 2, bitDepth), bitDepth);
    }
    if (r >= WHITE_MIN && g >= WHITE_MIN && b >= WHITE_MIN) n++;
  }
  return n;
}

/** อ่าน PNG แล้วคืน S/W/P · โยน Error เมื่อไฟล์เสียหรือรูปแบบไม่รองรับ */
export function pngStats(buf: Buffer): ImageStats {
  if (!isPng(buf)) throw new Error("PNG: ลายเซ็นไฟล์ไม่ถูกต้อง");

  let width = 0, height = 0, bitDepth = 8, colorType = 0, interlace = 0, sawIhdr = false;
  let palette: Buffer | null = null;
  const idat: Buffer[] = [];

  for (let off = 8; off + 12 <= buf.length;) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    const start = off + 8;
    const end = start + len;
    if (end + 4 > buf.length) break;        // chunk ขาด → หยุดอ่าน
    if (type === "IHDR") {
      width = buf.readUInt32BE(start);
      height = buf.readUInt32BE(start + 4);
      bitDepth = buf[start + 8];
      colorType = buf[start + 9];
      if (buf[start + 10] !== 0) throw new Error("PNG: วิธีบีบอัดไม่รองรับ");
      interlace = buf[start + 12];
      sawIhdr = true;
    } else if (type === "PLTE") {
      palette = buf.subarray(start, end);
    } else if (type === "IDAT") {
      idat.push(buf.subarray(start, end));
    } else if (type === "IEND") {
      break;
    }
    off = end + 4;                           // ข้าม CRC
  }

  if (!sawIhdr || width <= 0 || height <= 0) throw new Error("PNG: ไม่พบ IHDR ที่ใช้ได้");
  const ch = CHANNELS[colorType];
  if (!ch) throw new Error(`PNG: color type ${colorType} ไม่รองรับ`);
  if (![1, 2, 4, 8, 16].includes(bitDepth)) throw new Error(`PNG: bit depth ${bitDepth} ไม่รองรับ`);
  if (colorType === 3 && !palette) throw new Error("PNG: color type 3 แต่ไม่มี PLTE");
  if (idat.length === 0) throw new Error("PNG: ไม่พบ IDAT");

  const raw = inflateSync(Buffer.concat(idat));
  const bpp = Math.max(1, Math.ceil((bitDepth * ch) / 8));
  const passes: [number, number, number, number][] = interlace === 1 ? ADAM7 : [[0, 0, 1, 1]];

  let whitePixels = 0;
  let p = 0;
  for (const [xs, ys, xStep, yStep] of passes) {
    const pw = Math.ceil((width - xs) / xStep);
    const ph = Math.ceil((height - ys) / yStep);
    if (pw <= 0 || ph <= 0) continue;
    const rowBytes = Math.ceil((bitDepth * ch * pw) / 8);
    let prev: Buffer | null = null;
    for (let y = 0; y < ph; y++) {
      if (p + 1 + rowBytes > raw.length) throw new Error("PNG: ข้อมูลภาพไม่ครบ");
      const filterType = raw[p];
      const row = Buffer.from(raw.subarray(p + 1, p + 1 + rowBytes)); // สำเนา เพราะต้องแก้ค่าในที่
      p += 1 + rowBytes;
      unfilter(row, prev, filterType, bpp);
      whitePixels += countWhiteRow(row, pw, bitDepth, colorType, palette);
      prev = row;
    }
  }

  return { shortSide: Math.min(width, height), whitePixels, totalPixels: width * height };
}
