# DESIGN · แทร็ก B · ข้อ 6 StormEye

สถาปัตยกรรม · ฐานข้อมูล · ลำดับการทำงาน · API contract · การออกแบบ Outbox/Dispatcher · และ **ข้อกำหนดของเว็บเพื่อการตรวจ** ครบ 5 ส่วน

| ค่าคงที่ของข้อนี้ | ค่า |
|---|---|
| `STUDENT_TAG` / ป้ายเครื่อง | `hw-42b-pnb19o` |
| nonce / `SEED` | `pnb19okkrlt4` / `1623605759` |
| โมเดล | `Qwen/Qwen3-VL-2B-Instruct` + **LoRA** · โมเดลตัวเดียวตอบทั้ง `label` และ `summary_th` |
| Serving | **vLLM 1 replica ต่อ GPU** (Data Parallelism) + Continuous Batching · GPU 0 พอร์ต `8001` · GPU 1 พอร์ต `8002` |
| SLO | p95 `ttft_ms` ≤ **2,000 ms** · p5 `speed_tps` ≥ **15.0** · error rate < **1%** |
| `max_tokens` | **128** · `temperature = 0` |
| เกณฑ์สีแดง (G10) | อัตราปกติ < **50.0** |

---

## 1. Architecture (ภาพที่ 1)

```mermaid
graph TD
    subgraph OUR["เครื่องเรา · docker compose"]
        B["เบราว์เซอร์"]
        W["web · Next.js พอร์ต 3430<br/>หน้าจอทั้งหมด + อ่าน S และ W จากไฟล์ภาพ + โมดูลกติกา rules.ts"]
        DB[("db · PostgreSQL 16<br/>users / items = Outbox / dispatcher_state")]
        D["Dispatcher · in-process worker<br/>4 loop ใน process ของ web"]
    end
    subgraph RENT["เครื่องที่เช่า · 1 โหนด 2 GPU · โหมด gpu"]
        N["nginx พอร์ต 8080<br/>least_conn + proxy_buffering off + Failover"]
        G0["กลุ่ม GPU 0 · vLLM replica พอร์ต 8001"]
        G1["กลุ่ม GPU 1 · vLLM replica พอร์ต 8002"]
    end
    subgraph MOCK["โหมดจำลอง AI_MODE=mock · เครื่องเรา"]
        NM["nginx พอร์ต 8080<br/>least_conn + log เดียวกับฝั่ง GPU"]
        M0["mock-ai-0 · กลุ่ม GPU 0"]
        M1["mock-ai-1 · กลุ่ม GPU 1"]
    end
    B -->|"HTTP 127.0.0.1:3430"| W
    W -->|"INSERT items status=QUEUED"| DB
    W -.->|"instrumentation.ts เรียก startDispatcher"| D
    D -->|"SELECT FOR UPDATE SKIP LOCKED"| DB
    D -->|"POST /predict<br/>Authorization Bearer AI_API_KEY"| N
    D -.->|"AI_MODE=mock ชี้ AI_BASE_URL ไป nginx ในเครื่อง"| NM
    N -->|least_conn| G0
    N -->|least_conn| G1
    NM -->|least_conn| M0
    NM -->|least_conn| M1
    N -.->|"เขียน nginx_access.log · request_id upstream_addr msec tag"| LOG["hw/app/logs/nginx_access.log"]
    NM -.->|"mount ออกนอก container"| LOG
```

**หลักที่บังคับโครงนี้**

- **ไม่มี message broker** คิวคือ **ตาราง `items` ใน PostgreSQL** (รูปแบบ Outbox) หยิบด้วย `SELECT ... FOR UPDATE SKIP LOCKED`
- **เครื่องที่เช่าเรียกกลับมาหาเครื่องเราไม่ได้** Dispatcher จึงเป็นฝ่ายเรียก NGINX เสมอ (ไม่มี callback / webhook)
- **กติกาแปลงผล → สถานะคิดที่เว็บเท่านั้น** ฝั่ง AI ส่งกลับเฉพาะผลดิบ (`label` · `summary_th` · logprobs) · โมดูลกติกาเป็น **ไฟล์เดียว** (`web/lib/rules.ts`) ใช้ร่วมทั้งโหมด `mock` และ `gpu`
- **S และ W เว็บอ่านจากไฟล์ภาพจริงเสมอ** ทั้ง 2 โหมด — ไม่อยู่ในชื่อไฟล์และไม่ได้มาจากฝั่ง AI
- **ที่อยู่เครื่องที่เช่าเปลี่ยนทุกครั้งที่เช่า** จึงอ่านจาก `.env` (`AI_BASE_URL` · `AI_API_KEY`) · เปลี่ยนโหมดโดยแก้ `.env` 3 บรรทัดเท่านั้น

---

## 2. ER Diagram (ภาพที่ 2)

ตรงกับ `hw/app/web/db/schema.sql` ทุกคอลัมน์

