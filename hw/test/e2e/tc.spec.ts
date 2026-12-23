// ชุดรัน Test Case ของ TEST-PLAN.md — แทร็ก B ข้อ 6 StormEye (43 เคส)
// ชื่อ test = รหัส TC เป๊ะ เพื่อให้จับคู่กับไฟล์วิดีโอ/GIF ได้ 1 : 1
// ไม่แตะ hw/app/tests/dod.spec.ts และ hw/app/tests/playwright.config.ts
// ภาพทุกใบสร้างด้วยสคริปต์ (S และ W ไม่อยู่ในชื่อไฟล์ เว็บต้องอ่านจากไฟล์จริง)
import { test, expect, APIRequestContext, Page } from "@playwright/test";
import { deflateSync } from "node:zlib";
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PASS = "Hw-test-pass";
const TEST_KEY = { "X-Test-Key": "hw-test-key" };
const MAX = 5 * 1024 * 1024;
const APP_DIR = path.resolve(__dirname, "..", "..", "app");
const NGINX_LOG = path.join(APP_DIR, "logs", "nginx_access.log");
const PROJECT = process.env.TC_PROJECT || "tcb";
const TAG = process.env.TC_TAG || "hw-42b-pnb19o";

// ───── ตัวช่วยสร้าง PNG ─────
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
/** PNG เทาล้วน (128,128,128) ขนาด w × h */
function png(w = 128, h = 128, gray = 128) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w, gray)]);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
/** PNG w × h ที่ `whiteRows` แถวบนเป็นสีขาว (255) ที่เหลือเทา (128) → W = whiteRows × w */
function pngWhiteRows(w: number, h: number, whiteRows: number) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 0;
  const white = Buffer.concat([Buffer.from([0]), Buffer.alloc(w, 255)]);
  const gray = Buffer.concat([Buffer.from([0]), Buffer.alloc(w, 128)]);
  const raw = Buffer.concat(Array.from({ length: h }, (_, y) => (y < whiteRows ? white : gray)));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const SMALL = png();
