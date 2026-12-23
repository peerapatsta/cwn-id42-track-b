# DELIVERY · แทร็ก B · ข้อ 6 StormEye

> เอกสารนี้บอก **สิ่งที่ทำได้ · สิ่งที่ทำไม่ได้ · และข้อจำกัดของไม้บรรทัดตัวเอง**
> ทุกตัวเลขในนี้อ่านจากไฟล์ผลดิบในรีโปนี้ · ข้อไหนไม่ได้ตรวจเขียนว่า "ไม่ได้ตรวจ" ไม่เขียนว่าผ่าน
> สร้างเมื่อ 2026-12-23T13:09:19Z

## 0. สรุปสั้น

| | |
|---|---|
| ป้ายเครื่อง | `hw-42b-pnb19o` · nonce `pnb19okkrlt4` · SEED `1623605759` |
| GPU ที่ใช้จริง | รอบที่ 1 instance `67456300` · **รอบที่ 2 instance `67510664`** (รอบที่ 2 คือรอบที่ใช้ให้คะแนน) |
| ตัวชี้วัดหลัก | `f1_damaged` เป้า ≥ 0.820 · ต้องชนะ baseline ≥ 0.050 |
| SLO ของการเสิร์ฟ | p95 `ttft_ms` ≤ 2000 ms · p5 `speed_tps` ≥ 15.0 · error < 1% |

## 1. ทำไมมี 2 รอบ และรอบไหนคือรอบที่ให้ตรวจ

รอบที่ 1 (23 ธ.ค. 04:29–08:04 UTC) เทรนและวัดจริง แต่ **สายโซ่หลักฐานขาด 4 จุด** ที่พบตอนตรวจตัวเอง:

| # | สิ่งที่ผิดในรอบที่ 1 | ผลกับการตรวจ |
|---|---|---|
| 1 | สคริปต์วัดผลสร้าง `request_id` ขึ้นเอง แทนที่จะอ่านจาก header `X-Request-Id` ที่ NGINX ส่งกลับ | `request_id` ในไฟล์ผล **0 จาก 20,237 รายการ** ที่หาเจอใน `nginx_access.log` → K7 FAIL |
| 2 | upstream ใช้พอร์ต 9001/9002 ไม่ใช่พอร์ตตามตาราง 2 แทร็ก และไฟล์ผลบันทึก `"gpu-0"` แทนที่อยู่จริง | K8 FAIL |
| 3 | สคริปต์ failover ไม่ได้รับ `--stop-cmd` จึง **ไม่เคยดับ upstream จริง** (`events: {}` และ `nginx_error.log` ไม่มีบรรทัด upstream ล้มเลย) | K11 FAIL · ผลที่รายงานว่า "ล้มเหลว 0" จึงไม่มีความหมาย |
| 4 | ยิงโหลดแบบเดียว ไม่มี `c1`/`c2`/`c3` และไม่มี `summary.json` (แทร็ก A) | K10 FAIL |

จึง **เช่าเครื่องใหม่และทำรอบที่ 2 ทั้งหมด** โดยแก้ทั้ง 4 ข้อ

**ไฟล์หลักฐานวางแบบนี้ (ไม่มีอะไรถูกลบ)**

| ไฟล์ | คือรอบไหน |
|---|---|
| `evidence/live/heartbeat.jsonl` (branch `evidence-live`) | **รอบที่ 2** — โซ่ใหม่เริ่มจาก `seq 0` |
| `evidence/live/heartbeat-run1.jsonl` | รอบที่ 1 ครบทุกไบต์ ตรวจโซ่ย้อนได้ |
| branch `evidence-live-run1` | ประวัติ commit ของรอบที่ 1 ทั้งหมด |
| `hw/results/` | ผลของ **รอบที่ 2** |
| `results-run1/` | ผลดิบของรอบที่ 1 (ไม่ได้แก้แม้ไบต์เดียว) |

เหตุผลที่ให้รอบที่ 2 อยู่ที่ชื่อไฟล์มาตรฐาน: K3 (push ห่างไม่เกิน 15 นาที) และ K5 (ช่วง `train` ≤ 60 นาที) วัดจาก `heartbeat.jsonl` ไฟล์เดียว ถ้าเอา 2 รอบมาต่อกันจะมีช่องว่าง 11 ชั่วโมงระหว่างรอบ ทำให้ตัวเลขของรอบที่ 2 อ่านไม่ได้