```mermaid
erDiagram
    users ||--o{ items : "แก้ผล overridden_by"
    users {
        bigint id PK
        text username "unique"
        text password_hash "bcrypt ผ่าน pgcrypto"
        text role "submitter reviewer admin"
        text unit "U1 U2 หรือ null"
        timestamptz created_at
    }
    items {
        bigint id PK
        uuid batch_id "1 ชุดการกดส่ง ใช้ทำ batch-summary"
        text unit "พื้นที่ของผู้ส่ง"
        boolean urgent "ชุดด่วน G3"
        text filename
        text status "QUEUED PROCESSING OK WARN ALERT INVALID ERROR"
        text original_status "ผลเดิมจากโมเดล G8"
        bigint seq "unique ลำดับการหยิบทั้งระบบ G4"
        integer attempts "0 ถึง 3 ตาม G5"
        text upstream "ค่าจาก X-Upstream"
        text request_id "ค่าจาก X-Request-Id"
        jsonb raw "text ของโมเดล + logprobs"
        jsonb answer "label p_pct summary_len"
        timestamptz created_at "ใช้คิดวันของรายงาน G9"
        timestamptz picked_at
        timestamptz done_at
        bigint overridden_by FK
        text override_reason "ยาวอย่างน้อย 10 ตัวอักษร G8"
        timestamptz overridden_at
    }
    dispatcher_state {
        boolean singleton PK "มีแถวเดียวเสมอ"
        bigint next_seq "เลข seq ถัดไป reset เป็น 1"
        boolean paused "API ทดสอบสั่งหยุด/เปิด"
    }
```

**ดัชนีที่ใช้จริง**

| ดัชนี | ใช้กับ |
|---|---|
| `items_dispatch_queue_idx (urgent DESC, created_at, id) WHERE status='QUEUED'` | G4 หยิบงานถัดไปของแต่ละกลุ่ม |
| `items_batch_idx (batch_id, seq)` | หน้ารายละเอียดชุดงาน + `batch-summary` (เรียง `p_pct` เท่ากันด้วย `seq`) |
| `items_created_unit_idx (created_at, unit)` | รายงานรายวัน G9 |
| `items.seq UNIQUE` | กัน seq ซ้ำทั้งระบบ |

---

## 3. Sequence · ตั้งแต่กดส่งจนเห็นสถานะ (ภาพที่ 3)

```mermaid
sequenceDiagram
    actor S as ผู้ส่งงาน staff1
    participant W as web Next.js 3430
    participant DB as PostgreSQL items = Outbox
    participant D as Dispatcher
    participant N as NGINX 8080 least_conn
    participant A as mock-ai-0 / mock-ai-1 หรือ vLLM 8001 / 8002

    S->>W: POST /api/batches · n ไฟล์ + urgent
    W->>W: G1 ขนาดชุด 1 ถึง 30
    W->>W: G2 JPG หรือ PNG ไม่เกิน 5242880 ไบต์
    W->>W: G3 ชุดด่วนไม่เกิน 5 รายการ
    W->>DB: G6 pg_advisory_xact_lock 4206 แล้วนับ P
    alt ชุดปกติ และ P + n มากกว่า 200
        W-->>S: 429 + Retry-After = max 60, ceil ของ P+n-200 หาร 8 คูณ 60
    else รับชุด
        W->>DB: INSERT items n แถว status QUEUED ในทรานแซกชันเดียว
        W-->>S: 201 batch_id
    end
    loop ทุก 100 ms จนคิวว่าง
        D->>DB: BEGIN แล้ว SELECT dispatcher_state FOR UPDATE
        D->>DB: G4 อ่าน 4 seq ล่าสุด แล้วเลือกกลุ่มด่วนหรือกลุ่มปกติ
        DB-->>D: 1 รายการ FOR UPDATE SKIP LOCKED · ตั้ง PROCESSING · attempts+1 · seq
        D->>D: อ่านไฟล์ภาพจริง คิด S ด้านสั้น และ W พิกเซลที่ RGB ตั้งแต่ 230
        D->>N: POST /predict · Bearer AI_API_KEY · X-Item-Id · X-Filename · temperature 0 · max_tokens 128
        N->>A: least_conn เลือก replica ที่งานค้างน้อยสุด
        A-->>N: 200 label + summary_th + logprobs หรือ 500
        N-->>D: ผล + X-Upstream + X-Request-Id
        alt สำเร็จ และ JSON แปลงได้
            D->>DB: คิด p_pct แล้วใช้ R1 R2 R3 R4 + G7 → UPDATE status และ original_status
        else ล้มเหลว และ attempts น้อยกว่า 3
            D->>DB: G5 คืนสถานะเป็น QUEUED เพื่อลองใหม่
        else ล้มเหลว และ attempts เท่ากับ 3
            D->>DB: G5 UPDATE status = ERROR · answer = null · ไม่มีครั้งที่ 4
        end
    end
    S->>W: GET /results หรือหน้ารายละเอียดชุด
    W-->>S: result-row และ batch-summary สรุปของ 3 รายการที่ p_pct สูงสุด
```

---

## 4. State ของ 1 รายการ (ภาพที่ 4)

