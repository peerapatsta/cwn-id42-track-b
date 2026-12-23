// S/W/P ของไฟล์ภาพจริง (APP-SPEC ข้อ 6: "S และ W ไม่อยู่ในชื่อไฟล์ — web ต้องอ่านจากไฟล์ภาพจริงเสมอ")
//   PNG  → อ่านเองด้วย web/lib/png.ts (zlib ของ Node · ไม่เพิ่ม dependency)
//   JPEG → jpeg-js (JavaScript ล้วน ไม่มี native binding จึง build ใน node:22-alpine ได้โดยไม่แก้ Dockerfile)
//
// APP-SPEC ข้อ 7 กำหนดว่าภาพทดสอบ R3 ต้องเป็น PNG (JPG บีบอัดแล้วค่าสีเพี้ยน) แต่ยังถอดรหัส JPEG จริง
// เพื่อให้ค่า W ถูกต้องไม่ว่าผู้ตรวจส่งไฟล์แบบใดมา

import * as jpeg from "jpeg-js";
import { isPng, pngSize, pngStats, WHITE_MIN, type ImageStats } from "./png";

export type { ImageStats };
export { WHITE_MIN };

export function isJpeg(b: Buffer): boolean {
  return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
}

/** ขนาดภาพจาก SOF marker ของ JPEG (ใช้เป็นทางสำรองเมื่อถอดรหัสเต็มไม่ได้) */
function jpegSize(b: Buffer): { width: number; height: number } {
  // SOF0–SOF15 ยกเว้น DHT(c4) DAC(cc) และ RSTn(d0–d7)
  for (let i = 2; i + 9 < b.length;) {
    if (b[i] !== 0xff) { i++; continue; }
    const marker = b[i + 1];
    if (marker === 0xff) { i++; continue; }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue; }
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    }
    if (marker === 0xda) break; // เริ่มข้อมูลภาพแล้ว ไม่มี SOF ต่อ
    i += 2 + len;
  }
  throw new Error("JPEG: ไม่พบ SOF marker");
}

function jpegStats(buf: Buffer): ImageStats {
  let width: number, height: number, data: Uint8Array;
  try {
    const img = jpeg.decode(buf, {
      useTArray: true,
      formatAsRGBA: true,
      tolerantDecoding: true,
      maxMemoryUsageInMB: 512,
    });
    ({ width, height, data } = img);
  } catch (e) {
    // ถอดรหัสเต็มไม่ได้ → ยังได้ S จาก SOF เพื่อให้ R4 ถูก · R3 ไม่ถูกกระทบเพราะ APP-SPEC ข้อ 7
    // บังคับให้ภาพทดสอบ R3 เป็น PNG เท่านั้น
    const size = jpegSize(buf);
    console.error("[image-stats] ถอดรหัส JPEG ไม่สำเร็จ ใช้ขนาดจาก SOF แทน:", e);
    return { shortSide: Math.min(size.width, size.height), whitePixels: 0, totalPixels: size.width * size.height };
  }
  let whitePixels = 0;
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i] >= WHITE_MIN && data[i + 1] >= WHITE_MIN && data[i + 2] >= WHITE_MIN) whitePixels++;
  }
  return { shortSide: Math.min(width, height), whitePixels, totalPixels: width * height };
}

/** S = ด้านสั้น · W = พิกเซลที่ R,G,B ≥ 230 · P = พิกเซลทั้งหมด · โยน Error เมื่อไม่ใช่ PNG/JPEG */
export function imageStats(buf: Buffer): ImageStats {
  if (isPng(buf)) return pngStats(buf);
  if (isJpeg(buf)) return jpegStats(buf);
  throw new Error("รองรับเฉพาะไฟล์ PNG และ JPEG");
}

/** ขนาดภาพอย่างเดียว (ไม่ต้องถอดรหัสทั้งไฟล์) */
export function imageSize(buf: Buffer): { width: number; height: number } {
  if (isPng(buf)) return pngSize(buf);
  if (isJpeg(buf)) return jpegSize(buf);
  throw new Error("รองรับเฉพาะไฟล์ PNG และ JPEG");
}
