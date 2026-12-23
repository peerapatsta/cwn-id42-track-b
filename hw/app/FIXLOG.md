# FIXLOG — บั๊กที่แก้รอบนี้ (แทร็ก B · `hw-42b-pnb19o`)

> โค้ดของแทร็ก A และ B เหมือนกันทุกไฟล์ ยกเว้น `.env.example` (`STUDENT_TAG`) และ `nginx/nginx.conf`
> (ช่องป้ายเครื่องใน `log_format` เป็นข้อความตายตัวต่อแทร็กตามโจทย์) · FIXLOG ฉบับนี้เหมือนกันทั้ง 2 แทร็ก

## วิธีพิสูจน์

| | คำสั่ง |
|---|---|
| ก่อนแก้ | สำเนาโค้ดเดิม (ย้อนทุกไฟล์ด้านล่างกลับ) `docker compose -p fixbefore up -d --build` · `WEB_PORT=3443` |
| หลังแก้ | แทร็ก A `docker compose -p fixa up -d --build` (`WEB_PORT=3441`) · แทร็ก B `-p fixb` (`WEB_PORT=3442`) |

ยิงผ่าน `POST /api/batches` ด้วย HTTP Basic `staff1:Hw-test-pass` แล้วอ่าน `data-*` จาก `/results` `/report` `/telemetry`
ทั้งสองฝั่งรันบนเครื่องเดียวกัน วันที่ 2026-12-23 · Docker 27.5.1

---

## บั๊ก 1 — `data-alert` ใช้ค่า `ok` แทน `none` (G10 / V13)

* **ไฟล์:** `web/app/report/page.tsx` บรรทัด 69 (แอตทริบิวต์ของ `report-row`)
* **เดิม:** `data-alert={red ? "red" : "ok"}`
* **แก้เป็น:** `data-alert={red ? "red" : "none"}`
* **เหตุผล:** โจทย์กลาง หัวข้อ "หน้าเว็บและ data-testid" กำหนดว่า `report-row` ต้องมี `data-alert` ค่า **`red`/`none`**

**ผลรันจริง**

| | `data-alert` ของแถวที่อัตราปกติ **ไม่ต่ำกว่า** เกณฑ์ |
|---|---|
| ก่อนแก้ | `ok` |
| หลังแก้ (A) | `none` — U1 อัตรา `60.0` = เกณฑ์ A พอดี → `none` · U2 อัตรา `50.0` < 60 → `red` |
| หลังแก้ (B) | `none` — U1 อัตรา `50.0` = เกณฑ์ B พอดี → `none` · U2 อัตรา `33.3` < 50 → `red` |

> **ข้อควรรู้:** `tests/dod.spec.ts` (DoD10) ยังเขียนว่า `expect(u1.alert).toBe("ok")` ซึ่งขัดกับโจทย์กลาง
> ไฟล์เทสนั้นห้ามแก้ตามคำสั่งงาน จึงปล่อยให้ขัดกันไว้ — **สเปกเป็นตัวตัดสิน** ถ้าจะให้ DoD10 ผ่านด้วย
> ต้องแก้บรรทัดนั้นใน `tests/dod.spec.ts` เป็น `"none"`

---

## บั๊ก 2 — `telemetry-pending` นับรายการด่วนรวมเข้าไปด้วย

* **ไฟล์:** `web/app/telemetry/page.tsx` บรรทัด 33
* **เดิม:** `SELECT count(*)::int AS pending FROM items WHERE status IN ('QUEUED', 'PROCESSING')`
* **แก้เป็น:** `... WHERE urgent = FALSE AND status IN ('QUEUED', 'PROCESSING')`
* **เหตุผล:** โจทย์กลางนิยาม `telemetry-pending` = "จำนวนรายการ **ปกติ** ที่ `QUEUED` + `PROCESSING`" (ค่าเดียวกับ P ของ G6)

**ผลรันจริง** — หยุด dispatcher → ส่งปกติ 200 + ด่วน 5

| | `telemetry-pending` |
|---|---|
| ก่อนแก้ | **205** |
| หลังแก้ (A) | **200** |
| หลังแก้ (B) | **200** |

---

## บั๊ก 3 — แทร็ก B ได้ `ERROR` ทุกรายการ (คืน 12 คะแนน)