```mermaid
stateDiagram-v2
    [*] --> QUEUED : รับชุดผ่าน G1 G2 G3 G6
    QUEUED --> PROCESSING : G4 Dispatcher หยิบ · attempts+1 · ตั้ง seq ครั้งแรก
    PROCESSING --> QUEUED : G5 ล้มเหลวครั้งที่ 1 หรือ 2 · กลับเข้าคิว
    PROCESSING --> ERROR : G5 ล้มเหลวครบ 3 ครั้ง หรือ JSON แปลงไม่ได้ · ไม่มีครั้งที่ 4
    PROCESSING --> OK : R1 p_pct น้อยกว่า 35 และผ่าน R3 R4
    PROCESSING --> WARN : R1 40 ≤ p_pct ≤ 69 หรือ R2 35 ≤ p_pct ≤ 65
    PROCESSING --> ALERT : R1 p_pct ≥ 70
    PROCESSING --> INVALID : R3 เมฆบัง W คูณ 100 มากกว่า 60 คูณ P หรือ R4 S น้อยกว่า 100
    OK --> OVERRIDDEN : G8 ผู้ตรวจทานแก้ผล
    WARN --> OVERRIDDEN : G8 ผู้ตรวจทานแก้ผล
    ALERT --> OVERRIDDEN : G8 ผู้ตรวจทานแก้ผล
    INVALID --> OVERRIDDEN : G8 ผู้ตรวจทานแก้ผล
    ERROR --> OVERRIDDEN : G8 ผู้ตรวจทานแก้ผล
    OVERRIDDEN --> [*]
    note right of OVERRIDDEN
        status = สถานะใหม่ที่ผู้ตรวจทานเลือก
        original_status = สถานะเดิมจากโมเดล ไม่ถูกเขียนทับ
        เก็บ overridden_by · override_reason · overridden_at
        รายงาน G9 ใช้สถานะหลังแก้
    end note
```

> **G7 ใช้เมื่อเข้าหลายกติกาพร้อมกัน:** `INVALID` > `ALERT` > `WARN` > `OK`
> ช่วง `p_pct` 35–39 ได้ `WARN` จาก **R2** แม้ R1 จะให้ `OK` · `p90` ที่ภาพมีเมฆ 61 แถวหรือขนาด 99×128 ได้ `INVALID` แม้ R1 จะให้ `ALERT`

---

## 5. API contract · Dispatcher ↔ NGINX

### 5.1 คำขอ (โครงเดียวกันทั้งโหมด mock และ gpu)

| เรื่อง | ค่า |
|---|---|
| Method / URL | `POST {AI_BASE_URL}/predict` · `AI_BASE_URL` = `http://nginx:8080` (mock) หรือ `http://<ip เครื่องเช่า>:8080` (gpu) |
| Header บังคับ | `Authorization: Bearer {AI_API_KEY}` |
| Header เพิ่ม | `X-Item-Id: <items.id>` · `X-Filename: <ชื่อไฟล์ url-encoded>` · `Content-Type: application/json` |
| timeout | **60 วินาที** (นับถึง chunk สุดท้ายเมื่อสตรีม · เกิน = ล้มเหลว 1 ครั้งตาม G5) |
| จำนวนคำขอ | **1 คำขอต่อ 1 รายการ** · **1 ภาพเรียกโมเดล 1 ครั้ง** (ห้ามหมุน/พลิกภาพแล้วเรียกหลายครั้งเพื่อเฉลี่ยผล) |

**Body (JSON)**

```json
{
  "item_id": 1234,
  "filename": "p72.png",
  "attempt": 1,
  "track": "B",
  "temperature": 0,
  "max_tokens": 128
}
```

- `attempt` = ครั้งที่เท่าไรของรายการนี้ (เริ่มที่ 1) — จำเป็นเพราะ `fail2` ต้องนับ **แยกต่อ `item_id` รวมทุก upstream** ถ้าให้แต่ละ upstream นับเอง `least_conn` จะทำให้นับเพี้ยนและรายการกลายเป็น `ERROR`
- โหมด `gpu` ส่งภาพจริงไปด้วย (`image_url` แบบ data URI ใน content ของ message) พร้อม **system prompt ชุดเดียว** ที่ใช้ทั้ง Baseline · โมเดลที่เทรน · และ Serving benchmark (`results/train/prompt.md`)

### 5.2 คำตอบ

| กรณี | HTTP | Body | Response header |
|---|---|---|---|
| สำเร็จ | **200** | `{"raw": {"text": "...", "logprobs": [...]}, "answer": {"label":"damaged","p_pct":94,"summary_len":46}, "upstream": "...", "request_id": "..."}` | `X-Upstream` · `X-Request-Id` |
| ล้มเหลว | **500** (หรือ ≠ 200 ใด ๆ) | `{"error":"...","upstream":"..."}` | `X-Upstream` · `X-Request-Id` |
| ตรวจสุขภาพ | **200** | `GET /healthz` → `{"status":"ok","upstream":"mock-ai-0"}` | — |

**`raw.text` ของโมเดล** — JSON 1 ก้อน ช่องเรียงตามนี้

```json
{"label": "damaged", "summary_th": "อาคารในภาพเสียหายและมีน้ำท่วมรอบบ้าน"}
```

**การแปลงเป็น `answer` (ทำที่เว็บ)**