function pngOfSize(size: number) {
  const base = png();
  const pad = size - base.length - 12;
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
const names = (n: number, prefix = "p10") => Array.from({ length: n }, (_, i) => ({ name: `${prefix}_${i}.png` }));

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
type Row = {
  item: string; unit: string; urgent: string; status: string; orig: string;
  seq: string; attempts: string; filename: string; requestId: string; batch: string;
};
async function rows(page: Page): Promise<Row[]> {
  await page.goto("/results");
  return page.getByTestId("result-row").evaluateAll((els) => els.map((e) => ({
    item: e.getAttribute("data-item")!, unit: e.getAttribute("data-unit")!, urgent: e.getAttribute("data-urgent")!,
    status: e.getAttribute("data-status")!, orig: e.getAttribute("data-original-status")!,
    seq: e.getAttribute("data-seq")!, attempts: e.getAttribute("data-attempts")!,
    requestId: e.getAttribute("data-request-id")!, batch: e.getAttribute("data-batch")!,
    filename: (e.querySelector("h2")?.textContent ?? ""),
  })));
}
const FINAL = ["OK", "WARN", "ALERT", "INVALID", "ERROR"];
async function waitFinal(page: Page, count: number, timeoutMs: number) {
  const t0 = Date.now(); let r: Row[] = [];
  while (Date.now() - t0 < timeoutMs) {
    r = await rows(page);
    if (r.length === count && r.every((x) => FINAL.includes(x.status))) return r;
    await page.waitForTimeout(1200);
  }
  throw new Error(`ไม่ครบสถานะสุดท้ายใน ${timeoutMs}ms: ${JSON.stringify(r.map((x) => x.status))}`);
}
/**
 * ส่งงานผ่านหน้าเว็บจริง · ถ้าหน้า /submit ใช้ไม่ได้ (ข้อบกพร่อง BUG-NEW-1) จะถอยไปใช้
 * `POST /api/batches` ด้วยคุกกี้เดียวกัน แล้วบันทึกไว้ว่าใช้เส้นทางใด
 */
async function uiSubmit(page: Page, files: F[], urgent = false) {
  await page.goto("/submit");
  await page.getByTestId("submit-files").setInputFiles(files.map((f) => ({
    name: f.name,
    mimeType: /\.jpe?g$/i.test(f.name) ? "image/jpeg" : "image/png",
    buffer: f.buf ?? SMALL,
  })));
  if (urgent) await page.getByTestId("submit-urgent").check();
  await page.getByTestId("submit-send").click();
  await page.waitForURL(/\/results|error=/, { timeout: 60_000 }).catch(() => {});
  if (/error=/.test(page.url())) {
    const msg = await page.getByTestId("submit-error").innerText().catch(() => "(ไม่มีข้อความ)");
    console.log(`[BUG-NEW-1] ส่งผ่านหน้า /submit ไม่สำเร็จ: ${msg} → ถอยไปใช้ POST /api/batches`);
    const r = await submit(page.request, files, urgent);
    expect(r.status(), "API /api/batches ต้องรับชุดงาน").toBeLessThan(300);
  }
  await page.waitForTimeout(400);
}
async function submitDrain(page: Page, files: F[], tries = 90) {
  for (let i = 0; i < tries; i++) {
    const r = await submit(page.request, files);
    if (r.status() < 300) return r;
    if (r.status() !== 429) throw new Error(`ส่งไม่สำเร็จ HTTP ${r.status()}`);
    await page.waitForTimeout(2000);
  }
  throw new Error("ส่งไม่สำเร็จเพราะคิวเต็มตลอด");
}
async function oneImage(page: Page, file: F, expected: string) {
  await loginOk(page, "staff1");
  await uiSubmit(page, [file]);
  const got = await waitFinal(page, 1, 90_000);
  expect(got[0].status, `${file.name} ควรได้ ${expected}`).toBe(expected);
  expect(got[0].status, "ต้องไม่เป็น ERROR").not.toBe("ERROR");
  await page.waitForTimeout(700);
}
function logSize() { try { return fs.statSync(NGINX_LOG).size; } catch { return 0; } }
function logSince(offset: number) {
  try {
    const fd = fs.openSync(NGINX_LOG, "r");
    const size = fs.fstatSync(fd).size;
    const buf = Buffer.alloc(Math.max(0, size - offset));
    if (buf.length) fs.readSync(fd, buf, 0, buf.length, offset);
    fs.closeSync(fd);
    return buf.toString("utf8").split(/\r?\n/).filter(Boolean);
  } catch { return []; }
}
const dc = (c: string) => execSync(`docker compose -p ${PROJECT} ${c}`, { cwd: APP_DIR, stdio: "pipe" }).toString();

test.beforeEach(async ({ request }) => {
  await pause(request, false).catch(() => {});
  await reset(request);
});
test.afterEach(async ({ request }) => { await pause(request, false).catch(() => {}); });

// ══════════ 2.1 Test Case ขั้นต่ำของไฟล์โจทย์ (19 ข้อ) ══════════
test("TC-R1-1", async ({ page }) => { await oneImage(page, { name: "p39.png" }, "WARN"); });
test("TC-R1-2", async ({ page }) => { await oneImage(page, { name: "p40.png" }, "WARN"); });
test("TC-R1-3", async ({ page }) => { await oneImage(page, { name: "p41.png" }, "WARN"); });
test("TC-R1-4", async ({ page }) => { await oneImage(page, { name: "p69.png" }, "WARN"); });
test("TC-R1-5", async ({ page }) => { await oneImage(page, { name: "p70.png" }, "ALERT"); });
test("TC-R1-6", async ({ page }) => { await oneImage(page, { name: "p71.png" }, "ALERT"); });
test("TC-R2-1", async ({ page }) => { await oneImage(page, { name: "p34.png" }, "OK"); });
test("TC-R2-2", async ({ page }) => { await oneImage(page, { name: "p35.png" }, "WARN"); });
test("TC-R2-3", async ({ page }) => { await oneImage(page, { name: "p36.png" }, "WARN"); });
test("TC-R3-1", async ({ page }) => { await oneImage(page, { name: "p10_w59.png", buf: pngWhiteRows(100, 100, 59) }, "OK"); });
test("TC-R3-2", async ({ page }) => { await oneImage(page, { name: "p10_w60.png", buf: pngWhiteRows(100, 100, 60) }, "OK"); });
test("TC-R3-3", async ({ page }) => { await oneImage(page, { name: "p10_w61.png", buf: pngWhiteRows(100, 100, 61) }, "INVALID"); });
test("TC-R4-1", async ({ page }) => { await oneImage(page, { name: "p10_s99.png", buf: png(99, 128) }, "INVALID"); });
test("TC-R4-2", async ({ page }) => { await oneImage(page, { name: "p10_s100.png", buf: png(100, 128) }, "OK"); });
test("TC-R4-3", async ({ page }) => { await oneImage(page, { name: "p10_s101.png", buf: png(101, 128) }, "OK"); });
test("TC-PRI-1", async ({ page }) => { await oneImage(page, { name: "p90_w61.png", buf: pngWhiteRows(100, 100, 61) }, "INVALID"); });
test("TC-PRI-2", async ({ page }) => { await oneImage(page, { name: "p90_s99.png", buf: png(99, 128) }, "INVALID"); });

test("TC-SUM-1", async ({ page }) => {
  await loginOk(page, "staff1");
  await uiSubmit(page, [{ name: "p10.png" }, { name: "p45.png" }, { name: "p72.png" }, { name: "p90.png" }]);
  const got = await waitFinal(page, 4, 90_000);
  expect(got.filter((r) => r.status === "OK")).toHaveLength(1);
  expect(got.filter((r) => r.status === "WARN")).toHaveLength(1);
  expect(got.filter((r) => r.status === "ALERT")).toHaveLength(2);
  await page.goto("/results");
  await page.getByTestId("batch-open").first().click();
  await expect(page.getByTestId("batch-summary")).toBeVisible();
  const counts = Object.fromEntries(await page.getByTestId("batch-status-count").evaluateAll(
    (els) => els.map((e) => [e.getAttribute("data-status")!, +e.getAttribute("data-count")!])));
  expect(counts.OK).toBe(1);
  expect(counts.WARN).toBe(1);
  expect(counts.ALERT).toBe(2);
  const top = await page.getByTestId("batch-top-item").evaluateAll((els) => els.map((e) => ({
    p: +e.getAttribute("data-p-pct")!, text: (e.textContent ?? "").trim(),
  })));
  expect(top.map((t) => t.p), "3 อันดับแรกต้องเรียง p_pct มาก→น้อย").toEqual([90, 72, 45]);
  expect(top.every((t) => t.text.length > 0), "ต้องแสดง summary_th").toBe(true);
  await page.waitForTimeout(700);
});

test("TC-MOCK-1", async ({ page }) => { await oneImage(page, { name: "house.png" }, "OK"); });

// ══════════ 2.2 กติกากลาง G1–G12 (12 ข้อ) ══════════
test("TC-G1-1", async ({ page }) => {
  await loginOk(page, "staff1");
  const bad31 = await submit(page.request, names(31, "p10_n"));
  expect(bad31.status(), "ชุด 31 ต้องถูกปฏิเสธ").toBeGreaterThanOrEqual(400);
  const bad0 = await submit(page.request, []);
  expect(bad0.status(), "ชุด 0 ต้องถูกปฏิเสธ").toBeGreaterThanOrEqual(400);
  expect(await rows(page), "ชุดที่ถูกปฏิเสธต้องไม่บันทึกแถวใด").toHaveLength(0);
  const t0 = Date.now();
  expect((await submit(page.request, names(30, "p10_n"))).status()).toBeLessThan(300);
  const got = await waitFinal(page, 30, 60_000);
  const elapsed = (Date.now() - t0) / 1000;
  console.log(`[TC-G1-1] 30 รายการได้สถานะสุดท้ายใน ${elapsed.toFixed(1)} วินาที`);
  expect(got.filter((r) => r.status === "ERROR"), "ต้องไม่มีแถว ERROR").toHaveLength(0);
  expect(elapsed).toBeLessThanOrEqual(60);
});

test("TC-G2-1", async ({ page }) => {
  await loginOk(page, "staff1");
  const over = await submit(page.request, [{ name: "p10_ok.png" }, { name: "p10_big.png", buf: pngOfSize(MAX + 1) }]);
  expect(over.status(), "ชุดที่มีไฟล์ 5MiB+1 ต้องถูกปฏิเสธทั้งชุด").toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0);
  const notImg = await submit(page.request, [{ name: "x.png", buf: Buffer.from("not an image") }]);
  expect(notImg.status(), "ไฟล์ที่ไม่ใช่ภาพต้องถูกปฏิเสธ").toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0);
  const exact = await submit(page.request, [{ name: "p10_exact.png", buf: pngOfSize(MAX) }]);
  expect(exact.status(), "ไฟล์ 5 MiB พอดีต้องรับ").toBeLessThan(300);
  expect(await rows(page)).toHaveLength(1);
  await page.waitForTimeout(700);
});