**ต้นเหตุ:** ไม่มีที่ไหนเรียก `configureDispatcher()` เลย → `hooks.loadInput` เป็น `undefined`
→ `AiInput.imageStats` ไม่ถูกส่ง → `computeStatus("B", answer, undefined)` โยน `Error("track B requires image stats")`
→ `settle()` ถือเป็นล้มเหลวตาม G5 → ลองซ้ำ 3 ครั้ง → `ERROR`
ซ้อนด้วยบั๊กที่ 2: `callAi()` ไม่ส่ง `track` ไปใน body แต่ `mock-ai/server.js` อ่าน `body.track` และ default เป็น `"A"`
→ ต่อให้มี `imageStats` ก็จะได้ `answer` ของแทร็ก A (`cola`/`fanta`/`sprite`) แทน `p_pct`

**สิ่งที่แก้**

| ไฟล์ | ทำอะไร |
|---|---|
| `web/instrumentation.ts` | เรียก `configureDispatcher({ loadInput })` **ก่อน** `startDispatcher()` |
| `web/lib/ai-input.ts` *(ใหม่)* | hook `loadInput(item)` — อ่านไฟล์ภาพที่ `${UPLOAD_DIR:-/data/uploads}/<batch_id>/<item_id>` (ที่เดียวกับที่ `web/app/api/batches/route.ts` เขียนไว้) แล้วคืน `imageStats` · แทร็ก A คืน `undefined` (ไม่ต้องเปิดไฟล์) |
| `web/lib/png.ts` *(ใหม่)* | ตัวอ่าน PNG เขียนเอง ใช้ `node:zlib` เท่านั้น — un-filter สแกนไลน์ครบ 5 แบบ · bit depth 1/2/4/8/16 · color type 0/2/3/4/6 · รองรับ Adam7 · นับ S/W/P จากพิกเซลจริง |
| `web/lib/image-stats.ts` *(ใหม่)* | เลือกตัวถอดรหัสตามลายเซ็นไฟล์ · JPEG ใช้ `jpeg-js` (JavaScript ล้วน ไม่มี native binding) · ถ้าถอด JPEG เต็มไม่ได้จึงค่อยถอยไปอ่านขนาดจาก SOF (W = 0) — ไม่กระทบ R3 เพราะโจทย์บังคับว่าภาพทดสอบ R3 ต้องเป็น PNG |
| `web/lib/png.test.ts` *(ใหม่)* | เทสหน่วยของตัวอ่าน PNG ที่ค่าขอบ R3/R4 (`npm test` ในโฟลเดอร์ `web`) |
| `web/package.json` | เพิ่ม `"jpeg-js": "0.4.4"` (ไม่มี dependency ย่อย · ไม่ต้องแก้ Dockerfile) |
| `web/lib/dispatcher.ts` | `callAi()` ส่ง `track: trackFromTag(STUDENT_TAG)` ไปใน body และส่ง `conf_threshold` เมื่อเป็นแทร็ก A |
| `mock-ai/server.js` บรรทัด 75 | `label: p >= 50 ? "damaged" : "intact"` → `"undamaged"` ตามโจทย์ |

**ผลรันจริง — ค่าขอบแทร็ก B 16 รายการ (แอปจริงที่ `WEB_PORT=3442`)**

| ไฟล์ / ภาพ | ต้องได้ | ก่อนแก้ | หลังแก้ |
|---|---|---|---|
| `p39` (เทา 128×128) | `WARN` (R2) | `ERROR` | **`WARN`** |
| `p40` | `WARN` | `ERROR` | **`WARN`** |
| `p41` | `WARN` | `ERROR` | **`WARN`** |
| `p69` | `WARN` | `ERROR` | **`WARN`** |
| `p70` | `ALERT` | `ERROR` | **`ALERT`** |
| `p71` | `ALERT` | `ERROR` | **`ALERT`** |
| `p34` | `OK` | `ERROR` | **`OK`** |
| `p35` | `WARN` | `ERROR` | **`WARN`** |
| `p36` | `WARN` | `ERROR` | **`WARN`** |
| `p10` · PNG 100×100 ขาว 59 แถว | `OK` | `ERROR` | **`OK`** |
| `p10` · PNG 100×100 ขาว 60 แถว | `OK` | `ERROR` | **`OK`** |
| `p10` · PNG 100×100 ขาว 61 แถว | `INVALID` | `ERROR` | **`INVALID`** |
| `p10` · เทา 99×128 | `INVALID` | `ERROR` | **`INVALID`** |
| `p10` · เทา 100×128 | `OK` | `ERROR` | **`OK`** |
| `p10` · เทา 101×128 | `OK` | `ERROR` | **`OK`** |
| `house.png` (เทา 128×128) | `OK` | `ERROR` | **`OK`** |