| ช่อง | ที่มา |
|---|---|
| `label` | `damaged` หรือ `undamaged` · ค่าอื่นหรือ JSON แปลงไม่ได้ → `answer` = `null` และรายการเป็น `ERROR` ตาม G5 |
| `p_pct` | `conf_pct` เมื่อ `label` = `damaged` · `100 − conf_pct` เมื่อ `label` = `undamaged` (`conf_pct` คิดจาก logprobs ตามกติกากลาง) |
| `summary_len` | จำนวนตัวอักษรของ `summary_th` หลัง trim (0–2,000) |

**ค่าที่เว็บคำนวณจากไฟล์ภาพจริง (ไม่ได้มาจาก AI)**

| ค่า | นิยาม |
|---|---|
| **S** | ด้านสั้นของภาพ หน่วยพิกเซล → R4: `S < 100` → `INVALID` |
| **W** | จำนวนพิกเซลที่ **R ≥ 230 และ G ≥ 230 และ B ≥ 230** |
| **P** | จำนวนพิกเซลทั้งภาพ → R3: `W × 100 > 60 × P` → `INVALID` (เทียบด้วยจำนวนเต็ม) |

### 5.3 หน้าที่ของ NGINX (ตัวเดียวกันทั้ง 2 โหมด)

| เรื่อง | ค่าที่ตั้ง |
|---|---|
| กระจายงาน | `least_conn` ไป replica ของกลุ่ม GPU 0 (`8001`) และ GPU 1 (`8002`) |
| สตรีม | **`proxy_buffering off`** เพื่อให้ `ttft_ms` วัดได้จริง |
| Failover | `proxy_next_upstream error timeout non_idempotent` · `max_fails` / `fail_timeout` ตั้งเอง (โหมดจำลองใช้ `max_fails=1 fail_timeout=5s`) |
| Request id | `proxy_set_header X-Request-Id $request_id` และ `add_header X-Request-Id $request_id always` |
| Upstream id | upstream ใส่ `X-Upstream` เอง แล้ว NGINX ส่งผ่าน |
| ล็อก | `log_format` แบบ JSON ที่มี `request_id` · `upstream_addr` · `msec` · `tag` เขียนที่ `hw/app/logs/nginx_access.log` (mount ออกนอก container) |

> ทุก `request_id` ในไฟล์ผล (`predictions.jsonl` · `loadgen_raw.jsonl` · `E2E.md`) ต้องหาเจอใน `nginx_access.log` แบบ **1 : 1** (K7)

### 5.4 โหมด gpu ต่างจากโหมด mock อย่างไร

| ส่วน | `AI_MODE=mock` | `AI_MODE=gpu` |
|---|---|---|
| `AI_BASE_URL` | `http://nginx:8080` | `http://<ip เครื่องเช่า>:8080` |
| `AI_API_KEY` | `hw-local-key` | คีย์จริง (ไม่ commit) |
| upstream | `mock-ai-0` · `mock-ai-1` ตอบจาก **ชื่อไฟล์** `p<p_pct>` | **vLLM** (OpenAI-compatible) เปิด `Qwen3-VL-2B-Instruct` + LoRA adapter · 1 replica ต่อ GPU · `CUDA_VISIBLE_DEVICES=0` / `=1` |
| เส้นทางภายใน | NGINX → `mock-ai-*:8080` | NGINX → `127.0.0.1:8001` / `127.0.0.1:8002` ที่ endpoint `/v1/chat/completions` ของ vLLM |
| สคริปต์ `loadgen` | — | ยิง `http://127.0.0.1:8080/v1/chat/completions` ผ่าน NGINX เสมอ พร้อม `stream: true` · `temperature: 0` · `max_tokens: 128` · `stream_options: {"include_usage": true}` |
| contract ที่เว็บเห็น | **เหมือนกันทุกช่อง** — เว็บและโมดูลกติกาไม่ต้องแก้แม้แต่บรรทัดเดียว | |

---

## 6. การออกแบบ Outbox / Dispatcher (G3 · G4 · G5 · G6)

ตาราง `items` ทำหน้าที่ Outbox: ทุกรายการถูก **INSERT พร้อมสถานะ `QUEUED` ในทรานแซกชันเดียวกับการรับชุด** จึงไม่มีงานหายและไม่มีงานค้างที่ไม่มีใครหยิบ

### 6.1 G3 · ชุดด่วน ≤ 5 รายการ

- ตรวจที่ **`POST /api/batches` ก่อนเขียนอะไรลงฐานข้อมูล/ดิสก์** → `urgent && files.length > 5` → ปฏิเสธ **ทั้งชุด** (HTTP 400 + ข้อความใน `submit-error`)
- ค่าธงด่วนเก็บที่คอลัมน์ `items.urgent` (ไม่ใช่ตารางแยก) เพราะ G4 ต้องอ่านพร้อมกับคิวในคำสั่งเดียว
- ลำดับการตรวจคือ **G1 → G2 → G3 → G6** เพื่อให้ชุดที่ผิดถูกปฏิเสธก่อนเสีย I/O และ **ไม่มีแถวใดถูกบันทึก**

