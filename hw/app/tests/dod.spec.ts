// ชุดทดสอบ Playwright ครอบ Definition of Done (APP-SPEC หัวข้อ 11) ที่ค่าขอบจริง
import { test, expect, APIRequestContext, Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { execSync } from "node:child_process";
import path from "node:path";

const PASS = "Hw-test-pass";
const TEST_KEY = { "X-Test-Key": "hw-test-key" };
const MAX = 5 * 1024 * 1024;
const APP_DIR = path.resolve(__dirname, "..");

// ───── ตัวช่วย ─────
function crc32(buf: Buffer) {
  let c, crc = ~0;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return ~crc >>> 0;
}
function chunk(type: string, data: Buffer) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** PNG เทา (128) ขนาด w×h ที่ถูกต้องจริง */
function png(w = 128, h = 128, gray = 128) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w, gray)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const SMALL = png();
/** PNG ที่ขนาดไฟล์เป๊ะ = size ไบต์ (เติม chunk ancillary ก่อน IEND) */
function pngOfSize(size: number) {
  const base = png();
  const pad = size - base.length - 12; // 12 = หัว+crc ของ chunk
  const extra = chunk("tEXt", Buffer.alloc(pad, 0x61));
  const iend = base.subarray(base.length - 12);
  const out = Buffer.concat([base.subarray(0, base.length - 12), extra, iend]);
  if (out.length !== size) throw new Error(`size ${out.length} != ${size}`);
  return out;
}

type F = { name: string; buf?: Buffer };
async function submit(req: APIRequestContext, files: F[], urgent = false) {
  const fd = new FormData();
  for (const f of files) fd.append("files", new Blob([new Uint8Array(f.buf ?? SMALL)], { type: "image/png" }), f.name);
  if (urgent) fd.append("urgent", "1");
  return req.post("/api/batches", { multipart: fd });
}
const names = (n: number, prefix = "a8_f8_s8") => Array.from({ length: n }, (_, i) => ({ name: `${prefix}_${i}.png` }));

async function login(page: Page, user: string, password = PASS) {
  await page.context().clearCookies();
  await page.goto("/login");
  await page.getByTestId("login-username").fill(user);
  await page.getByTestId("login-password").fill(password);
  await page.getByTestId("login-submit").click();
}
async function loginOk(page: Page, user: string) {
  await login(page, user);
  await expect(page).not.toHaveURL(/\/login/);
}
async function reset(req: APIRequestContext) {
  const r = await req.post("/api/test/reset", { headers: TEST_KEY });
  expect(r.status()).toBe(200);
}
async function pause(req: APIRequestContext, paused: boolean) {
  const r = await req.post("/api/test/dispatcher", { headers: TEST_KEY, data: { paused } });
  expect(r.status()).toBe(200);
}
type Row = { item: string; unit: string; urgent: string; status: string; orig: string; seq: string; attempts: string; filename: string };
async function rows(page: Page): Promise<Row[]> {
  await page.goto("/results");
  return page.getByTestId("result-row").evaluateAll((els) => els.map((e) => ({
    item: e.getAttribute("data-item")!, unit: e.getAttribute("data-unit")!, urgent: e.getAttribute("data-urgent")!,
    status: e.getAttribute("data-status")!, orig: e.getAttribute("data-original-status")!,
    seq: e.getAttribute("data-seq")!, attempts: e.getAttribute("data-attempts")!,
    filename: (e.querySelector("h2")?.textContent ?? ""),
  })));
}
const FINAL = ["OK", "WARN", "ALERT", "INVALID", "ERROR"];
async function waitFinal(page: Page, count: number, timeoutMs: number) {
  const t0 = Date.now(); let r: Row[] = [];
  while (Date.now() - t0 < timeoutMs) {
    r = await rows(page);
    if (r.length === count && r.every((x) => FINAL.includes(x.status))) return r;
    await page.waitForTimeout(1500);
  }
  throw new Error(`ไม่ครบสถานะสุดท้ายใน ${timeoutMs}ms: ${JSON.stringify(r.map((x) => x.status))}`);
}

test.beforeEach(async ({ request }) => {
  await pause(request, false).catch(() => {});
  await reset(request);
});
test.afterEach(async ({ request }) => { await pause(request, false).catch(() => {}); });