test("TC-G3-1", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  const six = await submit(page.request, names(6, "p10_u6"), true);
  expect(six.status(), "ชุดด่วน 6 ต้องถูกปฏิเสธ").toBeGreaterThanOrEqual(400);
  expect(await rows(page)).toHaveLength(0);
  expect((await submit(page.request, names(5, "p10_u5"), true)).status()).toBeLessThan(300);
  expect((await submit(page.request, names(2, "p10_n"), false)).status()).toBeLessThan(300);
  const got = await rows(page);
  expect(got.filter((r) => r.urgent === "true")).toHaveLength(5);
  expect(got.filter((r) => r.urgent === "false")).toHaveLength(2);
  await page.waitForTimeout(700);
});

test("TC-G4-1", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  expect((await submit(page.request, names(10, "p10_norm"))).status()).toBeLessThan(300);
  expect((await submit(page.request, names(5, "p10_urgA"), true)).status()).toBeLessThan(300);
  expect((await submit(page.request, names(5, "p10_urgB"), true)).status()).toBeLessThan(300);
  await pause(page.request, false);
  const got = await waitFinal(page, 20, 120_000);
  const bySeq = got.filter((r) => r.seq !== "").sort((a, b) => +a.seq - +b.seq);
  expect(bySeq).toHaveLength(20);
  expect(bySeq.map((r) => +r.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
  let run = 0, normalLeft = 10;
  for (const r of bySeq) {
    if (r.urgent === "true") { run++; if (normalLeft > 0) expect(run, `seq ${r.seq}`).toBeLessThanOrEqual(4); }
    else { run = 0; normalLeft--; }
  }
  expect(bySeq.slice(0, 5).map((r) => r.urgent)).toEqual(["true", "true", "true", "true", "false"]);
  await page.waitForTimeout(700);
});

test("TC-G5-1", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, [
    { name: "p10_fail2.png" }, { name: "p10_poison.png" }, { name: "p10_ok.png" },
  ])).status()).toBeLessThan(300);
  const got = await waitFinal(page, 3, 180_000);
  const f = got.find((r) => r.filename.includes("fail2"))!;
  const p = got.find((r) => r.filename.includes("poison"))!;
  const o = got.find((r) => r.filename.includes("_ok"))!;
  expect(f.attempts, "fail2 ต้องลอง 3 ครั้ง").toBe("3");
  expect(f.status, "fail2 สุดท้ายต้องไม่ใช่ ERROR").not.toBe("ERROR");
  expect(p.attempts, "poison ต้องหยุดที่ 3 ครั้ง").toBe("3");
  expect(p.status).toBe("ERROR");
  expect(o.status).toBe("OK");
  await page.waitForTimeout(700);
});