ทั้ง 16 รายการเสร็จใน **1.6 วินาที** · `data-attempts` = 1 ทุกแถว (ก่อนแก้เป็น 3 ทุกแถว)

> **`p39` ต้องเป็น `WARN` ไม่ใช่ `OK`** — `problems_06_stormeye.md` บรรทัด 242 เขียนว่า `p39 → WARN (จาก R2)`
> และบรรทัด 300 (TC-R1-1) ก็ระบุ `WARN` · R2 คือ "35 ≤ p_pct ≤ 65 → อย่างน้อย `WARN`" ซึ่งมีผลจริงเฉพาะช่วง 35–39

**ผลรันเพิ่มเติม (หลังแก้)**

| เคส | ผล |
|---|---|
| G7: `p90` + ขาว 61 แถว · `p90` + 99×128 | `INVALID` · `INVALID` (ถูก) |
| `p50` / `p49` | `answer.label` = `damaged` / `undamaged` (ถูก) |
| JPEG เทา 128×128 ชื่อ `p45` | `WARN` — อ่าน JPEG ได้จริง |
| JPEG เทา 99×128 ชื่อ `p10` | `INVALID` (R4 จากขนาดจริงในไฟล์ JPEG) |
| JPEG ขาวล้วน 100×100 ชื่อ `p10` | `INVALID` (R3 — นับ W จากพิกเซล JPEG จริง ไม่ได้สมมติว่า W = 0) |

---

## บั๊ก 4 — รูปแบบล็อก NGINX ไม่ตรงสเปก + `X-Request-Id` ซ้ำ

* **ไฟล์:** `nginx/nginx.conf` (เขียนใหม่ทั้งไฟล์) และ `mock-ai/server.js` บรรทัด 97–98

**เดิม** — `log_format cwn_access escape=json ...` ฝังข้อความ `"tag":"cwn-final-42"` · error log ชื่อ `error.log` · `add_header X-Request-Id` อยู่ใน `location` ขณะที่ mock-ai ก็ตั้ง header นี้เองด้วย

**ใหม่** — ตามหัวข้อ "รูปแบบล็อก NGINX" ของโจทย์กลาง

```nginx
error_log  /var/log/nginx/nginx_error.log warn;            # main context กัน nginx สร้าง error.log ตามค่าเริ่มต้น
log_format hw '$request_id|$msec|$upstream_addr|$upstream_response_time|$request_time|$status|$request_method|$uri|hw-42b-pnb19o';
access_log /var/log/nginx/nginx_access.log hw;
add_header X-Request-Id $request_id always;
add_header X-Upstream   $upstream_addr always;
client_max_body_size 32m;
```

เก็บ `least_conn` · `max_fails=1 fail_timeout=5s` · `proxy_next_upstream error timeout non_idempotent` · `proxy_next_upstream_tries 2` ไว้เหมือนเดิม
แทร็ก A ใช้ป้าย `hw-42a-gakesk` ในช่องสุดท้าย

**แก้ผลข้างเคียงของ header ซ้ำ**

* `mock-ai/server.js` **ไม่** ตั้ง `X-Request-Id` เองแล้ว (ปล่อยให้ NGINX เป็นเจ้าของ) — ยังตั้ง `X-Upstream: mock-ai-N` ไว้ เพราะ `upstream-row` ต้องใช้ชื่อนี้
* `web/lib/dispatcher.ts` เพิ่ม `firstHeaderValue()` อ่านเฉพาะค่าแรกของ `X-Upstream` / `X-Request-Id` เพราะ `add_header` ของ NGINX ต่อท้ายค่าที่ upstream ส่งมา (`X-Upstream` จึงมาเป็น `mock-ai-0, 172.x.x.x:8080`)

