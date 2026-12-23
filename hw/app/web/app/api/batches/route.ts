// POST /api/batches — ส่งชุดงาน · G1 (1–30) · G2 (JPG/PNG ≤ 5 MiB) · G3 (ด่วน ≤ 5) · G6 (429 + Retry-After)
// ปฏิเสธทั้งชุดก่อนเขียนอะไรลงฐานข้อมูล/ดิสก์ · INSERT ทั้งชุดใน transaction เดียว
import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BATCH = 30;
// BUG_MODE=1 (APP-SPEC ข้อ 9) · ดู docs/BUGS-SECRET.md
const BUG = process.env.BUG_MODE === "1";
const MAX_URGENT_BATCH = BUG ? 6 : 5;   // G3
const MAX_BYTES = 5 * 1024 * 1024;
const NORMAL_CAP = BUG ? 201 : 200;     // G6
const DRAIN_PER_MIN = 8;
const G6_LOCK_KEY = 4206; // advisory lock กัน race ระหว่างตรวจ P กับ insert

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

const UPLOAD_DIR = process.env.UPLOAD_DIR || "/data/uploads";

interface Me { id: number; username: string; role: string; unit: string | null }

/** ผู้ใช้จาก cookie `session` = "<username>.<hmac-sha256 hex ของ username ด้วย SESSION_SECRET>" หรือ HTTP Basic */
async function currentUser(req: NextRequest): Promise<Me | null> {
  let username: string | null = null;
  let password: string | null = null;
  const c = req.cookies.get("session")?.value;
  if (c) {
    const i = c.lastIndexOf(".");
    if (i > 0) {
      const u = decodeURIComponent(c.slice(0, i));
      const want = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(u).digest("hex");
      const got = c.slice(i + 1);
      if (got.length === want.length && timingSafeEqual(Buffer.from(got), Buffer.from(want))) username = u;
    }
  }
  if (!username) {
    const h = req.headers.get("authorization");
    if (h?.startsWith("Basic ")) {
      const [u, ...rest] = Buffer.from(h.slice(6), "base64").toString().split(":");
      username = u; password = rest.join(":");
    }
  }
  if (!username) return null;
  const r = password === null
    ? await pool.query("SELECT id, username, role, unit FROM users WHERE username = $1", [username])
    : await pool.query(
        "SELECT id, username, role, unit FROM users WHERE username = $1 AND password_hash = crypt($2, password_hash)",
        [username, password]);
  return r.rows[0] ?? null;
}

function reject(status: number, message: string, extra?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers: extra });
}

function isJpg(b: Buffer) { return b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff; }
function isPng(b: Buffer) {
  return b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
}

export async function POST(req: NextRequest) {
  const me = await currentUser(req);
  if (!me) return reject(401, "ต้องเข้าสู่ระบบ");
  if (me.role !== "submitter" || !me.unit) return reject(403, "ไม่มีสิทธิ์ส่งงาน");

  let form: FormData;
  try { form = await req.formData(); } catch { return reject(400, "คำขอไม่ถูกต้อง (ต้องเป็น multipart/form-data)"); }

  const files = [...form.getAll("files"), ...form.getAll("files[]")].filter((f): f is File => typeof f !== "string");
  const u = String(form.get("urgent") ?? "").toLowerCase();
  const urgent = ["1", "true", "on", "yes"].includes(u);

  // G1
  if (files.length < 1) return reject(400, "ต้องเลือกรูปอย่างน้อย 1 รายการ");
  if (files.length > MAX_BATCH) return reject(400, `ชุดหนึ่งส่งได้ไม่เกิน ${MAX_BATCH} รายการ (ส่งมา ${files.length})`);
  // G3
  if (urgent && files.length > MAX_URGENT_BATCH)
    return reject(400, `ชุดด่วนส่งได้ไม่เกิน ${MAX_URGENT_BATCH} รายการ (ส่งมา ${files.length})`);

  // G2 — ตรวจทุกไฟล์ก่อน มีผิดข้อเดียวปฏิเสธทั้งชุด
  const datas: { name: string; buf: Buffer }[] = [];
  for (const f of files) {
    if (f.size > MAX_BYTES) return reject(400, `ไฟล์ ${f.name} ใหญ่เกิน 5 MB`);
    const buf = Buffer.from(await f.arrayBuffer());
    if (buf.length > MAX_BYTES) return reject(400, `ไฟล์ ${f.name} ใหญ่เกิน 5 MB`);
    if (!isJpg(buf) && !isPng(buf)) return reject(400, `ไฟล์ ${f.name} ต้องเป็น JPG หรือ PNG`);
    datas.push({ name: path.basename(f.name) || "image", buf });
  }

  const n = datas.length;
  const batchId = randomUUID();
  const client = await pool.connect();
  const written: string[] = [];
  try {
    await client.query("BEGIN");
    // G6 — ชุดด่วนไม่ถูกตรวจและไม่นับ
    if (!urgent) {
      await client.query("SELECT pg_advisory_xact_lock($1)", [G6_LOCK_KEY]);
      const r = await client.query(
        "SELECT count(*)::int AS p FROM items WHERE urgent = FALSE AND status IN ('QUEUED','PROCESSING')");
      const P: number = r.rows[0].p;
      if (P + n > NORMAL_CAP) {
        await client.query("ROLLBACK");
        const retry = Math.max(60, Math.ceil((P + n - NORMAL_CAP) / DRAIN_PER_MIN) * 60);
        return reject(429, "คิวเต็ม กรุณาลองใหม่ภายหลัง", { "Retry-After": String(retry) });
      }
    }

    const dir = path.join(UPLOAD_DIR, batchId);
    await mkdir(dir, { recursive: true });
    const ids: number[] = [];
    for (const d of datas) {
      const ins = await client.query(
        "INSERT INTO items (batch_id, unit, urgent, filename) VALUES ($1,$2,$3,$4) RETURNING id",
        [batchId, me.unit, urgent, d.name]);
      const id: number = ins.rows[0].id;
      const p = path.join(dir, String(id));
      await writeFile(p, d.buf);
      written.push(p);
      ids.push(id);
    }
    await client.query("COMMIT");
    return NextResponse.json({ batch_id: batchId, count: n, urgent, item_ids: ids }, { status: 201 });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch { /* ignore */ }
    await rm(path.join(UPLOAD_DIR, batchId), { recursive: true, force: true }).catch(() => {});
    return reject(500, "บันทึกชุดงานไม่สำเร็จ");
  } finally {
    client.release();
  }
}