// ───── 1. health ─────
test("DoD1 /api/health 200 {status:ok}", async ({ request }) => {
  const r = await request.get("/api/health");
  expect(r.status()).toBe(200);
  expect((await r.json()).status).toBe("ok");
});

// ───── 2. ล็อกอิน ─────
test("DoD2 ล็อกอินได้ 4 บัญชี · รหัสผิดเข้าไม่ได้", async ({ page }) => {
  for (const u of ["staff1", "staff2", "reviewer1", "admin1"]) await loginOk(page, u);
  for (const u of ["staff1", "admin1"]) {
    await login(page, u, "wrong-pass");
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByTestId("login-error")).toBeVisible();
  }
});

// ───── 3. R1–R4 (ตารางข้อ 7 แทร็ก A) ─────
test("DoD3 ตารางค่าขอบ R1–R4 ได้สถานะตรงทุกแถว", async ({ page }) => {
  const table: [string, string][] = [
    ["a3_f3_s3", "ALERT"], ["a4_f3_s3", "WARN"], ["a5_f3_s3", "WARN"], ["a7_f6_s6", "WARN"], ["a8_f6_s6", "OK"],
    ["a9_f6_s6", "OK"], ["a12_f12_s0", "ALERT"], ["a12_f12_s1", "WARN"], ["a12_f12_s2", "WARN"], ["a12_f12_s3", "OK"],
    ["a12_f12_s4", "OK"], ["a0_f0_s0", "INVALID"], ["a1_f0_s0", "ALERT"], ["a1_f1_s0", "ALERT"], ["a20_f18_s6", "OK"],
    ["a20_f19_s6", "OK"], ["a20_f20_s6", "INVALID"], ["a30_f15_s1", "INVALID"], ["cooler", "OK"],
  ];
  await loginOk(page, "staff1");
  // ชุดละ ≤ 30 อยู่แล้ว (19 รายการ)
  const r = await submit(page.request, table.map(([n]) => ({ name: `${n}.png` })));
  expect(r.status()).toBeLessThan(300);
  const got = await waitFinal(page, table.length, 60_000);
  for (const [n, want] of table) {
    const row = got.find((g) => g.filename.includes(`${n}.png`));
    expect(row, n).toBeTruthy();
    expect(row!.status, n).toBe(want);
  }
});

// ───── 4. G1 + G2 + 30 ใน 60 วิ ─────
test("DoD4 ชุด 30 รับและครบใน 60 วิ · 31 และ 0 ปฏิเสธทั้งชุด", async ({ page }) => {
  await loginOk(page, "staff1");
  const bad31 = await submit(page.request, names(31));
  expect(bad31.status()).toBeGreaterThanOrEqual(400);
  const bad0 = await submit(page.request, []);
  expect(bad0.status()).toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0); // ไม่บันทึกอะไรเลย

  const ok = await submit(page.request, names(30));
  expect(ok.status()).toBeLessThan(300);
  const got = await waitFinal(page, 30, 60_000);
  expect(got).toHaveLength(30);
});

test("DoD4b G2 ไฟล์ 5MB พอดีรับ · +1 ไบต์ปฏิเสธทั้งชุด · ไม่ใช่ภาพปฏิเสธ", async ({ page }) => {
  await loginOk(page, "staff1");
  const over = await submit(page.request, [{ name: "a8_f8_s8_ok.png" }, { name: "a8_f8_s8_big.png", buf: pngOfSize(MAX + 1) }]);
  expect(over.status()).toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0);

  const notImg = await submit(page.request, [{ name: "x.png", buf: Buffer.from("not an image") }]);
  expect(notImg.status()).toBeGreaterThanOrEqual(400);

  const exact = await submit(page.request, [{ name: "a8_f8_s8_exact.png", buf: pngOfSize(MAX) }]);
  expect(exact.status()).toBeLessThan(300);
  expect(await rows(page)).toHaveLength(1);
});

