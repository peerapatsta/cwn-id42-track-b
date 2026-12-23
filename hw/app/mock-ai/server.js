// mock-ai · APP-SPEC ข้อ 6 · ใช้ API contract เดียวกับฝั่ง GPU
//
// POST /infer   Authorization: Bearer $AI_API_KEY
//   body: { item_id, filename, track: "A"|"B", conf_threshold? }
//   200 : { raw, answer, upstream }     500 : { error }
// GET  /healthz 200
//
// พฤติกรรมบังคับ
//   ชื่อไฟล์มี "poison" → 500 ทุกครั้ง
//   ชื่อไฟล์มี "fail2"  → 500 สองครั้งแรก "ของ item_id นั้น" แล้วสำเร็จครั้งที่ 3
//   ทุกคำตอบแนบ X-Upstream (X-Request-Id ให้ NGINX เป็นผู้ใส่ ไม่ตั้งซ้ำที่นี่)
//
// ⚠️ ตัวนับ fail2 ต้องเป็นของ "item นั้น" รวมทุก upstream
// ถ้านับในหน่วยความจำของแต่ละ process จะพังเมื่อ least_conn สลับ upstream:
// คำขอกระจายเป็น m0,m1,m0 → นับได้ 1,1,2 → ตอบ 500 ทั้งสามครั้ง → item เป็น ERROR
// แทนที่จะสำเร็จในครั้งที่ 3 ตามที่ APP-SPEC ข้อ 6 และ DoD กำหนด
//
// จึงให้ web ส่ง `attempt` (ครั้งที่เท่าไรของ item นี้ เริ่มที่ 1) มาใน body
// — web เป็นคนนับ attempts สำหรับ G5 อยู่แล้ว ค่าจึงถูกต้องเสมอไม่ว่าคำขอจะไป upstream ไหน
// ถ้าไม่ส่งมา ค่อย fallback เป็นตัวนับใน process (เผื่อเรียกมือทดสอบ)

const http = require("node:http");
const { randomUUID } = require("node:crypto");

const PORT = Number(process.env.PORT || 8080);
const DELAY = Number(process.env.MOCK_DELAY_MS || 200);
const KEY = process.env.AI_API_KEY || "hw-local-key";
const NAME = process.env.UPSTREAM_NAME || "mock-ai";

/** จำนวนครั้งที่ item นี้เคยถูกเรียก (ใช้กับ fail2) */
const attempts = new Map();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- แทร็ก A: a<cola>_f<fanta>_s<sprite> ----------
function parseA(filename) {
  const m = /a(\d+)_f(\d+)_s(\d+)/.exec(filename || "");
  if (!m) return { cola: 8, fanta: 8, sprite: 8 }; // ไม่ตรงรูปแบบ → a8_f8_s8
  return { cola: Number(m[1]), fanta: Number(m[2]), sprite: Number(m[3]) };
}

/** กรอบจำลองบนภาพ 1920×1080 · conf สูงกว่าเกณฑ์เสมอเพื่อให้ answer = จำนวนกรอบ */
function boxesA(counts, confThreshold) {
  const conf = Math.min(0.99, Math.max(confThreshold + 0.05, 0.9));
  const out = [];
  let i = 0;
  for (const cls of ["coca-cola", "fanta", "sprite"]) {
    const n = counts[cls === "coca-cola" ? "cola" : cls];
    for (let k = 0; k < n; k++, i++) {
      const x = (i * 97) % 1800;
      const y = (i * 53) % 980;
      out.push({ cls, conf, xyxy: [x, y, x + 100, y + 100] });
    }
  }
  return out;
}

// ---------- แทร็ก B: p<p_pct> ----------
function parseB(filename) {
  const m = /p(\d+)/.exec(filename || "");
  const p = m ? Number(m[1]) : 10; // ไม่ตรงรูปแบบ → p10
  return p;
}

function handle(body) {
  const track = (body.track || "A").toUpperCase();
  const filename = String(body.filename || "");
  if (track === "B") {
    const p = parseB(filename);
    const summary = `สรุปจำลอง p${p}`;
    return {
      raw: { p_pct: p, summary_th: summary },
      // S และ W ไม่อยู่ในชื่อไฟล์ — web ต้องอ่านจากไฟล์ภาพจริงเอง (APP-SPEC ข้อ 6)
      answer: {
        label: p >= 50 ? "damaged" : "undamaged",
        p_pct: p,
        summary_len: [...summary].length,
      },
    };
  }
  const counts = parseA(filename);
  const th = typeof body.conf_threshold === "number" ? body.conf_threshold : 0.25;
  const raw = boxesA(counts, th);
  const kept = raw.filter((b) => b.conf >= th);
  return {
    raw,
    answer: {
      cola: kept.filter((b) => b.cls === "coca-cola").length,
      fanta: kept.filter((b) => b.cls === "fanta").length,
      sprite: kept.filter((b) => b.cls === "sprite").length,
    },
  };
}

const server = http.createServer((req, res) => {
  const rid = req.headers["x-request-id"] || randomUUID();
  res.setHeader("X-Upstream", NAME);
  // ไม่ตั้ง X-Request-Id เอง: nginx.conf มี `add_header X-Request-Id $request_id always`
  // ถ้า upstream ตั้งซ้ำ ค่าที่ client เห็นจะกลายเป็น "<id>, <id>" แล้ว data-request-id ผิดรูปแบบ

  if (req.method === "GET" && req.url === "/healthz") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ status: "ok", upstream: NAME }));
  }
  if (req.method !== "POST") {
    res.writeHead(405).end();
    return;
  }
  if (req.headers.authorization !== `Bearer ${KEY}`) {
    res.writeHead(401, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ error: "unauthorized" }));
  }

  let buf = "";
  req.on("data", (c) => {
    buf += c;
    if (buf.length > 2_000_000) req.destroy();
  });
  req.on("end", async () => {
    let body;
    try {
      body = JSON.parse(buf || "{}");
    } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "bad json" }));
    }

    const filename = String(body.filename || "");
    const itemId = String(body.item_id ?? filename);
    const local = (attempts.get(itemId) || 0) + 1;
    attempts.set(itemId, local);
    // web ส่งเลขครั้งมาเองเป็นหลัก · ตัวนับใน process เป็นตัวสำรอง
    const n = Number.isInteger(body.attempt) && body.attempt > 0 ? body.attempt : local;

    await sleep(DELAY);

    if (filename.includes("poison")) {
      res.writeHead(500, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: "poison", upstream: NAME }));
    }
    if (filename.includes("fail2") && n <= 2) {
      res.writeHead(500, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ error: `fail2 attempt ${n}`, upstream: NAME }));
    }

    const out = handle(body);
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ...out, upstream: NAME, request_id: rid }));
  });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`[${NAME}] listening on ${PORT} delay=${DELAY}ms`);
});