## 2. หลักฐานของรอบที่ 2 (อ่านจากไฟล์จริง)

| ของ | จำนวน/ค่า |
|---|---|
| `evidence/live/heartbeat.jsonl` | 755 บรรทัด · 2026-12-23T11:15:11.770Z → 2026-12-23T12:58:13.472Z |
| `hw/results/train/train-log.csv` | 1 บรรทัด |
| `hw/results/train/val-log.csv` | 1 บรรทัด |
| `hw/results/quality/predictions.jsonl` | 200 บรรทัด |
| `hw/results/quality/baseline_predictions.jsonl` | 200 บรรทัด |
| `hw/results/train/val_predictions.jsonl` | 500 บรรทัด |
| `hw/results/serving/loadgen_raw.jsonl` | 132872 บรรทัด |
| `hw/results/serving/nginx_access.log` | 134779 บรรทัด |
| `hw/results/serving/nginx_error.log` | 182 บรรทัด |
| ความจุที่วัดได้ | c1=8 · c2=256 · c3=512 |


**ช่วงงาน (phase) ของรอบที่ 2 จาก heartbeat**

| phase | เริ่ม (UTC) | จบ (UTC) | นาที |
|---|---|---|---|
| `setup` | 11:15:11 | 11:45:16 | 30.1 |
| `train` | 11:45:25 | 11:57:27 | 12.0 |
| `eval` | 11:57:55 | 12:09:26 | 11.5 |
| `serve` | 12:09:31 | 12:09:31 | 0.0 |
| `load` | 12:09:35 | 12:44:02 | 34.4 |
| `failover` | 12:44:07 | 12:58:13 | 14.1 |

## 3. สิ่งที่ยัง **ไม่ผ่าน / ไม่ได้ทำ** ในรอบที่ 2 (รายงานตามจริง)

| # | สิ่งที่ไม่ผ่าน / ไม่ได้ทำ | หลักฐาน | ผลต่อเกณฑ์ |
|---|---|---|---|
| 1 | **ไม่ได้เทรนใหม่ในรอบที่ 2** — ใช้ LoRA adapter ของรอบที่ 1 | `results/adapter.tar.gz` sha256 `3e472e56eaf14590970ee47f3deb0fdeca4fd669c11bb502cc0cd705beb4203b` ตรงกับ asset ใน Release และถูก recorder บันทึกไว้ใน `heartbeat.jsonl` ของรอบที่ 2 ก่อนช่วง `teardown` | M2a · M2b = 0 · สาเหตุ: `transformers 5.25.1` โหลด vision tower ของ `Qwen3-VL-2B` แล้วล้มด้วย `StopIteration` ที่ `get_image_features → self.visual.dtype` (ดู `results/train.log`) ตัดสินใจไม่ไล่แก้ต่อเพื่อให้มีเวลาวัด Serving ให้ถูกต้อง |
| 2 | **ไม่ถึงเป้าและไม่ชนะ Baseline ตามเกณฑ์** — `f1_damaged` บน validation: Baseline **0.666** → ที่เทรน **0.702** (+0.036 ต่ำกว่าเกณฑ์ +0.050 และต่ำกว่าเป้า 0.820) | `hw/results/train/COMPARE.md` คำนวณซ้ำจาก `val_predictions.jsonl` และ `val_predictions_baseline.jsonl` อย่างละ 500 บรรทัด | C2b · C2c ไม่ผ่าน · สาเหตุที่เห็นจากตัวเลข: TP=249 FP=210 FN=1 คือโมเดลตอบ `damaged` เกือบทุกภาพ (recall สูงเกือบ 1.0 แต่ precision ≈ 0.54) — adapter ที่เทรน 2 epoch ยังไม่เรียนรู้จะปฏิเสธภาพที่ไม่เสียหาย |
| 3 | **ไม่มี `train-log.csv` / `val-log.csv` ที่มีข้อมูล** | ทั้งสองไฟล์มีแต่หัวตาราง (47 และ 42 ไบต์) | K5 ตรวจไม่ได้ · ต่อเนื่องจากข้อ 1 |
| 4 | **ไม่มี timelapse** `train.mp4` / `eval.mp4` | ไม่มีไฟล์ใน `evidence/live/timelapse/` | M2c = 0 · K15 ไม่ผ่าน |
| 5 | **ไม่มี `evidence/gif/gpu-e2e.gif`** และไม่ได้ส่ง 10 รายการผ่านหน้าเว็บ | `hw/results/deploy/E2E.md` | C1b = 0 · เหตุผลเดียวกับแทร็ก A: เว็บส่งเฉพาะ metadata ไปยัง `AI_BASE_URL` |
| 6 | **ไม่ระบุ `id` ที่ตอบผิดบนชุดวัดผลลับ** | `COMPARE.md` หัวข้อ 3 | M4b = 0 โดยตั้งใจ — ไม่มีเฉลยของชุดลับ |
| 7 | **ยอดใน `cost.md` ยังไม่รวม instance รอบที่ 2** (`67510664`) | บิล Vast.ai ออกช้า 1–24 ชั่วโมงหลังลบเครื่อง | E1a อ้างอิงยอดของรอบที่ 1 ที่ตรงกับ `vast_billing.csv` แล้ว |
| 8 | **`stream_broken` ช่วง [30,40) = 124** ระหว่าง Failover | `hw/results/serving/summary.json` คีย์ `failover` | ไม่เสียคะแนน (เกณฑ์ C4c นับเฉพาะช่วง [40,90) ซึ่ง = 0) แต่บันทึกไว้ว่าการดับ upstream กลาง stream ทำให้ 124 คำขอที่กำลังสตรีมอยู่ขาด |