### 6.2 G4 · ด่วน : ปกติ = 4 : 1 และ `seq` เรียงทั้งระบบ

หยิบ 1 รายการ = **1 ทรานแซกชัน** ที่ทำ 4 อย่างตามลำดับนี้ (`web/lib/dispatcher.ts` ฟังก์ชัน `pickNext()`)

1. **ล็อกแถว `dispatcher_state`**
   `SELECT next_seq, paused FROM dispatcher_state WHERE singleton FOR UPDATE`
   → ทำให้ worker ทั้ง 4 ตัว **หยิบทีละตัวทั้งระบบ** `seq` จึงเรียงจริงและไม่มีเลขซ้ำ/ข้าม และอ่านค่า `paused` ล่าสุดเสมอ
2. **ตรวจ 4 `seq` ล่าสุด**
   `SELECT urgent FROM items WHERE seq IS NOT NULL ORDER BY seq DESC LIMIT 4`
   → ถ้าได้ครบ 4 แถวและ **เป็นด่วนทั้งหมด** ถือว่า "ด่วนติดกันครบ 4" แล้ว
3. **เลือกกลุ่มที่จะหยิบ**
   - ด่วนติดกันครบ 4 → หยิบ **กลุ่มปกติ** ก่อน · ถ้า **ไม่มีปกติรอ** ค่อยหยิบด่วนต่อ (ตรงกับ "ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้")
   - ยังไม่ครบ 4 → หยิบ **กลุ่มด่วน** ก่อน · ไม่มีด่วนค่อยหยิบปกติ
   - ภายในกลุ่มเดียวกันเรียง `ORDER BY created_at, id LIMIT 1 FOR UPDATE SKIP LOCKED` (เวลาที่รับเข้ามา)
4. **ตั้งสถานะและเลขลำดับ**
   `UPDATE items SET status='PROCESSING', attempts = attempts + 1, picked_at = now(), seq = COALESCE(seq, $next_seq)`
   → `seq` ถูกตั้ง **เฉพาะการหยิบครั้งแรก** (`COALESCE`) การลองซ้ำตาม G5 จึง **ไม่กินเลขใหม่** · `next_seq` ขยับเฉพาะเมื่อมีการใช้เลขใหม่จริง

`FOR UPDATE SKIP LOCKED` ทำให้ worker ตัวอื่นข้ามแถวที่ถูกจองแล้วแทนที่จะรอ — ได้ขนานจริงโดยไม่มีงานซ้ำ
`seq` ยังเป็น **ตัวตัดสินลำดับใน `batch-summary`** เมื่อ `p_pct` เท่ากัน

### 6.3 G5 · ลองซ้ำรวมไม่เกิน 3 ครั้ง

- `attempts` **+1 ทุกครั้งที่หยิบ** (รวมครั้งที่กำลังยิง) จึงเป็นตัวนับที่ถูกต้องเสมอ และถูกส่งไปกับ body ช่อง `attempt`
- ล้มเหลว = HTTP ≠ 200 **หรือ** เกิน 60 วินาที (`AbortController`) **หรือ** **JSON ของโมเดลแปลงไม่ได้ / `label` ไม่ใช่ `damaged` หรือ `undamaged`** (เฉพาะแทร็ก B)
- `attempts < 3` → `UPDATE status='QUEUED'` (กลับเข้าคิว · `seq` เดิม) · `attempts = 3` → `UPDATE status='ERROR'` และ `answer = NULL` **ไม่มีครั้งที่ 4**
- รายการที่ค้าง `PROCESSING` เกิน 90 วินาที (เช่น process ตายกลางทาง) ถูกกวาดคืน: `attempts < 3` → `QUEUED` · ไม่งั้น → `ERROR`
- ผล: `fail2` → สำเร็จครั้งที่ 3 `data-attempts="3"` · `poison` → `ERROR` `data-attempts="3"`

### 6.4 G6 · เพดาน 200 และ HTTP 429

- ทำใน **ทรานแซกชันเดียวกับการ INSERT** และเปิดด้วย `SELECT pg_advisory_xact_lock(4206)` → กัน race ระหว่าง "นับ P" กับ "แทรกแถว" เมื่อเจ้าหน้าที่ทั้งสองพื้นที่กดส่งพร้อมกัน (ถ้าไม่ล็อก สองชุดอาจนับ P ค่าเดียวกันแล้วทะลุ 200 ทั้งคู่)
- `P = SELECT count(*) FROM items WHERE urgent = FALSE AND status IN ('QUEUED','PROCESSING')`
- `P + n > 200` → `ROLLBACK` แล้วตอบ **HTTP 429** + `Retry-After: max(60, ⌈(P+n−200)/8⌉×60)` (ค่าคงที่ระบายคิว = 8 รายการต่อนาที)
- **ชุดด่วนข้ามขั้นตอนนี้ทั้งหมด** — ไม่นับ P และไม่ถูกปฏิเสธด้วยกติกานี้
- `/telemetry` ช่อง `telemetry-pending` แสดงค่า P ตัวเดียวกัน เพื่อให้ผู้ดูแลระบบเห็นว่าใกล้ชนเพดานหรือยัง

---

