// รัน: node --test web/lib/rules.test.ts  (Node ≥ 22.6 ใช้ --experimental-strip-types)
import test from "node:test";
import assert from "node:assert/strict";
import { statusA, statusB, worse, okRateString, okRateTenths, isRed, bangkokDate } from "./rules.ts";

const fn = (s: string) => { const m = /^a(\d+)_f(\d+)_s(\d+)/.exec(s)!; return { cola: +m[1], fanta: +m[2], sprite: +m[3] }; };
const A: [string, string][] = [
  ["a3_f3_s3","ALERT"],["a4_f3_s3","WARN"],["a5_f3_s3","WARN"],["a7_f6_s6","WARN"],["a8_f6_s6","OK"],["a9_f6_s6","OK"],
  ["a12_f12_s0","ALERT"],["a12_f12_s1","WARN"],["a12_f12_s2","WARN"],["a12_f12_s3","OK"],["a12_f12_s4","OK"],
  ["a0_f0_s0","INVALID"],["a1_f0_s0","ALERT"],["a1_f1_s0","ALERT"],["a20_f18_s6","OK"],["a20_f19_s6","OK"],
  ["a20_f20_s6","INVALID"],["a30_f15_s1","INVALID"],["a8_f8_s8","OK"],
];
for (const [f, e] of A) test(`A ${f}`, () => assert.equal(statusA(fn(f)), e));

const img = (p: number, o: Partial<{ s: number; w: number; t: number }> = {}) =>
  statusB({ p_pct: p, shortSide: o.s ?? 128, whitePixels: o.w ?? 0, totalPixels: o.t ?? 128 * 128 });
const B: [number, string][] = [[34,"OK"],[35,"WARN"],[36,"WARN"],[39,"WARN"],[40,"WARN"],[41,"WARN"],[69,"WARN"],[70,"ALERT"],[71,"ALERT"],[10,"OK"]];
for (const [p, e] of B) test(`B p${p}`, () => assert.equal(img(p), e));
test("B white rows", () => {
  const t = 10000;
  assert.equal(img(10, { s: 100, w: 59 * 100, t }), "OK");
  assert.equal(img(10, { s: 100, w: 60 * 100, t }), "OK");
  assert.equal(img(10, { s: 100, w: 61 * 100, t }), "INVALID");
  assert.equal(img(90, { s: 100, w: 61 * 100, t }), "INVALID");
});
test("B short side", () => {
  assert.equal(img(10, { s: 99, t: 99 * 128 }), "INVALID");
  assert.equal(img(10, { s: 100, t: 100 * 128 }), "OK");
  assert.equal(img(10, { s: 101, t: 101 * 128 }), "OK");
  assert.equal(img(90, { s: 99, t: 99 * 128 }), "INVALID");
});
test("G7", () => { assert.equal(worse("OK", "WARN"), "WARN"); assert.equal(worse("ALERT", "INVALID"), "INVALID"); assert.equal(worse("ALERT", "WARN"), "ALERT"); });
test("G9 rounding/NA", () => {
  assert.equal(okRateString({ ok: 0, warn: 0, alert: 0, invalid: 5 }), "NA");
  assert.equal(okRateString({ ok: 1, warn: 7, alert: 0 }), "12.5");
  assert.equal(okRateString({ ok: 1, warn: 15, alert: 0 }), "6.3"); // 6.25 → 6.3
  assert.equal(okRateString({ ok: 1, warn: 2, alert: 0 }), "33.3");
  assert.equal(okRateString({ ok: 2, warn: 1, alert: 0 }), "66.7");
  assert.equal(okRateTenths({ ok: 3, warn: 2, alert: 0 }), 600);
});
test("G10 edge", () => {
  assert.equal(isRed({ ok: 3, warn: 2, alert: 0 }, "A"), false); // 60.0
  assert.equal(isRed({ ok: 599, warn: 401, alert: 0 }, "A"), true); // 59.9
  assert.equal(isRed({ ok: 1, warn: 1, alert: 0 }, "B"), false); // 50.0
  assert.equal(isRed({ ok: 499, warn: 501, alert: 0 }, "B"), true); // 49.9
  assert.equal(isRed({ ok: 0, warn: 0, alert: 0 }, "A"), false);
  assert.equal(isRed({ ok: 1999, warn: 1000, alert: 1000 }, "B"), false);
});
test("bangkokDate", () => assert.equal(bangkokDate(new Date("2026-12-22T17:00:00Z")), "2026-12-23"));