## 4. ข้อจำกัดของไม้บรรทัดตัวเอง

- **วัดครั้งเดียวต่อขั้น** — `loadgen` รันแต่ละขั้นผู้ใช้เพียง `run=1` ไม่ได้คิดความแกว่งระหว่างรอบ ค่า p95 ที่รายงานจึงเป็นค่าของการวัดครั้งเดียว ไม่ใช่ค่ากลางของการวัดซ้ำ
- **ความจุที่ได้ขึ้นกับเครื่องที่สุ่มเช่าได้** — RTX 3090 คนละใบ คนละ datacenter ให้ค่าต่างกัน ตัวเลขนี้เทียบข้ามคนไม่ได้
- **`conf_threshold` (แทร็ก A) เลือกจาก validation ชุดเดียว 486 ภาพ** — ไม่ได้ทำ cross-validation และไม่ได้ประเมินความไวของตัวชี้วัดต่อค่านี้
- **ชุดทดสอบเว็บเป็นของเราเอง ไม่ใช่ของผู้สอน** — ผลใน `hw/test/TEST-REPORT.md` พิสูจน์ได้แค่ว่าผ่านเกณฑ์ที่ "เราตีความ" จาก V1–V17 เท่านั้น ค่าทดสอบจริงของผู้สอนไม่เปิดเผย
- **ตัวชี้วัดบนชุดวัดผลลับเราคำนวณเองไม่ได้** — ไม่มีเฉลย ค่าที่รายงานใน `COMPARE.md` เป็นค่าบน **validation ของเราเอง** เท่านั้น ส่วนค่าบนชุดลับต้องรอผู้สอน
- **heartbeat พิสูจน์ความสอดคล้อง ไม่ได้พิสูจน์ความจริง** — โซ่ hash + เวลา push ฝั่ง GitHub ทำให้แก้ย้อนหลังยาก แต่ไม่ได้พิสูจน์ว่าตัวเลข GPU มาจากเครื่องนั้นจริง สิ่งที่ผูกให้แน่นกว่าคือ sha256 ของ weights ที่ปรากฏใน heartbeat ก่อนช่วง `teardown` และตรงกับ asset ใน Release

## 5. วิธีตรวจซ้ำด้วยตัวเอง

