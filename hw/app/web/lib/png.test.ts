// รัน: node --test --experimental-strip-types web/lib/png.test.ts
// พิสูจน์ว่าตัวอ่าน PNG ให้ค่า S/W/P ตรงที่ค่าขอบของ R3/R4 แทร็ก B (ภาพสร้างสดในเทส ไม่ต้องมีไฟล์แนบ)
import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { pngStats } from "./png.ts";

function crc32(buf: Buffer) {
  let c = 0, crc = ~0;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return ~crc >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** PNG เทา 8 บิต w×h · แถวบน whiteRows แถวเป็นสีขาว (255) ที่เหลือสีเทา (128) */
function png(w: number, h: number, whiteRows = 0) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const rows = Array.from({ length: h }, (_, y) =>
    Buffer.concat([Buffer.from([0]), Buffer.alloc(w, y < whiteRows ? 255 : 128)]));
  return Buffer.concat([SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

test("R3: ภาพ 100×100 ขาว 59 / 60 / 61 แถว ได้ W ตรง", () => {
  for (const n of [59, 60, 61]) {
    assert.deepEqual(pngStats(png(100, 100, n)), { shortSide: 100, whitePixels: n * 100, totalPixels: 10000 });
  }
});

test("R4: ด้านสั้นของภาพเทา 99/100/101 × 128", () => {
  for (const w of [99, 100, 101]) {
    assert.deepEqual(pngStats(png(w, 128)), { shortSide: Math.min(w, 128), whitePixels: 0, totalPixels: w * 128 });
  }
});

test("เกณฑ์ขาว: 229 ไม่นับ · 230 นับ", () => {
  const gray = (v: number) => {
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(10, 0); ihdr.writeUInt32BE(10, 4); ihdr[8] = 8; ihdr[9] = 0;
    const rows = Array.from({ length: 10 }, () => Buffer.concat([Buffer.from([0]), Buffer.alloc(10, v)]));
    return Buffer.concat([SIG, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
  };
  assert.equal(pngStats(gray(229)).whitePixels, 0);
  assert.equal(pngStats(gray(230)).whitePixels, 100);
});

test("ไฟล์ไม่ใช่ PNG ต้องโยน Error", () => {
  assert.throws(() => pngStats(Buffer.from("not a png")));
});
