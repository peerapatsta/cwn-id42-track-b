// B14b: POST /api/items/override — G8 แก้ผลได้เฉพาะ reviewer · เหตุผล ≥ 10 code point หลัง trim
// เก็บ original_status (ผลเดิมจาก AI ไม่ถูกเขียนทับ) · ผู้แก้ · เวลา
import { createHmac, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));
const ALLOWED = ["OK", "WARN", "ALERT", "INVALID"];
const FINAL = ["OK", "WARN", "ALERT", "INVALID", "ERROR"];

function back(error?: string) {
  const loc = error ? `/results?error=${encodeURIComponent(error)}` : "/results";
  return new NextResponse(null, { status: 303, headers: { Location: loc } });
}

async function currentUser(cookie: string | undefined) {
  if (!cookie) return null;
  const i = cookie.lastIndexOf(".");
  if (i < 1) return null;
  let username: string;
  try { username = decodeURIComponent(cookie.slice(0, i)); } catch { return null; }
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(username).digest("hex");
  const received = cookie.slice(i + 1);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  const r = await pool.query<{ id: string; role: string }>("SELECT id, role FROM users WHERE username = $1", [username]);
  return r.rows[0] ?? null;
}

export async function POST(req: NextRequest) {
  const user = await currentUser(req.cookies.get("session")?.value);
  if (!user) return NextResponse.json({ error: "กรุณาเข้าสู่ระบบ" }, { status: 403 });
  if (user.role !== "reviewer") return NextResponse.json({ error: "แก้ผลได้เฉพาะ reviewer" }, { status: 403 });

  const form = await req.formData().catch(() => null);
  const itemId = Number(form?.get("item_id"));
  const status = String(form?.get("status") ?? "");
  const reason = String(form?.get("reason") ?? "").trim();
  if (!Number.isInteger(itemId) || itemId < 1) return back("ไม่พบรายการที่ต้องการแก้");
  if (!ALLOWED.includes(status)) return back("สถานะใหม่ไม่ถูกต้อง");
  if ([...reason].length < 10) return back("เหตุผลต้องยาวอย่างน้อย 10 ตัวอักษร");

  const r = await pool.query(
    `UPDATE items SET original_status = COALESCE(original_status, status), status = $2,
            overridden_by = $3, override_reason = $4, overridden_at = now()
      WHERE id = $1 AND status = ANY($5::text[])`,
    [itemId, status, user.id, reason, FINAL],
  );
  if (r.rowCount === 0) return back("รายการนี้ยังไม่มีผลสุดท้าย หรือไม่พบรายการ");
  return back();
}