test("TC-G6-1", async ({ page }) => {
  await loginOk(page, "staff1");
  await pause(page.request, true);
  for (let i = 0; i < 6; i++) expect((await submit(page.request, names(30, `p10_c${i}`))).status()).toBeLessThan(300);
  expect((await submit(page.request, names(20, "p10_d"))).status()).toBeLessThan(300); // P = 200
  const over = await submit(page.request, names(1, "p10_over"));
  expect(over.status(), "รายการที่ 201 ต้องได้ 429").toBe(429);
  expect(over.headers()["retry-after"]).toBe("60");
  expect(await rows(page), "ชุดที่ถูกปฏิเสธต้องไม่ถูกบันทึก").toHaveLength(200);
  expect((await submit(page.request, names(5, "p10_urg"), true)).status(), "ชุดด่วนยังต้องรับ").toBeLessThan(300);
  const nine = await submit(page.request, names(9, "p10_nine"));
  expect(nine.status()).toBe(429);
  expect(nine.headers()["retry-after"], "max(60, ceil(9/8)*60) = 120").toBe("120");
  await page.waitForTimeout(700);
});

test("TC-G7-1", async ({ page }) => {
  await loginOk(page, "staff1");
  await uiSubmit(page, [{ name: "p36_g7.png" }, { name: "p70_g7.png" }]);
  const got = await waitFinal(page, 2, 90_000);
  expect(got.find((r) => r.filename.includes("p36_g7"))!.status, "R2 ยก OK ขึ้นเป็น WARN").toBe("WARN");
  expect(got.find((r) => r.filename.includes("p70_g7"))!.status).toBe("ALERT");
  await page.waitForTimeout(700);
});

test("TC-G8-1", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, [
    { name: "p90_o1.png" }, { name: "p90_o2.png" }, { name: "p90_o3.png" },
  ])).status()).toBeLessThan(300);
  const base = await waitFinal(page, 3, 90_000);
  expect(base.every((r) => r.status === "ALERT")).toBe(true);
  const direct = await page.request.post("/api/items/override", {
    form: { item_id: "1", status: "OK", reason: "เหตุผลที่ยาวพอสมควร" }, maxRedirects: 0,
  });
  const afterDirect = await rows(page);
  expect(afterDirect.every((r) => r.status === "ALERT"), `staff ยิงตรงได้ HTTP ${direct.status()}`).toBe(true);
  expect(direct.status(), "staff ต้องได้ 403").toBe(403);

  await loginOk(page, "reviewer1");
  const targets = (await rows(page)).map((r) => r.item);
  await page.goto("/results");
  let row = page.locator(`[data-testid="result-row"][data-item="${targets[0]}"]`);
  await row.getByTestId("override-open").click();
  await row.getByTestId("override-status").selectOption("OK");
  await row.getByTestId("override-reason").evaluate((el) => el.removeAttribute("minlength"));
  await row.getByTestId("override-reason").fill("123456789");
  await row.getByTestId("override-submit").click();
  await page.waitForLoadState("load");
  await expect(page.getByTestId("override-error")).toBeVisible();
  expect((await rows(page)).find((r) => r.item === targets[0])!.status).toBe("ALERT");
  for (const [i, reason] of [[1, "1234567890"], [2, "12345678901"]] as [number, string][]) {
    await page.goto("/results");
    row = page.locator(`[data-testid="result-row"][data-item="${targets[i]}"]`);
    await row.getByTestId("override-open").click();
    await row.getByTestId("override-status").selectOption("OK");
    await row.getByTestId("override-reason").evaluate((el) => el.removeAttribute("minlength"));
    await row.getByTestId("override-reason").fill(reason);
    await row.getByTestId("override-submit").click();
    await page.waitForLoadState("load");
    const now = (await rows(page)).find((r) => r.item === targets[i])!;
    expect(now.status, `เหตุผล ${reason.length} ตัวอักษร`).toBe("OK");
    expect(now.orig, "data-original-status ต้องเก็บสถานะเดิม").toBe("ALERT");
  }
  await page.waitForTimeout(700);
});