**ผลรันจริง**

| | ก่อนแก้ | หลังแก้ |
|---|---|---|
| บรรทัดใน `logs/nginx_access.log` | `{"time":"...","msec":"...","request_id":"40703c91...","tag":"cwn-final-42",...}` | `23db2cf7a5ebe35b70df5baf38008730｜1798024226.511｜172.23.0.3:8080｜0.201｜0.201｜200｜POST｜/predict｜hw-42b-pnb19o` |
| ไฟล์ error log | `logs/error.log` | `logs/nginx_error.log` (ว่าง ไม่มี error) |
| `data-request-id` | `d5b574de33d66dc76a84ae4dfbe10df1, d5b574de33d66dc76a84ae4dfbe10df1` | `ea420aa37bd5125ab682f573be075020` (ฐานสิบหก 32 ตัว ค่าเดียว) |
| `data-upstream` | `mock-ai-1` | `mock-ai-1` (ไม่เปลี่ยน) |
| K7 (`request_id` 1 : 1 กับล็อก) | — | ส่ง 30 รายการ → ทุก `data-request-id` หาเจอใน `nginx_access.log` ครบ 30/30 |

(เครื่องหมาย `｜` ในตารางด้านบนแทน `|` จริงในไฟล์ล็อก เพื่อไม่ให้ตารางมาร์กดาวน์เพี้ยน)

---

---

## บั๊ก 5 — ไม่มี `data-testid="batch-summary"` (ข้อกำหนดเพิ่มของแทร็ก B · TC-SUM-1)

โจทย์ข้อ 6 StormEye บรรทัด 194 กำหนดว่า "หน้ารายละเอียดของชุดงาน มี `data-testid="batch-summary"`
แสดงจำนวนรายการต่อสถานะ และ `summary_th` ของ 3 รายการที่ `p_pct` สูงสุดของชุด (เรียงจากมากไปน้อย
เท่ากันให้เรียงตาม `data-seq`)" — เดิมค้นทั้ง 2 แทร็กแล้ว **ไม่มี testid นี้อยู่ที่ไหนเลย**

**สิ่งที่เพิ่ม**

| ไฟล์ | ทำอะไร |
|---|---|
| `web/app/batch/[id]/page.tsx` *(ใหม่)* | หน้ารายละเอียดชุดงานที่ `/batch/<batch_id>` · มี `data-testid="batch-summary"` พร้อม `data-total` `data-n-ok` `data-n-warn` `data-n-alert` `data-n-invalid` `data-n-error` `data-n-pending` · ภายในมี `batch-status-count` ต่อสถานะ และ `<ol data-testid="batch-top-summaries">` ที่มี `batch-top-item` 3 รายการ (แต่ละอันมี `data-item` `data-seq` `data-p-pct` `data-status` และข้อความ `summary_th`) · ตารางรายการในชุดใช้ `batch-item` · มี `build-stamp` ท้ายหน้า |
| `web/app/results/page.tsx` | `result-row` เพิ่ม `data-batch` และลิงก์ `batch-open` ไปหน้ารายละเอียดชุด (SELECT เพิ่มคอลัมน์ `batch_id`) |

**ที่มาของข้อมูล** — ไม่ต้องแก้ `settle()` เพราะ `items.raw` เก็บคำตอบดิบของ mock ไว้ครบอยู่แล้ว
(`{"p_pct":…, "summary_th":"สรุปจำลอง p<p_pct>"}`) ส่วน `items.answer` มี `p_pct` · หน้าอ่าน
`p_pct` จาก `answer` แล้ว fallback ไป `raw` · อ่าน `summary_th` จาก `answer` → `raw.summary_th` →
`JSON.parse(raw.text).summary_th` (รองรับรูปแบบคำตอบของ vLLM ฝั่ง GPU ที่คำตอบอยู่ใน `raw.text`)

**สิทธิ์** — ใช้กติกาเดียวกับ `/results` ตาม G12: ผู้ส่งงานเปิดได้เฉพาะชุดของหน่วยตัวเอง
(หน่วยอื่น → redirect `/login`) · ผู้ตรวจทานและผู้ดูแลระบบเปิดได้ทุกชุด

**ผลรันจริง (แทร็ก B · `WEB_PORT=3442`)**

