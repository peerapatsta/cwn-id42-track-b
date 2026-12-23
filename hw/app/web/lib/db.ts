// คอนเนกชันพูลเดียวของทั้งแอป + migrate ตอนบูต
//
// ทำไมต้อง migrate ที่แอปด้วยทั้งที่ compose mount schema.sql เข้า initdb ของ postgres:
// initdb รันเฉพาะตอน volume ว่างเท่านั้น ถ้าผู้ตรวจเคยรันแล้ว volume มีข้อมูลอยู่
// ไฟล์ใน /docker-entrypoint-initdb.d จะถูกข้าม → ตารางไม่ถูกสร้าง → V1 พัง
// schema.sql เขียนแบบ idempotent (CREATE TABLE IF NOT EXISTS) จึงรันซ้ำได้ปลอดภัย

import { readFile } from "node:fs/promises";
import path from "node:path";
import { Pool } from "pg";

declare global {
  // eslint-disable-next-line no-var
  var __hwPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __hwSchemaReady: Promise<void> | undefined;
}

export function pool(): Pool {
  if (!globalThis.__hwPool) {
    globalThis.__hwPool = new Pool({
      connectionString: process.env.DATABASE_URL ?? "postgresql://hw:hw@db:5432/hw",
      max: 10,
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
    });
  }
  return globalThis.__hwPool;
}

async function findSchema(): Promise<string> {
  // ชั้น runner ของ Dockerfile คัดลอก db/ ไว้ที่ /app/db · ตอน dev อยู่ที่ web/db
  for (const p of [path.join(process.cwd(), "db", "schema.sql"),
                   path.join(process.cwd(), "web", "db", "schema.sql")]) {
    try {
      return await readFile(p, "utf8");
    } catch {
      /* ลองที่ถัดไป */
    }
  }
  throw new Error("ไม่พบ db/schema.sql");
}

/** รัน schema.sql ครั้งเดียวต่อ process · เรียกซ้ำได้ (คืน promise เดิม) */
export function ensureSchema(): Promise<void> {
  if (!globalThis.__hwSchemaReady) {
    globalThis.__hwSchemaReady = (async () => {
      const sql = await findSchema();
      const c = await pool().connect();
      try {
        await c.query(sql);
      } finally {
        c.release();
      }
    })().catch((e) => {
      // ให้ลองใหม่รอบหน้าได้ ไม่ให้ค้างเป็น rejected ตลอดไป
      globalThis.__hwSchemaReady = undefined;
      throw e;
    });
  }
  return globalThis.__hwSchemaReady;
}