## 7. ข้อกำหนดของเว็บเพื่อการตรวจ (5 ส่วน)

คัดมาจากโจทย์กลางหัวข้อ "ข้อกำหนดของเว็บเพื่อการตรวจ" · ชุดทดสอบ Playwright ของผู้สอนรันใน GitHub Actions กับเว็บ **โหมดจำลอง**

### ส่วนที่ 1 · การเปิดระบบ

```bash
cd hw/app
cp .env.example .env
docker compose up -d --build
```

- หลังคำสั่งที่ 3 จบ `GET http://127.0.0.1:3430/api/health` ต้องตอบ **200** พร้อม `{"status":"ok"}` ภายใน **600 วินาที** โดย **ไม่ต้องแก้ไฟล์ใด**
- ชื่อ service ใน `docker-compose.yml` ต้องเป็น: **`web` · `db` · `nginx` · `mock-ai-0` · `mock-ai-1`**
- NGINX ของโหมดจำลองใช้ `least_conn` + Failover และรูปแบบล็อกเดียวกับฝั่ง GPU · เขียนล็อกที่ `hw/app/logs/nginx_access.log` (mount ออกนอก container)
- ชุดขนาด **30 รายการ** ต้องได้สถานะสุดท้ายครบภายใน **60 วินาที**

**`.env.example`**

```dotenv
AI_MODE=mock
ENABLE_TEST_API=1
TEST_KEY=hw-test-key
BUG_MODE=0
MOCK_DELAY_MS=200
STUDENT_TAG=hw-42b-pnb19o
AI_BASE_URL=http://nginx:8080
AI_API_KEY=hw-local-key
DATABASE_URL=postgresql://hw:hw@db:5432/hw
TZ=Asia/Bangkok
```

### ส่วนที่ 2 · บัญชีทดสอบ

รหัสผ่านของทุกบัญชีคือ `Hw-test-pass` (seed ตอน migrate · ใช้ได้เฉพาะโหมดจำลอง)

| ชื่อผู้ใช้ | บทบาท | หน่วยงาน | ในเรื่อง StormEye |
|---|---|---|---|
| `staff1` | ผู้ส่งงาน (submitter) | `U1` | เจ้าหน้าที่พื้นที่ชายฝั่ง |
| `staff2` | ผู้ส่งงาน (submitter) | `U2` | เจ้าหน้าที่พื้นที่ตอนใน |
| `reviewer1` | ผู้ตรวจทาน (reviewer) | ทุกหน่วยงาน | หัวหน้าศูนย์บรรเทาสาธารณภัย |
| `admin1` | ผู้ดูแลระบบ (admin) | — | เจ้าหน้าที่ไอทีของศูนย์ |

### ส่วนที่ 3 · ตัวประมวลผลจำลองและ API สำหรับทดสอบ

**mock-ai**

- `mock-ai-0` และ `mock-ai-1` ใช้ **API contract เดียวกับฝั่ง GPU** (ข้อ 5) · หน่วง `MOCK_DELAY_MS` (ค่าตั้งต้น 200 ms) ต่อรายการ
- ผลของโมเดลมาจาก **ชื่อไฟล์** รูปแบบ `p<p_pct>` · ต่อท้ายได้ เช่น `p72_a.png` · ชื่อไฟล์แบบอื่น → **`p10`**
- `label` = `damaged` เมื่อ `p_pct ≥ 50` นอกนั้น `undamaged` · `summary_th` = `สรุปจำลอง p<p_pct>`
- **S และ W ไม่อยู่ในชื่อไฟล์** — เว็บต้องอ่านจากไฟล์ภาพจริงเสมอ ทั้งโหมด `mock` และ `gpu`
- ชื่อไฟล์มีคำว่า **`poison`** → ตอบ **HTTP 500 ทุกครั้ง**
- ชื่อไฟล์มีคำว่า **`fail2`** → ตอบ 500 ใน **2 ครั้งแรกของรายการนั้น** แล้วตอบปกติครั้งที่ 3 (นับ **แยกต่อ `item_id`** รวมทุก upstream)
- ทุกคำตอบแนบ header **`X-Upstream`** และ **`X-Request-Id`**

**API ทดสอบ** (เปิดเมื่อ `ENABLE_TEST_API=1` · ต้องมี header `X-Test-Key: hw-test-key`)

| API | ผล |
|---|---|
| `POST /api/test/reset` | ล้าง items / ผล / รายงานทั้งหมด · **คงบัญชีผู้ใช้** · ตั้ง Dispatcher = ทำงาน · ตั้ง `seq` กลับเป็น **0** (รายการถัดไปได้ 1) |
| `POST /api/test/dispatcher` body `{"paused": true}` หรือ `{"paused": false}` | หยุด / เปิด Dispatcher (ใช้ทดสอบ G4 และ G6: หยุด → ส่งชุด → เปิด) |

### ส่วนที่ 4 · หน้าเว็บและ data-testid

