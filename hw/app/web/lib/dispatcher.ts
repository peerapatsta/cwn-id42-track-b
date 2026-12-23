// Dispatcher + Outbox (B05): G4 ด่วน:ปกติ = 4:1 · G5 ลองรวม 3 ครั้ง → ERROR · SKIP LOCKED · seq ทั้งระบบ
// ตาราง items = Outbox · dispatcher_state (singleton) เก็บ next_seq + paused (ดู web/db/schema.sql)
import { Pool } from "pg";
import { computeStatus, trackFromTag, type Track } from "./rules";

export const MAX_ATTEMPTS = 3; // G5
export const URGENT_STREAK_MAX = 4; // G4
const REQUEST_TIMEOUT_MS = 60_000; // G5: เกิน 60 วิ = ล้มเหลว
const STALE_PROCESSING_MS = REQUEST_TIMEOUT_MS + 30_000;
const POLL_MS = 100;
const CONCURRENCY = Number(process.env.DISPATCH_CONCURRENCY ?? 4);
/** แทร็ก A: ค่าเดียวที่พนักงานเลือกและใช้ตลอด (0.10–0.90) · ส่งไปใน body ตาม API contract ของฝั่ง GPU */
const CONF_THRESHOLD = Number.isFinite(Number(process.env.CONF_THRESHOLD))
  ? Number(process.env.CONF_THRESHOLD)
  : 0.25;

export interface PickedItem {
  id: number;
  batch_id: string;
  unit: string;
  urgent: boolean;
  filename: string;
  attempts: number; // รวมครั้งที่กำลังยิงนี้
  seq: number;
}

export interface AiInput {
  /** ตัวไฟล์/ข้อความที่ส่งต่อให้ AI (ถ้ามี) · ถ้าไม่ตั้ง hook จะส่งแค่ metadata เป็น JSON */
  body?: BodyInit;
  contentType?: string;
  /** แทร็ก B: ข้อมูลภาพที่ web อ่านเอง (S, W, P) */
  imageStats?: { shortSide: number; whitePixels: number; totalPixels: number };
}

export interface DispatcherHooks {
  /** โหลดไฟล์ของรายการ (ฝั่ง upload/storage กำหนด) */
  loadInput?: (item: PickedItem) => Promise<AiInput | undefined>;
  /** path ของ endpoint ที่ยิง (ต่อท้าย AI_BASE_URL) */
  path?: string;
}

let hooks: DispatcherHooks = {};
export function configureDispatcher(h: DispatcherHooks): void {
  hooks = { ...hooks, ...h };
}

// ---------- DB ----------
const g = globalThis as unknown as { __cwnPool?: Pool; __cwnDisp?: { running: boolean; loops: Promise<void>[] } };
function pool(): Pool {
  return (g.__cwnPool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: CONCURRENCY + 4 }));
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * หยิบ 1 รายการ (ทรานแซกชันเดียว):
 *  - ล็อกแถว dispatcher_state → หยิบทีละตัวทั้งระบบ ลำดับ seq จึงเรียงจริง และอ่าน paused ล่าสุดเสมอ
 *  - G4: ถ้า 4 seq ล่าสุดเป็นด่วนทั้งหมด และมีปกติรอ → หยิบปกติ · นอกนั้นหยิบด่วนก่อน (ไม่มีปกติรอ ด่วนติดกันได้ไม่จำกัด)
 *  - ในกลุ่มเดียวกันเรียง created_at, id · FOR UPDATE SKIP LOCKED
 *  - seq กำหนดเมื่อหยิบครั้งแรกเท่านั้น (ลองซ้ำไม่ได้ seq ใหม่) · attempts +1 ทุกครั้งที่หยิบ
 */