// ───── 5. ด่วน ─────
test("DoD5 ด่วน 5 รับ · 6 ปฏิเสธทั้งชุด · data-urgent ถูก", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  const six = await submit(page.request, names(6, "a8_f8_s8_u6"), true);
  expect(six.status()).toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0);

  expect((await submit(page.request, names(5, "a8_f8_s8_u5"), true)).status()).toBeLessThan(300);
  expect((await submit(page.request, names(2, "a8_f8_s8_n"), false)).status()).toBeLessThan(300);
  const got = await rows(page);
  expect(got.filter((r) => r.urgent === "true")).toHaveLength(5);
  expect(got.filter((r) => r.urgent === "false")).toHaveLength(2);
});

// ───── 6. G4 4:1 ─────
test("DoD6 หยุด dispatcher → ปกติ 10 + ด่วน 10 → เปิด → ด่วนติดกันไม่เกิน 4 ขณะมีปกติรอ", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  expect((await submit(page.request, names(10, "a8_f8_s8_norm"))).status()).toBeLessThan(300);
  expect((await submit(page.request, names(5, "a8_f8_s8_urgA"), true)).status()).toBeLessThan(300);
  expect((await submit(page.request, names(5, "a8_f8_s8_urgB"), true)).status()).toBeLessThan(300);
  await pause(page.request, false);
  const got = await waitFinal(page, 20, 90_000);
  const bySeq = got.filter((r) => r.seq !== "").sort((a, b) => +a.seq - +b.seq);
  expect(bySeq).toHaveLength(20);
  expect(bySeq.map((r) => +r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  let run = 0, normalLeft = 10;
  for (const r of bySeq) {
    if (r.urgent === "true") { run++; if (normalLeft > 0) expect(run, `seq ${r.seq}`).toBeLessThanOrEqual(4); }
    else { run = 0; normalLeft--; }
  }
  // 4:1 จริง: ด่วน 4 ตัวแรกก่อนปกติตัวแรก
  expect(bySeq.slice(0, 5).map((r) => r.urgent)).toEqual(["true", "true", "true", "true", "false"]);
});

// ───── 7. G5 ─────
test("DoD7 fail2 → attempts=3 สำเร็จ · poison → ERROR attempts=3", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, [{ name: "a8_f8_s8_fail2.png" }, { name: "a8_f8_s8_poison.png" }])).status()).toBeLessThan(300);
  const got = await waitFinal(page, 2, 120_000);
  const f = got.find((r) => r.filename.includes("fail2"))!;
  const p = got.find((r) => r.filename.includes("poison"))!;
  expect(f.attempts).toBe("3"); expect(f.status).not.toBe("ERROR");
  expect(p.attempts).toBe("3"); expect(p.status).toBe("ERROR");
});

// ───── 8. G6 ─────
test("DoD8 ค้าง 200 รับ · 201 ได้ 429 Retry-After 60 · ชุดด่วนยังรับ", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  for (let i = 0; i < 6; i++) expect((await submit(page.request, names(30, `a8_f8_s8_c${i}`))).status()).toBeLessThan(300); // 180
  expect((await submit(page.request, names(20, "a8_f8_s8_d"))).status()).toBeLessThan(300); // 200 พอดี
  const over = await submit(page.request, names(1, "a8_f8_s8_over"));
  expect(over.status()).toBe(429);
  expect(over.headers()["retry-after"]).toBe("60");
  expect(await rows(page)).toHaveLength(200); // ชุดที่ถูกปฏิเสธไม่ถูกบันทึก
  expect((await submit(page.request, names(5, "a8_f8_s8_urg"), true)).status()).toBeLessThan(300);
});

