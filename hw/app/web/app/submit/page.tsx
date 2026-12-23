import { createHmac, timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

type User = { username: string; role: string; unit: string | null };

async function currentUser(cookie: string | undefined): Promise<User | null> {
  if (!cookie) return null;
  const i = cookie.lastIndexOf(".");
  if (i < 1) return null;
  let username: string;
  try { username = decodeURIComponent(cookie.slice(0, i)); } catch { return null; }
  const expected = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret").update(username).digest("hex");
  const received = cookie.slice(i + 1);
  if (received.length !== expected.length || !timingSafeEqual(Buffer.from(received), Buffer.from(expected))) return null;
  const result = await pool.query<User>("SELECT username, role, unit FROM users WHERE username = $1", [username]);
  return result.rows[0] ?? null;
}

async function submitBatch(form: FormData) {
  "use server";
  // ต้องยิงกลับหา "พอร์ตภายในคอนเทนเนอร์" เสมอ ห้ามใช้ origin ของเบราว์เซอร์
  // เพราะ origin คือพอร์ตฝั่ง host (เช่น 3430) ซึ่งจากในคอนเทนเนอร์ไม่มีอะไรฟัง -> ECONNREFUSED
  // อาการเดิม: กดปุ่มส่งงานแล้วขึ้น "ติดต่อระบบส่งงานไม่ได้" ทุกครั้ง
  const origin = `http://127.0.0.1:${process.env.PORT || "3000"}`;
  const forwarded = new FormData();
  for (const value of form.getAll("files")) {
    if (value instanceof File) forwarded.append("files", value, value.name);
  }
  if (form.get("urgent") === "on") forwarded.set("urgent", "true");

  try {
    const cookieHeader = (await cookies()).getAll().map(({ name, value }) => `${name}=${value}`).join("; ");
    const response = await fetch(new URL("/api/batches", origin), {
      method: "POST",
      headers: { cookie: cookieHeader },
      body: forwarded,
      cache: "no-store",
    });
    if (!response.ok) {
      let message = `ส่งชุดงานไม่สำเร็จ (HTTP ${response.status})`;
      try {
        const body = await response.json() as { error?: string };
        if (body.error) message = body.error;
      } catch { /* use the HTTP status message */ }
      const retryAfter = response.headers.get("retry-after");
      if (response.status === 429 && retryAfter) message += ` (ลองใหม่ใน ${retryAfter} วินาที)`;
      redirect(`/submit?error=${encodeURIComponent(message)}`);
    }
  } catch (error) {
    // Preserve Next's redirect signal while showing network failures in the page.
    if (error && typeof error === "object" && "digest" in error) throw error;
    redirect(`/submit?error=${encodeURIComponent("ติดต่อระบบส่งงานไม่ได้ กรุณาลองใหม่")}`);
  }
  redirect("/results");
}

function stamp() {
  const commit = process.env.COMMIT_SHA || process.env.GIT_COMMIT || "unknown";
  return `${process.env.STUDENT_TAG || ""} · ${process.env.AI_MODE || "mock"} · ${commit.slice(0, 7)} · ${new Date().toISOString()}${process.env.AI_MODE === "gpu" && process.env.VAST_INSTANCE_ID ? ` · ${process.env.VAST_INSTANCE_ID}` : ""}`;
}

export default async function SubmitPage({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const user = await currentUser((await cookies()).get("session")?.value);
  if (!user || user.role !== "submitter" || !user.unit) redirect("/login");
  const params = await searchParams;

  return <main>
    <h1>ส่งชุดงาน</h1>
    <p>เข้าสู่ระบบในชื่อ {user.username} · หน่วย {user.unit}</p>
    <form action={submitBatch} encType="multipart/form-data">
      <p><label>เลือกรูป JPG หรือ PNG (1–30 รูป) <input name="files" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" multiple required data-testid="submit-files" /></label></p>
      <p><label><input name="urgent" type="checkbox" data-testid="submit-urgent" /> ส่งด่วน (ไม่เกิน 5 รูป)</label></p>
      <button type="submit" data-testid="submit-send">ส่งชุดงาน</button>
      {params?.error && <p role="alert" data-testid="submit-error">{params.error}</p>}
    </form>
    <footer data-testid="build-stamp">{stamp()}</footer>
  </main>;
}