| หน้า | เส้นทาง | `data-testid` ที่ต้องมี |
|---|---|---|
| เข้าสู่ระบบ | `/login` | `login-username` · `login-password` · `login-submit` · `login-error` |
| ส่งงาน | `/submit` | `submit-files` (input type=file เลือกหลายไฟล์) · `submit-urgent` (checkbox) · `submit-send` · `submit-error` |
| ผล | `/results` | `result-row` (1 แถวต่อ 1 รายการ) · ในแถวมีปุ่ม `override-open` (เห็นเฉพาะผู้มีสิทธิ์) |
| แก้ผล | กล่องโต้ตอบ | `override-status` (select) · `override-reason` · `override-submit` · `override-error` |
| รายงานรายวัน | `/report` | `report-date` (input type=date) · `report-row` (1 แถวต่อ 1 หน่วยงาน) · `report-export-csv` |
| สถานะระบบ | `/telemetry` | `telemetry-pending` · `upstream-row` (1 แถวต่อ 1 upstream) |
| **รายละเอียดชุดงาน (เฉพาะแทร็ก B)** | หน้ารายละเอียดของ `batch_id` | **`batch-summary`** |
| ทุกหน้า | — | `build-stamp` ท้ายหน้า |

**แอตทริบิวต์ที่ต้องมี**

| องค์ประกอบ | แอตทริบิวต์ |
|---|---|
| `result-row` | `data-item` (ชื่อไฟล์) · `data-unit` · `data-urgent` (`true`/`false`) · `data-status` · `data-original-status` · `data-seq` (ลำดับที่ Dispatcher หยิบครั้งแรก เริ่มที่ 1 เพิ่มทีละ 1 ทั้งระบบ · ว่างเมื่อยังไม่ถูกหยิบ) · `data-attempts` (0–3) · `data-upstream` · `data-request-id` |
| `report-row` | `data-unit` · `data-ok-rate` (เช่น `90.0` หรือ `NA`) · `data-alert` (`red`/`none`) · `data-total` · `data-n-ok` · `data-n-warn` · `data-n-alert` · `data-n-invalid` · `data-n-error` |
| `upstream-row` | `data-upstream` (ค่าเดียวกับ `X-Upstream`) · `data-state` (`up`/`down`) · `data-count` (จำนวนคำตอบจาก upstream นี้ตั้งแต่ reset) |

`build-stamp` แสดง `STUDENT_TAG` (`hw-42b-pnb19o`) · `AI_MODE` · short commit · เวลา **UTC** ของเซิร์ฟเวอร์ · โหมด `gpu` เพิ่ม instance id ของ Vast.ai

`upstream-row` `data-state` = `down` เมื่อคำขอล่าสุดไป upstream นั้น **ล้มเหลว** หรือ **ไม่มีคำตอบจาก upstream นี้ใน 30 วินาทีล่าสุดขณะที่ upstream อื่นมี**

**กติกาหน้าจอ**

- `/results` แสดงทุกแถวที่มีสิทธิ์เห็นใน **หน้าเดียว ไม่แบ่งหน้า** (≥ 300 แถว) · **รายการใหม่อยู่บน**
- `/report` เปิดมาเป็น **วันนี้ตาม Asia/Bangkok** · `total` = `OK+WARN+ALERT+INVALID+ERROR` (ไม่นับ `QUEUED`/`PROCESSING`)
- ชุดที่ถูกปฏิเสธ → ข้อความใน `submit-error` และ **ไม่บันทึกรายการใดในชุดนั้นเลย** · การปฏิเสธตาม G6 ต้องเป็น **HTTP 429 + `Retry-After`** ที่ API ส่งชุด
- ผู้ใช้ที่ไม่มีสิทธิ์เข้าหน้าใด → redirect `/login` หรือ HTTP **403**
- **แทร็ก B เพิ่ม:** หน้ารายละเอียดชุดงานมี `data-testid="batch-summary"` แสดง **จำนวนรายการต่อสถานะ** และ **`summary_th` ของ 3 รายการที่ `p_pct` สูงสุด** (มาก → น้อย · เท่ากันเรียงตาม `data-seq`)

### ส่วนที่ 5 · สิ่งที่ชุดทดสอบของผู้สอนตรวจ (หมวด V · 22 คะแนน · K14)