// ───── 9. override G8 ─────
test("DoD9 override: reviewer ได้ staff ไม่ได้ · เหตุผล 9 ปฏิเสธ 10 รับ · original-status คงอยู่", async ({ page, browser }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, [{ name: "a3_f3_s3_o1.png" }, { name: "a3_f3_s3_o2.png" }])).status()).toBeLessThan(300);
  await waitFinal(page, 2, 60_000);

  // staff ไม่เห็นปุ่ม และยิงตรงไม่ได้
  await page.goto("/results");
  await expect(page.getByTestId("override-open")).toHaveCount(0);
  const direct = await page.request.post("/api/items/override", {
    form: { item_id: "1", status: "OK", reason: "เหตุผลที่ยาวพอสมควร" }, maxRedirects: 0 });
  const after = await rows(page);
  expect(after.every((r) => r.status === "ALERT"), `staff ยิงตรง status=${direct.status()}`).toBe(true);

  await loginOk(page, "reviewer1");
  const reasonCases: [string, boolean][] = [["123456789", false], ["1234567890", true]];
  const targets = (await rows(page)).map((r) => r.item);
  for (let i = 0; i < reasonCases.length; i++) {
    const [reason, accept] = reasonCases[i];
    await page.goto("/results");
    const row = page.locator(`[data-testid="result-row"][data-item="${targets[i]}"]`);
    await row.getByTestId("override-open").click();
    await row.getByTestId("override-status").selectOption("OK");
    await row.getByTestId("override-reason").evaluate((el) => el.removeAttribute("minlength")); // ให้ฝั่งเซิร์ฟเวอร์ตัดสิน
    await row.getByTestId("override-reason").fill(reason);
    await row.getByTestId("override-submit").click();
    await page.waitForLoadState("networkidle");
    const now = (await rows(page)).find((r) => r.item === targets[i])!;
    if (accept) { expect(now.status).toBe("OK"); expect(now.orig).toBe("ALERT"); }
    else { expect(now.status).toBe("ALERT"); }
  }
  await page.goto("/results");
  const r0 = page.locator(`[data-testid="result-row"][data-item="${targets[0]}"]`);
  await r0.getByTestId("override-open").click();
  await r0.getByTestId("override-status").selectOption("WARN");
  await r0.getByTestId("override-reason").evaluate((el) => el.removeAttribute("minlength"));
  await r0.getByTestId("override-reason").fill("abcdefghi");
  await r0.getByTestId("override-submit").click();
  await expect(page.getByTestId("override-error")).toBeVisible();
});

// ───── 10. report / CSV ─────
test("DoD10 report-row data-ok-rate/data-alert และ CSV ตรงกัน", async ({ page }) => {
  await loginOk(page, "staff1");
  // U1: OK 3 · WARN 1 · ALERT 1 → 60.0 (เท่าเกณฑ์ A ไม่แดง) ; ตรวจ INVALID ไม่นับ
  const files = ["a8_f6_s6", "a9_f6_s6", "a12_f12_s3", "a4_f3_s3", "a3_f3_s3", "a0_f0_s0"].map((n) => ({ name: `${n}.png` }));
  expect((await submit(page.request, files)).status()).toBeLessThan(300);
  await waitFinal(page, 6, 60_000);
  await loginOk(page, "staff2");
  expect((await submit(page.request, [{ name: "a3_f3_s3_x.png" }, { name: "a8_f6_s6_x.png" }])).status()).toBeLessThan(300); // 50.0 → แดง
  await waitFinal(page, 2, 60_000);

  await loginOk(page, "reviewer1");
  await page.goto("/report");
  const rep = await page.getByTestId("report-row").evaluateAll((els) => els.map((e) => ({
    unit: e.getAttribute("data-unit")!, rate: e.getAttribute("data-ok-rate")!, alert: e.getAttribute("data-alert")!,
    total: e.getAttribute("data-total")!, ok: e.getAttribute("data-n-ok")!, warn: e.getAttribute("data-n-warn")!,
    al: e.getAttribute("data-n-alert")!, inv: e.getAttribute("data-n-invalid")!, err: e.getAttribute("data-n-error")!,
  })));
  const u1 = rep.find((r) => r.unit === "U1")!, u2 = rep.find((r) => r.unit === "U2")!;
  expect(Math.round(parseFloat(u1.rate) * 10)).toBe(600); // เทียบเป็นจำนวนเต็ม
  expect(u1.alert).toBe("ok"); // G10: เท่ากับเกณฑ์ไม่แดง
  expect(u1.total).toBe("6"); expect(u1.inv).toBe("1");
  expect(Math.round(parseFloat(u2.rate) * 10)).toBe(500);
  expect(u2.alert).toBe("red"); // G10 กำหนดค่านี้ตรงตัว

  const href = await page.getByTestId("report-export-csv").getAttribute("href");
  const text = href!.startsWith("data:")
    ? decodeURIComponent(href!.slice(href!.indexOf(",") + 1)).replace(/^﻿/, "")
    : await (await page.request.get(href!)).text();
  const lines = text.trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.replace(/^"|"$/g, "")));
  expect(lines[0]).toEqual(["date", "unit", "total", "ok", "warn", "alert", "invalid", "error", "ok_rate"]);
  for (const r of rep) {
    const l = lines.find((x) => x[1] === r.unit)!;
    expect(l.slice(2, 8)).toEqual([r.total, r.ok, r.warn, r.al, r.inv, r.err]);
    expect(Math.round(parseFloat(l[8]) * 10)).toBe(Math.round(parseFloat(r.rate) * 10));
  }
});