test("TC-G9-1", async ({ page }) => {
  await loginOk(page, "staff1");
  // U1: OK 1 · ALERT 1 · INVALID 1 · ERROR 1 → total 4 · ok-rate = 1/2 = 50.0
  expect((await submit(page.request, [
    { name: "p10.png" }, { name: "p90.png" },
    { name: "p10_s99.png", buf: png(99, 128) }, { name: "p10_poison.png" },
  ])).status()).toBeLessThan(300);
  const got = await waitFinal(page, 4, 180_000);
  expect(got.filter((r) => r.status === "OK")).toHaveLength(1);
  expect(got.filter((r) => r.status === "INVALID")).toHaveLength(1);
  expect(got.filter((r) => r.status === "ERROR")).toHaveLength(1);

  await loginOk(page, "reviewer1");
  await page.goto("/report");
  const read = async () => page.getByTestId("report-row").evaluateAll((els) => els.map((e) => ({
    unit: e.getAttribute("data-unit")!, rate: e.getAttribute("data-ok-rate")!, total: e.getAttribute("data-total")!,
  })));
  let u1 = (await read()).find((r) => r.unit === "U1")!;
  expect(u1.rate, "ก่อนแก้ผล").toBe("50.0");
  expect(u1.total).toBe("4");

  const alertItem = got.find((r) => r.status === "ALERT")!.item;
  await page.goto("/results");
  const row = page.locator(`[data-testid="result-row"][data-item="${alertItem}"]`);
  await row.getByTestId("override-open").click();
  await row.getByTestId("override-status").selectOption("OK");
  await row.getByTestId("override-reason").fill("แก้ตามการตรวจซ้ำของผู้ตรวจทาน");
  await row.getByTestId("override-submit").click();
  await page.waitForLoadState("load");
  await page.goto("/report");
  u1 = (await read()).find((r) => r.unit === "U1")!;
  expect(u1.rate, "หลังแก้ผล").toBe("100.0");

  await page.goto("/report?date=2020-01-01");
  const empty = await read();
  expect(empty.every((r) => r.rate === "NA"), `วันว่างต้องเป็น NA ได้ ${JSON.stringify(empty)}`).toBe(true);
  await page.waitForTimeout(700);
});

test("TC-G10-1", async ({ page, request }) => {
  // หมายเหตุ: อัตรา 49.9 / 50.1 เป๊ะ ต้องใช้รายการหลักร้อยต่อหน่วย (ไม่มีเศษส่วนเล็กที่ปัดได้ตรง)
  // รอบนี้ใช้ชุดเล็กที่คำนวณได้ตรงและคร่อมเส้น 50.0 ทั้งสองฝั่ง — บันทึกส่วนต่างไว้ใน TEST-REPORT.md
  const mk = (ok: number, warn: number, alert: number, tag: string): F[] => [
    ...Array(ok).fill("p10"), ...Array(warn).fill("p45"), ...Array(alert).fill("p90"),
  ].map((n, i) => ({ name: `${n}_${tag}${i}.png` }));
  const cases: [string, F[], string, string][] = [
    ["ต่ำกว่า 50.0", mk(12, 7, 6, "ga"), "48.0", "red"],
    ["เท่ากับ 50.0", mk(2, 1, 1, "gb"), "50.0", "none"],
    ["สูงกว่า 50.0", mk(13, 6, 6, "gc"), "52.0", "none"],
  ];
  for (const [label, files, rate, alert] of cases) {
    await reset(request);
    await loginOk(page, "staff1");
    expect((await submit(page.request, files)).status()).toBeLessThan(300);
    await waitFinal(page, files.length, 120_000);
    await loginOk(page, "reviewer1");
    await page.goto("/report");
    const u1 = (await page.getByTestId("report-row").evaluateAll((els) => els.map((e) => ({
      unit: e.getAttribute("data-unit")!, rate: e.getAttribute("data-ok-rate")!, alert: e.getAttribute("data-alert")!,
    })))).find((r) => r.unit === "U1")!;
    expect(u1.rate, label).toBe(rate);
    expect(u1.alert, `${label} · data-alert ต้องเป็น red/none เป๊ะ`).toBe(alert);
    await page.waitForTimeout(500);
  }
});

test("TC-G11-1", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, [
    { name: "p10.png" }, { name: "p45.png" }, { name: "p90.png" },
    { name: "p10_s99.png", buf: png(99, 128) }, { name: "p34.png" },
  ])).status()).toBeLessThan(300);
  await waitFinal(page, 5, 90_000);
  await loginOk(page, "staff2");
  expect((await submit(page.request, [{ name: "p90_x.png" }, { name: "p10_x.png" }])).status()).toBeLessThan(300);
  await waitFinal(page, 2, 90_000);

  await loginOk(page, "reviewer1");
  await page.goto("/report");
  const rep = await page.getByTestId("report-row").evaluateAll((els) => els.map((e) => ({
    unit: e.getAttribute("data-unit")!, rate: e.getAttribute("data-ok-rate")!,
    total: e.getAttribute("data-total")!, ok: e.getAttribute("data-n-ok")!, warn: e.getAttribute("data-n-warn")!,
    al: e.getAttribute("data-n-alert")!, inv: e.getAttribute("data-n-invalid")!, err: e.getAttribute("data-n-error")!,
  })));
  const href = await page.getByTestId("report-export-csv").getAttribute("href");
  const text = href!.startsWith("data:")
    ? decodeURIComponent(href!.slice(href!.indexOf(",") + 1)).replace(/^﻿/, "")
    : await (await page.request.get(href!)).text();
  const lines = text.trim().split(/\r?\n/).map((l) => l.split(",").map((c) => c.replace(/^"|"$/g, "")));
  expect(lines[0]).toEqual(["date", "unit", "total", "ok", "warn", "alert", "invalid", "error", "ok_rate"]);
  expect(rep.length).toBeGreaterThan(0);
  for (const r of rep) {
    const l = lines.find((x) => x[1] === r.unit)!;
    expect(l, `CSV ต้องมีแถว ${r.unit}`).toBeTruthy();
    expect(l.slice(2, 9)).toEqual([r.total, r.ok, r.warn, r.al, r.inv, r.err, r.rate]);
  }
  await page.waitForTimeout(700);
});