| รหัส | ทดสอบอะไร | กติกา | คะแนน |
|---|---|---|---|
| **V1** | เปิดระบบได้ · `/api/health` · ล็อกอินครบ 4 บัญชี · รหัสผิดเข้าไม่ได้ · รายการปกติได้ `OK` | — | 1 |
| **V2 · V3 · V4 · V5** | กติกาเฉพาะของโจทย์ที่ค่าขอบ **3 จุด** ตามตารางในไฟล์โจทย์ | R1 · R2 · R3 · R4 | ข้อละ 2 |
| **V6** | รายการที่เข้าหลายเงื่อนไขได้สถานะตามลำดับ | G7 | 1 |
| **V7** | ขนาดชุด 30 และ 31 · ขนาดรายการพอดีขีดจำกัดและเกิน | G1 · G2 | 1 |
| **V8** | ชุดด่วน 5 รายการรับ · 6 รายการปฏิเสธ · `data-urgent` ถูก | G3 | 1 |
| **V9** | หยุด Dispatcher → ส่งปกติ 10 และด่วน 5 + 5 → เปิด → ตรวจ `data-seq` ว่าไม่มีด่วนติดกันเกิน 4 ขณะมีปกติรอ และด่วนทุกรายการถูกหยิบก่อนปกติรายการที่ 3 | G4 | 1 |
| **V10** | `fail2` ได้ผลปกติ `data-attempts` = 3 · `poison` ได้ `ERROR` `data-attempts` = 3 · รายการอื่นในชุดได้ผลครบ | G5 | 1 |
| **V11** | หยุด Dispatcher → ค้าง 200 รับ · รายการที่ 201 ได้ **429** + `Retry-After: 60` · ชุดด่วนยังรับ | G6 | 1 |
| **V12** | การแก้ผล: สิทธิ์ · เหตุผล 9 · 10 · 11 ตัวอักษร · สถานะเดิมยังอยู่ | G8 | 1 |
| **V13** | อัตราปกติและสีแดงที่ค่าขอบ 3 จุด · ไม่นับ `INVALID` · เปลี่ยนตามการแก้ผล (1) · ไฟล์ CSV คอลัมน์ถูกและตัวเลขตรงกับ `report-row` (1) | G9 · G10 · G11 | 2 |
| **V14** | `staff2` ไม่เห็นรายการของ `U1` · `admin1` ส่งงานและแก้ผลไม่ได้ · `staff1` เปิด `/telemetry` ไม่ได้ | G12 | 1 |
| **V15** | ส่ง 30 รายการ → `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ และ `nginx_access.log` มี upstream 2 ที่อยู่ | — | 1 |
| **V16** | `docker compose stop mock-ai-1` → รอ 10 วินาที → ส่ง 20 รายการ → ได้สถานะสุดท้ายที่ไม่ใช่ `ERROR` ครบ 20 | — | 1 |
| **V17** | เปิดเว็บด้วย `BUG_MODE=1` แล้วชุดทดสอบของผู้สอนไม่ผ่านอย่างน้อย 3 กติกา (ในกลุ่ม R1–R4 และ G3–G6) | — | 1 |

**การให้คะแนน:** V2–V5 ถูกครบ 3 จุดได้ 2 · ผิด 1 จุดได้ 1 · ผิดตั้งแต่ 2 จุดได้ 0 · V13 ได้ส่วนละ 1 ตามวงเล็บในแถว · ข้ออื่นได้คะแนนเมื่อผ่านทุกเงื่อนไขในแถว ไม่ผ่านเงื่อนไขใดได้ 0

---

## 8. การตัดสินใจออกแบบที่สำคัญ

| หัวข้อ | เลือก | เหตุผล |
|---|---|---|
| คิวงาน | ตาราง PostgreSQL + `FOR UPDATE SKIP LOCKED` | โจทย์ห้ามใช้ message broker · ได้ transaction เดียวกับการรับชุด (Outbox) จึงไม่มีงานหาย |
| `seq` เรียงทั้งระบบ | ล็อกแถว `dispatcher_state` ด้วย `FOR UPDATE` | ถ้าใช้ sequence ของ PostgreSQL เฉย ๆ worker 4 ตัวจะได้เลขสลับกับลำดับหยิบจริง ทำให้ V9 ตรวจ G4 ไม่ผ่าน และ `batch-summary` ตัดสินลำดับเมื่อ `p_pct` เท่ากันไม่ได้ |
| กันแข่งที่เพดาน G6 | `pg_advisory_xact_lock(4206)` | ล็อกเฉพาะช่วงตรวจ P + INSERT · ไม่ล็อกทั้งตารางจึงไม่กระทบ Dispatcher |
| ตำแหน่งของกติกา | โมดูลเดียว `web/lib/rules.ts` | โจทย์บังคับให้โค้ดกติกาเป็นชุดเดียวกันทั้ง mock และ gpu · ทำให้ unit test ยิงค่าขอบได้โดยไม่ต้องเปิด container |
| S และ W | อ่านจากไฟล์ภาพที่เว็บเก็บไว้ ไม่พึ่งชื่อไฟล์และไม่พึ่ง AI | โจทย์บังคับ · และทำให้ R3/R4 ทดสอบได้เหมือนกันทั้ง 2 โหมด |
| เทียบเมฆบัง | `W × 100 > 60 × P` (จำนวนเต็ม) | กันค่าเพี้ยนจาก float ที่ค่าขอบ 60 แถวพอดี |
| Dispatcher | worker ใน process ของ `web` (4 loop) | ลด service ที่ต้องเปิดใน 600 วินาทีแรก · ยังขนานพอสำหรับ "30 รายการใน 60 วินาที" ที่ `MOCK_DELAY_MS=200` |
| NGINX สำหรับ LLM | `proxy_buffering off` | ถ้าเปิด buffering ไว้ `ttft_ms` จะวัดได้ช้ากว่าความจริงและ SLO p95 ≤ 2,000 ms จะเพี้ยน |

> `BUG_MODE=1` ทำให้กติกา 3 ข้อผิดที่ค่าขอบโดยตั้งใจ (ดู `docs/BUGS-SECRET.md`) · `BUG_MODE=0` ต้องถูกต้องทุกข้อเสมอ