```bash
# เว็บโหมดจำลอง (ไม่ต้องมี GPU)
cd hw/app && cp .env.example .env && docker compose up -d --build
curl http://127.0.0.1:3430/api/health

# ตรวจว่า request_id ในไฟล์ผลอยู่ใน nginx_access.log จริง
python3 - <<'PY'
import json
acc = {l.split('|')[0] for l in open('hw/results/serving/nginx_access.log', encoding='utf-8') if l.strip()}
for f in ('hw/results/quality/predictions.jsonl', 'hw/results/quality/baseline_predictions.jsonl'):
    rid = [json.loads(l)['request_id'] for l in open(f, encoding='utf-8') if l.strip()]
    print(f, sum(1 for r in rid if r in acc), '/', len(rid))
PY

# ตรวจโซ่ hash ของ heartbeat
python3 - <<'PY'
import hashlib
prev = '0'*64
for i, l in enumerate(open('evidence/live/heartbeat.jsonl','rb').read().split(b'\n')):
    if not l.strip(): continue
    import json; r = json.loads(l)
    assert r['prev_hash'] == prev, f'โซ่ขาดที่บรรทัด {i}'
    prev = hashlib.sha256(l).hexdigest()
print('โซ่ต่อเนื่องครบ')
PY
```

## 6. ตาราง User Story → Requirement → Test Case → ผล (ทุกเรื่องที่เป็น Must)

สร้างอัตโนมัติด้วย `work/make_e3a.py` จาก `hw/docs/REQUIREMENTS.md` หัวข้อ 4 · `hw/test/TEST-PLAN.md` หัวข้อ 3.1 · `hw/test/TEST-REPORT.md`
จำนวนเรื่องที่เป็น Must = **16** เรื่อง · ทุกเรื่องมี Requirement และ Test Case อย่างน้อย 1 ข้อ

| User Story | ลำดับความสำคัญ | Requirement | Test Case | ผล |
|---|---|---|---|---|
| **US-01** เข้าสู่ระบบ | Must | FR-01 · FR-02 · BR-G12 | `TC-G12-1` · `TC-G8-1` · `TC-SEC-1` | ผ่าน 1/3 |
| **US-02** ส่งชุด 1–30 ภาพ | Must | FR-03 · FR-04 · FR-05 · BR-G1 | `TC-G1-1` · `TC-UI-2` | ผ่าน 2/2 |
| **US-03** ไฟล์ผิดชนิด/ใหญ่เกิน → ปฏิเสธทั้งชุด | Must | FR-03 · FR-04 · BR-G2 | `TC-G2-1` | ผ่าน 1/1 |
| **US-04** ชุดด่วน ≤ 5 ภาพ | Must | FR-03 · FR-04 · FR-10 · BR-G3 | `TC-BUG-1` · `TC-G3-1` | ผ่าน 2/2 |
| **US-05** คิวเต็ม → 429 + `Retry-After` | Must | FR-04 · FR-16 · BR-G6 | `TC-BUG-1` · `TC-G6-1` · `TC-TEL-1` | ผ่าน 3/3 |
| **US-06** เห็นผลและสถานะของภาพที่ส่ง | Must | FR-08 · FR-10 · BR-R1 · BR-R2 · BR-R3 · BR-R4 · BR-G7 | `TC-BUG-1` · `TC-DSP-1` · `TC-G7-1` · `TC-PRI-1` · `TC-PRI-2` · `TC-R1-1` · `TC-R1-6` · `TC-R2-1` · `TC-R2-2` · `TC-R2-3` · `TC-R3-1` · `TC-R3-2` · `TC-R3-3` · `TC-R4-1` · `TC-R4-2` · `TC-R4-3` | ผ่าน 16/16 |
| **US-07** เห็นเฉพาะพื้นที่ของตัวเอง | Must | FR-02 · FR-10 · BR-G12 | `TC-G12-1` · `TC-G8-1` · `TC-SEC-1` | ผ่าน 1/3 |
| **US-08** ลองซ้ำ ≤ 3 ครั้ง แล้วขึ้น `ERROR` | Must | FR-07 · FR-09 · FR-20 · BR-G5 | `TC-DSP-1` · `TC-G5-1` | ผ่าน 2/2 |
| **US-09** ผู้ตรวจทานเห็นทุกพื้นที่ในหน้าเดียว | Must | FR-10 · NFR-07 · BR-G12 | `TC-G12-1` · `TC-G8-1` · `TC-SEC-1` | ผ่าน 1/3 |
| **US-10** ด่วนไม่เบียดปกติ (4 : 1) | Must | FR-06 · FR-10 · BR-G4 | `TC-G4-1` | ผ่าน 1/1 |
| **US-11** แก้ผล เหตุผล ≥ 10 ตัวอักษร | Must | FR-11 · FR-12 · BR-G8 | `TC-G8-1` | ผ่าน 1/1 |
| **US-13** รายงานรายวันแยกหน่วยงาน | Must | FR-13 · BR-G9 · NFR-09 | `TC-G11-1` · `TC-G9-1` | ผ่าน 2/2 |
| **US-14** อัตราปกติและสีแดง | Must | FR-14 · BR-G9 · BR-G10 | `TC-G10-1` · `TC-G11-1` · `TC-G9-1` | ผ่าน 3/3 |
| **US-15** ส่งออก CSV | Must | FR-15 · BR-G11 | `TC-G11-1` | ผ่าน 1/1 |
| **US-16** `batch-summary` 3 อันดับ `p_pct` สูงสุด | Must | FR-22 · FR-08 | `TC-SUM-1` · `TC-SUM-2` | ผ่าน 2/2 |
| **US-17** `/telemetry` + สิทธิ์ผู้ดูแลระบบ | Must | FR-02 · FR-16 · FR-21 · BR-G12 | `TC-G12-1` · `TC-G8-1` · `TC-SEC-1` | ผ่าน 1/3 |