test("TC-G12-1", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(2, "p10_u1"))).status()).toBeLessThan(300);
  await loginOk(page, "staff2");
  expect((await submit(page.request, names(2, "p10_u2"))).status()).toBeLessThan(300);
  const asStaff2 = await rows(page);
  expect(asStaff2.every((r) => r.unit === "U2"), "staff2 ต้องไม่เห็น U1").toBe(true);
  expect(asStaff2).toHaveLength(2);
  await loginOk(page, "staff1");
  const resp = await page.goto("/telemetry");
  expect(/\/login/.test(page.url()) || resp?.status() === 403, "staff1 ต้องเปิด /telemetry ไม่ได้").toBe(true);
  await expect(page.getByTestId("telemetry-pending")).toHaveCount(0);
  await loginOk(page, "admin1");
  expect((await submit(page.request, names(1, "p10_adm"))).status(), "admin ส่งงานไม่ได้").toBeGreaterThanOrEqual(400);
  await page.goto("/results");
  await expect(page.getByTestId("override-open"), "admin ต้องไม่มีปุ่มแก้ผล").toHaveCount(0);
  const adminResults = await page.getByTestId("result-row").count();
  await loginOk(page, "reviewer1");
  const all = await rows(page);
  expect(new Set(all.map((r) => r.unit))).toEqual(new Set(["U1", "U2"]));
  await page.goto("/report");
  await expect(page.getByTestId("report-row").first()).toBeVisible();
  expect(adminResults, `แผนกำหนดว่า admin1 ต้องเปิด /results ไม่ได้ แต่เห็น ${adminResults} แถว`).toBe(0);
  await page.waitForTimeout(700);
});

// ══════════ 2.3 ระบบและหลักฐาน (4 ข้อ) ══════════
test("TC-ENV-1", async ({ page }) => {
  const check = async (url: string) => {
    await page.goto(url);
    const stamp = await page.getByTestId("build-stamp").first().innerText();
    const parts = stamp.split("·").map((s) => s.trim());
    expect(parts.length, `${url} · build-stamp = ${stamp}`).toBeGreaterThanOrEqual(4);
    expect(parts[0], `${url} ต้องเป็น ${TAG} ไม่ใช่ค่า default ของ docker-compose.yml`).toBe(TAG);
    expect(parts[1], `${url} ต้องเป็นโหมด mock`).toBe("mock");
    expect(parts[2].length, `${url} short commit ต้องไม่ว่าง`).toBeGreaterThan(0);
    expect(parts[3], `${url} ต้องมีเวลา UTC`).toMatch(/\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/);
  };
  await page.context().clearCookies();
  await check("/login");
  await loginOk(page, "staff1");
  await check("/submit");
  await check("/results");
  await loginOk(page, "reviewer1");
  await check("/report");
  await loginOk(page, "admin1");
  await check("/telemetry");
  await page.waitForTimeout(700);
});

test("TC-UP-1", async ({ page }) => {
  const off = logSize();
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(30, "p10_up1"))).status()).toBeLessThan(300);
  await waitFinal(page, 30, 90_000);
  await loginOk(page, "admin1");
  await page.goto("/telemetry");
  const ups = await page.getByTestId("upstream-row").evaluateAll((els) => els.map((e) => ({
    name: e.getAttribute("data-upstream")!, count: +e.getAttribute("data-count")!,
  })));
  expect(ups).toHaveLength(2);
  expect(ups.every((u) => u.count > 0), `data-count: ${JSON.stringify(ups)}`).toBe(true);
  const addrs = new Set(logSince(off).map((l) => l.split("|")[2]).filter((a) => a && a !== "-"));
  console.log(`[TC-UP-1] upstream ในล็อก: ${[...addrs].join(", ")}`);
  expect(addrs.size, "ไฟล์ล็อกต้องมี upstream อย่างน้อย 2 ที่อยู่").toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(700);
});

test("TC-UP-2", async ({ page }) => {
  test.setTimeout(300_000);
  try {
    dc("stop mock-ai-1");
    await page.waitForTimeout(10_000);
    await loginOk(page, "staff1");
    expect((await submit(page.request, names(20, "p10_fo"))).status()).toBeLessThan(300);
    const got = await waitFinal(page, 20, 180_000);
    expect(got.filter((r) => r.status === "ERROR"), "ต้องไม่มี ERROR").toHaveLength(0);
    await loginOk(page, "admin1");
    await page.goto("/telemetry");
    const ups = await page.getByTestId("upstream-row").evaluateAll((els) => els.map((e) => ({
      name: e.getAttribute("data-upstream")!, state: e.getAttribute("data-state")!, count: +e.getAttribute("data-count")!,
    })));
    console.log(`[TC-UP-2] ${JSON.stringify(ups)}`);
    expect(ups.find((u) => u.name === "mock-ai-1")!.state, "mock-ai-1 ต้องแสดง down").toBe("down");
    await page.waitForTimeout(700);
  } finally { dc("start mock-ai-1"); }
});