export async function pickNext(): Promise<PickedItem | null> {
  const c = await pool().connect();
  try {
    await c.query("BEGIN");
    const st = await c.query<{ next_seq: string; paused: boolean }>(
      "SELECT next_seq, paused FROM dispatcher_state WHERE singleton FOR UPDATE",
    );
    if (st.rowCount === 0 || st.rows[0].paused) {
      await c.query("ROLLBACK");
      return null;
    }
    const nextSeq = Number(st.rows[0].next_seq);

    const streak = await c.query<{ urgent: boolean }>(
      "SELECT urgent FROM items WHERE seq IS NOT NULL ORDER BY seq DESC LIMIT $1",
      [URGENT_STREAK_MAX],
    );
    const urgentRun = streak.rowCount === URGENT_STREAK_MAX && streak.rows.every((r) => r.urgent);

    const pickGroup = async (urgent: boolean) =>
      c.query<{ id: string }>(
        `SELECT id FROM items WHERE status = 'QUEUED' AND urgent = $1
         ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [urgent],
      );

    let row;
    if (urgentRun) {
      row = await pickGroup(false); // ด่วนครบ 4 ติด → ปกติที่รออยู่ต้องได้ก่อน
      if (row.rowCount === 0) row = await pickGroup(true); // ไม่มีปกติรอ → ด่วนต่อได้
    } else {
      row = await pickGroup(true);
      if (row.rowCount === 0) row = await pickGroup(false);
    }
    if (row.rowCount === 0) {
      await c.query("ROLLBACK");
      return null;
    }

    const upd = await c.query<PickedItem>(
      `UPDATE items
          SET status = 'PROCESSING',
              attempts = attempts + 1,
              picked_at = now(),
              seq = COALESCE(seq, $2)
        WHERE id = $1
        RETURNING id::int, batch_id, unit, urgent, filename, attempts, seq::int`,
      [row.rows[0].id, nextSeq],
    );
    const picked = upd.rows[0];
    // next_seq ขยับเฉพาะเมื่อมีการใช้เลขใหม่จริง (หยิบครั้งแรก)
    if (picked.seq === nextSeq) {
      await c.query("UPDATE dispatcher_state SET next_seq = next_seq + 1 WHERE singleton");
    }
    await c.query("COMMIT");
    return picked;
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

// ---------- เรียก AI ----------
interface AiResult {
  ok: boolean;
  upstream: string | null;
  requestId: string | null;
  raw?: unknown;
  answer?: Record<string, unknown>;
  imageStats?: AiInput["imageStats"];
}

/**
 * NGINX ใส่ `add_header X-Request-Id/X-Upstream ... always` ของตัวเองต่อท้ายค่าที่ upstream ส่งมา
 * ทำให้ header อาจมาเป็น "ค่าของ upstream, ค่าของ nginx" · ใช้ค่าแรกเสมอ
 * (ไม่งั้น data-request-id จะกลายเป็น "<id>, <id>" และ data-upstream จะไม่ตรงกับชื่อ mock-ai-N)
 */
function firstHeaderValue(v: string | null): string | null {
  if (!v) return null;
  const first = v.split(",")[0].trim();
  return first || null;
}

async function callAi(item: PickedItem): Promise<AiResult> {
  const base = (process.env.AI_BASE_URL ?? "http://nginx:8080").replace(/\/+$/, "");
  const url = base + (hooks.path ?? "/predict");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), REQUEST_TIMEOUT_MS);
  let upstream: string | null = null;
  let requestId: string | null = null;
  try {
    const input = (await hooks.loadInput?.(item)) ?? undefined;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${process.env.AI_API_KEY ?? ""}`,
      "X-Item-Id": String(item.id), // mock นับ fail2 แยกต่อ item_id
      "X-Filename": encodeURIComponent(item.filename),
    };
    let body: BodyInit;
    if (input?.body !== undefined) {
      body = input.body;
      if (input.contentType) headers["Content-Type"] = input.contentType;
    } else {
      // API contract เดียวกับฝั่ง GPU: { item_id, filename, track, conf_threshold?, attempt }
      // ไม่ส่ง track ไป mock-ai จะถือว่าเป็น "A" เสมอ → แทร็ก B ได้ answer ของแทร็ก A
      const trk = track();
      body = JSON.stringify({
        item_id: item.id,
        filename: item.filename,
        track: trk,
        attempt: item.attempts,
        ...(trk === "A" ? { conf_threshold: CONF_THRESHOLD } : {}),
      });
      headers["Content-Type"] = "application/json";
    }
    const res = await fetch(url, { method: "POST", headers, body, signal: ctl.signal });
    upstream = firstHeaderValue(res.headers.get("x-upstream"));
    requestId = firstHeaderValue(res.headers.get("x-request-id"));
    if (res.status !== 200) {
      await res.arrayBuffer().catch(() => {});
      return { ok: false, upstream, requestId };
    }
    const json = (await res.json()) as Record<string, unknown>;
    const answer = (json.answer ?? json) as Record<string, unknown>;
    return { ok: true, upstream, requestId, raw: json.raw ?? json, answer, imageStats: input?.imageStats };
  } catch {
    return { ok: false, upstream, requestId }; // เครือข่ายล้ม/หมดเวลา/แปลง JSON ไม่ได้ = ล้มเหลว
  } finally {
    clearTimeout(timer);
  }
}

