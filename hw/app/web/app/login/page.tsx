import { createHmac } from "node:crypto";
import { Pool } from "pg";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const g = globalThis as unknown as { __cwnPool?: Pool };
const pool = (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL }));

async function login(form: FormData) {
  "use server";
  const username = String(form.get("username") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!username || !password) redirect("/login?error=" + encodeURIComponent("กรุณากรอกชื่อผู้ใช้และรหัสผ่าน"));
  const result = await pool.query<{ role: string }>(
    "SELECT role FROM users WHERE username = $1 AND password_hash = crypt($2, password_hash)",
    [username, password],
  );
  const user = result.rows[0];
  if (!user) redirect("/login?error=" + encodeURIComponent("ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"));

  const signature = createHmac("sha256", process.env.SESSION_SECRET || "hw-session-secret")
    .update(username).digest("hex");
  (await cookies()).set("session", `${encodeURIComponent(username)}.${signature}`, {
    httpOnly: true, sameSite: "lax", path: "/", secure: process.env.NODE_ENV === "production",
  });
  redirect(user.role === "admin" ? "/telemetry" : "/results");
}

export default async function LoginPage({ searchParams }: { searchParams?: Promise<{ error?: string }> }) {
  const params = await searchParams;
  return <main>
    <h1>เข้าสู่ระบบ CWN</h1>
    <form action={login}>
      <p><label>ชื่อผู้ใช้ <input name="username" autoComplete="username" required data-testid="login-username" /></label></p>
      <p><label>รหัสผ่าน <input name="password" type="password" autoComplete="current-password" required data-testid="login-password" /></label></p>
      <button type="submit" data-testid="login-submit">เข้าสู่ระบบ</button>
      {params?.error && <p role="alert" data-testid="login-error">{params.error}</p>}
    </form>
  </main>;
}