// ───── 11. สิทธิ์ G12 ─────
test("DoD11 staff2 ไม่เห็น U1 · staff1 เปิด /telemetry ไม่ได้ · admin1 ส่งงาน/แก้ผลไม่ได้", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(3, "a8_f8_s8_u1"))).status()).toBeLessThan(300);
  expect((await rows(page)).every((r) => r.unit === "U1")).toBe(true);

  await loginOk(page, "staff2");
  expect(await rows(page)).toHaveLength(0);

  await loginOk(page, "staff1");
  const resp = await page.goto("/telemetry");
  expect(/\/login/.test(page.url()) || resp?.status() === 403).toBe(true);
  await expect(page.getByTestId("telemetry-pending")).toHaveCount(0);

  await loginOk(page, "admin1");
  expect((await submit(page.request, names(1, "a8_f8_s8_adm"))).status()).toBeGreaterThanOrEqual(400);
  await page.goto("/telemetry");
  await expect(page.getByTestId("telemetry-pending")).toBeVisible();
  await page.goto("/results");
  await expect(page.getByTestId("override-open")).toHaveCount(0);
  await loginOk(page, "reviewer1");
  expect((await rows(page)).length).toBe(3); // reviewer เห็นทุก unit
});

// ───── 12. upstream 2 ที่ ─────
test("DoD12 ส่ง 30 → upstream-row 2 แถว data-count > 0 ทั้งคู่", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(30))).status()).toBeLessThan(300);
  await waitFinal(page, 30, 60_000);
  await loginOk(page, "admin1");
  await page.goto("/telemetry");
  const ups = await page.getByTestId("upstream-row").evaluateAll((els) => els.map((e) => +e.getAttribute("data-count")!));
  expect(ups).toHaveLength(2);
  expect(ups.every((c) => c > 0)).toBe(true);
});

// ───── 13. failover ─────
test("DoD13 หยุด mock-ai-1 → รอ 10 วิ → ส่ง 20 → ไม่มี ERROR ครบ 20", async ({ page }) => {
  test.setTimeout(240_000);
  const dc = (c: string) => execSync(`docker compose ${c}`, { cwd: APP_DIR, stdio: "pipe" });
  try {
    dc("stop mock-ai-1");
    await page.waitForTimeout(10_000);
    await loginOk(page, "staff1");
    expect((await submit(page.request, names(20))).status()).toBeLessThan(300);
    const got = await waitFinal(page, 20, 120_000);
    expect(got.filter((r) => r.status === "ERROR")).toHaveLength(0);
  } finally { dc("start mock-ai-1"); }
});

// ───── 14. BUG_MODE ─────
test("DoD14 BUG_MODE=0 ตามสเปก (BUG_MODE=1 ตรวจแยกด้วย rules)", async ({ page }) => {
  // ที่ค่าขอบ R1 T=10 ต้อง WARN และ T=19 ต้อง WARN ในโหมดปกติ (โหมด bug ทำให้ผิด)
  await loginOk(page, "staff1");
  expect((await submit(page.request, [{ name: "a4_f3_s3.png" }, { name: "a7_f6_s6.png" }, { name: "a8_f6_s6.png" }])).status()).toBeLessThan(300);
  const got = await waitFinal(page, 3, 60_000);
  const st = (n: string) => got.find((r) => r.filename.includes(n))!.status;
  expect(st("a4_f3_s3")).toBe("WARN");
  expect(st("a7_f6_s6")).toBe("WARN");
  expect(st("a8_f6_s6")).toBe("OK");
});