function track(): Track {
  return trackFromTag(process.env.STUDENT_TAG);
}

async function settle(item: PickedItem, r: AiResult): Promise<void> {
  const p = pool();
  if (r.ok && r.answer) {
    let status: string;
    try {
      status = computeStatus(track(), r.answer, r.imageStats);
    } catch {
      status = ""; // แปลงผลไม่ได้ → ถือเป็นล้มเหลวตาม G5
    }
    if (status) {
      await p.query(
        `UPDATE items SET status = $2, original_status = $2, raw = $3, answer = $4,
                upstream = $5, request_id = $6, done_at = now()
          WHERE id = $1 AND status = 'PROCESSING'`,
        [item.id, status, JSON.stringify(r.raw ?? null), JSON.stringify(r.answer), r.upstream, r.requestId],
      );
      return;
    }
  }
  // ล้มเหลว: ครบ 3 ครั้ง → ERROR (ไม่มีครั้งที่ 4) · ไม่ครบ → กลับคิว
  if (item.attempts >= MAX_ATTEMPTS) {
    await p.query(
      `UPDATE items SET status = 'ERROR', original_status = 'ERROR', answer = NULL,
              upstream = COALESCE($2, upstream), request_id = COALESCE($3, request_id), done_at = now()
        WHERE id = $1 AND status = 'PROCESSING'`,
      [item.id, r.upstream, r.requestId],
    );
  } else {
    await p.query(
      `UPDATE items SET status = 'QUEUED', upstream = COALESCE($2, upstream), request_id = COALESCE($3, request_id)
        WHERE id = $1 AND status = 'PROCESSING'`,
      [item.id, r.upstream, r.requestId],
    );
  }
}

/** รายการค้าง PROCESSING (เช่นโปรเซสตายกลางทาง) → นับเป็นล้มเหลว 1 ครั้ง */
async function recoverStale(): Promise<void> {
  await pool().query(
    `UPDATE items SET status = CASE WHEN attempts >= $1 THEN 'ERROR' ELSE 'QUEUED' END,
            original_status = CASE WHEN attempts >= $1 THEN 'ERROR' ELSE original_status END,
            done_at = CASE WHEN attempts >= $1 THEN now() ELSE done_at END
      WHERE status = 'PROCESSING' AND picked_at < now() - ($2 || ' milliseconds')::interval`,
    [MAX_ATTEMPTS, String(STALE_PROCESSING_MS)],
  );
}

async function workerLoop(state: { running: boolean }, id: number): Promise<void> {
  let lastRecover = 0;
  while (state.running) {
    try {
      if (id === 0 && Date.now() - lastRecover > 10_000) {
        lastRecover = Date.now();
        await recoverStale();
      }
      const item = await pickNext();
      if (!item) {
        await sleep(POLL_MS);
        continue;
      }
      await settle(item, await callAi(item));
    } catch (e) {
      console.error("[dispatcher]", e);
      await sleep(500);
    }
  }
}

/** เริ่ม dispatcher (เรียกซ้ำได้ ปลอดภัย · ใช้ได้จาก instrumentation.ts) */
export function startDispatcher(): void {
  if (g.__cwnDisp?.running) return;
  const state = { running: true, loops: [] as Promise<void>[] };
  for (let i = 0; i < CONCURRENCY; i++) state.loops.push(workerLoop(state, i));
  g.__cwnDisp = state;
}

export async function stopDispatcher(): Promise<void> {
  const s = g.__cwnDisp;
  if (!s) return;
  s.running = false;
  await Promise.all(s.loops);
  g.__cwnDisp = undefined;
}

/** ใช้โดย POST /api/test/dispatcher */
export async function setPaused(paused: boolean): Promise<void> {
  await pool().query("UPDATE dispatcher_state SET paused = $1 WHERE singleton", [paused]);
}

/** ใช้โดย POST /api/test/reset (หลัง TRUNCATE items): seq กลับเป็น 0 → รายการแรกได้ 1 · เปิด dispatcher */
export async function resetDispatcherState(): Promise<void> {
  await pool().query(
    `INSERT INTO dispatcher_state (singleton, next_seq, paused) VALUES (TRUE, 1, FALSE)
     ON CONFLICT (singleton) DO UPDATE SET next_seq = 1, paused = FALSE`,
  );
}