test("TC-BUG-1", async ({ page }) => {
  // รันเฉพาะรอบที่เปิดเว็บด้วย BUG_MODE=1 แล้ว (ระยะ D5) — ผลดิบอยู่ที่ hw/test/evidence/bughunt/
  test.skip(process.env.TC_BUG_MODE !== "1", "ต้องเปิดเว็บด้วย BUG_MODE=1 ก่อน (ดู BUG-HUNT.md)");
  const found: string[] = [];
  await loginOk(page, "staff1");
  // บั๊ก 1 · R1 เส้น p_pct = 70
  await uiSubmit(page, [{ name: "p69.png" }, { name: "p70.png" }, { name: "p71.png" }]);
  const r1 = await waitFinal(page, 3, 90_000);
  const st = (n: string) => r1.find((r) => r.filename.includes(n))!.status;
  console.log(`[TC-BUG-1] R1: p69=${st("p69")} p70=${st("p70")} p71=${st("p71")}`);
  if (st("p70") !== "ALERT") found.push(`R1 เส้น p_pct=70 ผิด: p70 ได้ ${st("p70")} แทน ALERT`);
  // บั๊ก 2 · G3 เพดานชุดด่วน
  await reset(page.request);
  await pause(page.request, true);
  const six = await submit(page.request, names(6, "p10_bu"), true);
  const sixRows = (await rows(page)).length;
  console.log(`[TC-BUG-1] G3: ชุดด่วน 6 → HTTP ${six.status()} · แถวใน /results = ${sixRows}`);
  if (six.status() < 400) found.push(`G3 เพดานชุดด่วนผิด: ชุด 6 ถูกรับ (HTTP ${six.status()} · ${sixRows} แถว)`);
  // บั๊ก 3 · G6 เพดานคิวปกติ
  await reset(page.request);
  await pause(page.request, true);
  for (let i = 0; i < 6; i++) await submit(page.request, names(30, `p10_bc${i}`));
  await submit(page.request, names(20, "p10_bd"));
  const over = await submit(page.request, names(1, "p10_bover"));
  const overRows = (await rows(page)).length;
  console.log(`[TC-BUG-1] G6: รายการที่ 201 → HTTP ${over.status()} · Retry-After=${over.headers()["retry-after"] ?? "-"} · แถว=${overRows}`);
  if (over.status() !== 429) found.push(`G6 เพดานคิวปกติผิด: รายการที่ 201 ถูกรับ (HTTP ${over.status()} · ${overRows} แถว)`);
  console.log(`[TC-BUG-1] จับได้ ${found.length} กติกา:\n${found.join("\n")}`);
  expect(found.length, `ต้องพบกติกาที่ผิดอย่างน้อย 3 ข้อ · พบ: ${JSON.stringify(found)}`).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(900);
});

// ══════════ 2.4 จากระยะสำรวจและการตรวจไขว้ (8 ข้อ) ══════════
test("TC-DSP-1", async ({ page }) => {
  // สามภาพชื่อขึ้นต้น p10 เหมือนกัน ต่างกันเฉพาะคุณสมบัติของไฟล์ → เว็บต้องอ่าน S และ W จากไฟล์จริง
  await loginOk(page, "staff1");
  await uiSubmit(page, [
    { name: "p10_s99.png", buf: png(99, 128) },
    { name: "p10_w61.png", buf: pngWhiteRows(100, 100, 61) },
    { name: "p10_plain.png" },
  ]);
  const got = await waitFinal(page, 3, 90_000);
  expect(got.find((r) => r.filename.includes("p10_s99"))!.status).toBe("INVALID");
  expect(got.find((r) => r.filename.includes("p10_w61"))!.status).toBe("INVALID");
  expect(got.find((r) => r.filename.includes("p10_plain"))!.status).toBe("OK");
  expect(got.filter((r) => r.status === "ERROR"), "ต้องไม่มี ERROR").toHaveLength(0);
  expect(got.map((r) => r.attempts), "ต้องไม่มีการลองซ้ำ").toEqual(["1", "1", "1"]);
  await page.waitForTimeout(700);
});

test("TC-SUM-2", async ({ page }) => {
  await loginOk(page, "staff1");
  await uiSubmit(page, [{ name: "p72_a.png" }, { name: "p72_b.png" }, { name: "p45.png" }, { name: "p10.png" }]);
  await waitFinal(page, 4, 90_000);
  await page.goto("/results");
  await page.getByTestId("batch-open").first().click();
  await expect(page.getByTestId("batch-summary")).toBeVisible();
  const top = await page.getByTestId("batch-top-item").evaluateAll((els) => els.map((e) => ({
    p: +e.getAttribute("data-p-pct")!, seq: +e.getAttribute("data-seq")!,
  })));
  expect(top.map((t) => t.p), "p เท่ากันต้องมาก่อน p45").toEqual([72, 72, 45]);
  expect(top[0].seq, "p_pct เท่ากัน ต้องเรียงตาม data-seq จากน้อยไปมาก").toBeLessThan(top[1].seq);
  await page.waitForTimeout(700);
});