| เคส | ผล |
|---|---|
| **TC-SUM-1** ชุด 4 รายการ `p10` `p45` `p72` `p90` | `data-n-ok=1` `data-n-warn=1` `data-n-alert=2` `data-n-invalid=0` `data-n-error=0` `data-total=4` · `batch-top-item` = `สรุปจำลอง p90` · `สรุปจำลอง p72` · `สรุปจำลอง p45` (`data-p-pct` = 90, 72, 45 ตามลำดับ) **ถูกครบ** |
| ชุด 5 ภาพ `p20` `p45` `p75` `p85` `p95` | `OK 1 · WARN 1 · ALERT 3` · 3 อันดับบน = `p95` `p85` `p75` **ถูกครบ** |
| `p_pct` เท่ากัน (`p80` × 3 + `p10`) | 3 อันดับบนเป็น `p80` ทั้งหมด เรียง `data-seq` = 1, 2, 3 (น้อย→มาก) **ถูก** |
| สิทธิ์: `staff2` เปิดชุดของ `U1` | ไม่เห็น `batch-summary` (redirect) · `staff1` เจ้าของชุดเปิดได้ **ถูก** |
| แทร็ก A (`WEB_PORT=3441`) ชุด `a8_f6_s6` `a3_f3_s3` `a0_f0_s0` | มี `batch-summary` · `OK 1 · ALERT 1 · INVALID 1` · ส่วนสรุป 3 อันดับว่าง (แทร็ก A ไม่มี `p_pct`) **ถูก** |

ก่อนแก้: `grep -rn "batch-summary"` ทั้ง `work/track-a` และ `work/track-b` ไม่พบที่ใดเลย และไม่มี route ใดใต้ `web/app/` ที่เป็นหน้ารายละเอียดชุดงาน

## ผลรันถดถอย (regression) หลังแก้ครบ

| เคส | แทร็ก A (`:3441`) | แทร็ก B (`:3442`) |
|---|---|---|
| `docker compose up -d --build` → `/api/health` 200 | ผ่าน **79 วินาที** (`build --no-cache`) | ผ่าน **75 วินาที** (`build --no-cache`) |
| ตารางค่าขอบ R1–R4 (19 แถวของแทร็ก A) | ผ่าน 19/19 | — |
| ตารางค่าขอบ R1–R4 (16 แถวของแทร็ก B) | — | ผ่าน 16/16 |
| G5 `fail2` → สำเร็จ `data-attempts`=3 · `poison` → `ERROR` `data-attempts`=3 | ผ่าน | — |
| ชุด 30 รายการได้สถานะสุดท้ายครบ | 3.1 วินาที (ขีดจำกัด 60) | — |
| G9/G10/G11 `report-row` + CSV | ผ่าน (60.0 → `none` · 50.0 → `red`) | ผ่าน (50.0 → `none` · 33.3 → `red`) |
| V15 `upstream-row` 2 แถว `data-count` > 0 ทั้งคู่ | ผ่าน | ผ่าน |
| V16 `stop mock-ai-1` → รอ 10 วิ → ส่ง 20 → ไม่มี `ERROR` | ผ่าน 20/20 | — |
| `npm test` (`web/lib/*.test.ts`) | ผ่าน 39/39 (เดิม 35 + เทสใหม่ของ `png.ts` 4) | ผ่าน 39/39 |
| `batch-summary` (TC-SUM-1) | ผ่าน (ส่วนนับสถานะ) | ผ่านครบทุกเงื่อนไข |

## ที่ยังไม่ได้ทำ

* `tests/dod.spec.ts` ไม่ได้รัน เพราะ `baseURL` ตั้งไว้ที่ `http://127.0.0.1:3430` และ DoD13 เรียก `docker compose stop mock-ai-1` โดยไม่ระบุ `-p`
  ซึ่งจะไปหยุดคอนเทนเนอร์ของสแตกอื่นบนเครื่องนี้ · ต้องรันตอนที่พอร์ต 3430 เป็นของแอปนี้เท่านั้น
* เส้นทางของหน้ารายละเอียดชุดงานเลือกเป็น `/batch/<batch_id>` เอง (โจทย์ไม่ได้กำหนด path ไว้) · เข้าถึงได้จากลิงก์ `batch-open` ในทุกแถวของ `/results`