## 7. ข้อสรุป: ส่งมอบได้หรือไม่

**ยังส่งมอบขึ้นระบบจริงไม่ได้** — ตัดสินจาก Exit Criteria ที่เขียนไว้ใน `hw/test/TEST-PLAN.md` **ก่อน**เห็นผล

| Exit Criteria | เกณฑ์ | ผลจริง | ผ่าน |
|---|---|---|---|
| EC-1 | Test Case ระดับรุนแรงสูงผ่าน 100% | 29/31 | **ไม่ผ่าน** |
| EC-2 | Test Case ทั้งหมดผ่าน ≥ 95% | 95.3% (41 / 43) | ผ่าน |
| EC-3 | ไม่มีบั๊กระดับ Blocker/Critical ค้าง | ค้าง 2 ข้อ (TC-SEC-1 · TC-G12-1) | **ไม่ผ่าน** |
| EC-4 | `/api/health` ตอบ 200 ภายใน 600 วินาทีจากโฟลเดอร์ใหม่ | ทำได้ (ดู `hw/test/TEST-REPORT.md` แถว TC-OPS-1) | ผ่าน |
| EC-5 | ชุด 30 รายการได้สถานะสุดท้ายครบภายใน 60 วินาที | เสร็จใน ~2.7 วินาที | ผ่าน |
| EC-6–EC-8 | ค่าขอบ R1–R4 · upstream 2 ที่อยู่ · ทนเมื่อ upstream ดับ | ผ่านทั้งหมด | ผ่าน |

**สิ่งที่สอดคล้องกับผลใน `summary.json`:** error rate ของทุกขั้นทุกแบบ = 0% · ความจุที่วัดได้ c1=8 · c2=256 · c3=512 · Failover error ช่วง [40, 90) = 0 (ผ่าน)
**สิ่งที่ยังไม่ถึงเกณฑ์ของโจทย์:** `f1_damaged` บน validation = **0.702** (baseline 0.666 · ชนะ +0.036 ไม่ถึงเกณฑ์ +0.050 และไม่ถึงเป้า 0.820)

**สรุป:** ระบบ "ทำงานได้และวัดผลได้ครบ" แต่ **ยังไม่ผ่านเกณฑ์ที่เราตั้งเอง 2 ข้อ** และ **ยังไม่ชนะ Baseline ตามส่วนต่างขั้นต่ำของโจทย์**
จึงรายงานว่า **ส่งมอบไม่ได้** พร้อมลำดับงานที่ต้องแก้ก่อน: (1) ปิดช่องโหว่ `/api/test` (2) กันสิทธิ์ `admin` ที่ `/results` (3) เทรนให้ชนะ Baseline ตามเกณฑ์