test("TC-SEC-1", async ({ page }) => {
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(3, "p10_sec"))).status()).toBeLessThan(300);
  await waitFinal(page, 3, 90_000);
  const anon = page.request;
  const results: { route: string; key: string; status: number; rowsAfter: number }[] = [];
  const probes: [string, Record<string, string>][] = [
    ["/api/test/reset", {}],
    ["/api/test/reset", { "X-Test-Key": "wrong-key" }],
    ["/api/test?action=reset", {}],
    ["/api/test?action=reset", { "X-Test-Key": "wrong-key" }],
  ];
  for (const [route, headers] of probes) {
    const r = await anon.post(route, { headers, data: {} });
    const after = (await rows(page)).length;
    results.push({ route, key: headers["X-Test-Key"] ?? "(ไม่ใส่)", status: r.status(), rowsAfter: after });
  }
  console.log(`[TC-SEC-1] ${JSON.stringify(results, null, 1)}`);
  for (const r of results) {
    expect([401, 403, 404], `${r.route} key=${r.key} ได้ ${r.status}`).toContain(r.status);
    expect(r.rowsAfter, `${r.route} key=${r.key} ล้างข้อมูลไปแล้ว`).toBe(3);
  }
  await page.waitForTimeout(700);
});

test("TC-TEL-1", async ({ page }) => {
  test.setTimeout(300_000);
  await loginOk(page, "staff1");
  await pause(page.request, true);
  for (let i = 0; i < 6; i++) expect((await submit(page.request, names(30, `p10_t${i}`))).status()).toBeLessThan(300);
  expect((await submit(page.request, names(20, "p10_t6"))).status()).toBeLessThan(300);
  expect((await submit(page.request, names(5, "p10_tu"), true)).status()).toBeLessThan(300);
  await loginOk(page, "admin1");
  await page.goto("/telemetry");
  const text = await page.getByTestId("telemetry-pending").innerText();
  console.log(`[TC-TEL-1] ${text}`);
  expect(text, "telemetry-pending ต้องนับเฉพาะรายการปกติ = 200").toContain("200");
  await page.waitForTimeout(700);
});

test("TC-OPS-1", async ({ page }) => {
  test.skip(!process.env.TC_OPS_URL, "ตั้ง TC_OPS_URL เพื่อให้เคสนี้ตรวจสำเนาที่เปิดใหม่");
  const r = await page.request.get(process.env.TC_OPS_URL!);
  expect(r.status()).toBe(200);
  expect((await r.json()).status).toBe("ok");
  await page.goto(process.env.TC_OPS_URL!);
  await page.waitForTimeout(1500);
});

test("TC-UI-2", async ({ page }) => {
  test.setTimeout(600_000);
  await loginOk(page, "staff1");
  for (let i = 0; i < 10; i++) await submitDrain(page, names(30, `p10_pg${i}`));
  const got = await rows(page);
  expect(got, "ต้องเห็นครบ 300 แถวในหน้าเดียว").toHaveLength(300);
  const ids = got.map((r) => +r.item);
  expect(ids[0], "รายการใหม่ต้องอยู่บน").toBeGreaterThan(ids[ids.length - 1]);
  await expect(page.getByRole("link", { name: /ถัดไป|next|หน้า 2/i })).toHaveCount(0);
  await page.waitForTimeout(700);
});

test("TC-LOG-1", async ({ page }) => {
  const off = logSize();
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(5, "p10_log"))).status()).toBeLessThan(300);
  await waitFinal(page, 5, 90_000);
  const lines = logSince(off);
  console.log(`[TC-LOG-1] บรรทัดใหม่ ${lines.length} · ตัวอย่าง: ${lines[0]}`);
  expect(lines.length, "ต้องมีบรรทัดใหม่ในล็อก").toBeGreaterThanOrEqual(5);
  for (const l of lines) {
    const f = l.split("|");
    expect(f.length, `รูปแบบล็อกผิด: ${l}`).toBe(9);
    expect(f[0], `request_id ว่าง: ${l}`).not.toBe("");
    expect(f[1], `msec ผิด: ${l}`).toMatch(/^\d+\.\d+$/);
    expect(f[2], `upstream_addr ว่าง: ${l}`).not.toBe("-");
    expect(f[8], `tag ต้องเป็น ${TAG}: ${l}`).toBe(TAG);
  }
  await page.waitForTimeout(700);
});

test("TC-REQ-1", async ({ page }) => {
  const off = logSize();
  await loginOk(page, "staff1");
  expect((await submit(page.request, names(5, "p10_req"))).status()).toBeLessThan(300);
  const got = await waitFinal(page, 5, 90_000);
  const ids = got.map((r) => r.requestId);
  console.log(`[TC-REQ-1] data-request-id = ${JSON.stringify(ids)}`);
  for (const id of ids) {
    expect(id, "data-request-id ต้องไม่ว่าง").not.toBe("");
    expect(id, "data-request-id ต้องเป็นค่าเดียว ไม่มีจุลภาค").not.toContain(",");
  }
  expect(new Set(ids).size, "ต้องไม่ซ้ำกัน").toBe(5);
  const logIds = logSince(off).map((l) => l.split("|")[0]);
  for (const id of ids) {
    expect(logIds.filter((x) => x === id).length, `request_id ${id} ต้องจับคู่กับล็อก 1:1`).toBe(1);
  }
  await page.waitForTimeout(700);
});
