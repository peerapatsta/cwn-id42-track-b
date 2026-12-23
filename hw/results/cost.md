# cost.md · แทร็ก B (ข้อ 6 StormEye) — ค่าเช่าเครื่อง GPU จริง

ทุกตัวเลขในหน้านี้คัดจากใบเรียกเก็บเงินจริงของ Vast.ai ที่ดึงมาเก็บไว้เป็นหลักฐาน **ไม่มีตัวเลขที่ประมาณเอง** ช่องไหนไม่มีข้อมูลในไฟล์ดิบจะเขียนว่า "ไม่มีข้อมูล"

- สกุลเงิน: **USD**
- ป้ายเครื่องของแทร็กนี้: `hw-42b-pnb19o` · nonce `pnb19okkrlt4`
- ไฟล์ต้นทาง: `evidence/vast_billing.csv` · `evidence/vast_charges_raw.json` · `evidence/live/heartbeat.jsonl` · `evidence/live/instances_empty.txt`

---

## 1) ตารางค่าใช้จ่ายรายเครื่อง

| # | instance id | ป้ายเครื่อง (label) | รุ่น GPU | ราคาต่อชั่วโมง (GPU / disk) | เวลาเริ่ม (UTC) | เวลาจบ (UTC) | ค่า GPU | ค่า disk | ค่ารับส่งข้อมูล | **ยอดรวม (USD)** | สถานะ |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | **67456300** | `hw-42b-pnb19o` | NVIDIA GeForce RTX 3090 × 2 (24,576 MB/ใบ) | $0.400/ชม. · $0.022/ชม. | **2026-12-23T04:29:33.759Z** | **2026-12-23T08:03:50.485Z** | **$1.4990** (3.748 ชม.) | **$0.0830** (3.748 ชม.) | **$0.0120** (ลง $0.0110 · ขึ้น $0.0010) | **$1.5940** | เครื่องหลัก ใช้งานจริงครบงาน |
| 2 | **67371657** | `hw-42b-pnb19o` | ไม่มีข้อมูล ¹ | $0.333/ชม. · $0.022/ชม. | ไม่มีข้อมูล ¹ | ไม่มีข้อมูล ¹ | **$0.1400** (0.419 ชม.) | **$0.0090** (0.427 ชม.) | **$0.0000** (ลง $0.0 · ขึ้น $0.0) | **$0.1490** | ⚠ เปิดไม่ขึ้น / ถูกลบระหว่างทาง |
| 3 | *(instance รอบที่ 2)* | `hw-42b-…` | | | | | | | | | **แถวนี้จะเติมหลังปิดงาน** ² |
| | | | | | | | **$1.6390** | **$0.0920** | **$0.0120** | **ยอดรวมแทร็ก B = $1.7430** | |

**¹ แถวที่ 2 (instance 67371657)** — เครื่องนี้ถูกเรียกเก็บเงินจริง (ปรากฏใน `vast_charges_raw.json` พร้อม label `hw-42b-pnb19o` เดียวกัน) แต่ **recorder ไม่เคยเริ่มทำงานบนเครื่องนี้** จึงไม่มีบรรทัด heartbeat ใด ๆ ที่มี `instance_id` = `67371657` → **ไม่มีข้อมูล** เวลาเริ่ม/จบที่แม่นระดับวินาที และไม่มีข้อมูลรุ่น GPU (รุ่น GPU ในหน้านี้อ่านจาก heartbeat เท่านั้น ไม่เดาจากราคา) สิ่งที่ยืนยันได้จากไฟล์ดิบคือ Vast คิดค่า GPU ไว้ **0.419 ชั่วโมง** (≈ 25.1 นาที) ที่เรต **$0.333/ชม.** ซึ่งเป็นคนละเรตกับเครื่องหลัก (คนละเครื่อง) และค่า disk **0.427 ชั่วโมง** (≈ 25.6 นาที) ในวันที่ **2026-12-22 (UTC)** ซึ่งเป็นคนละวันกับเครื่องหลัก

**² แถวที่ 3** — คืนนี้จะเช่าเครื่องใหม่เพิ่มอีก 1 เครื่องสำหรับแทร็กนี้ ตารางด้านบนออกแบบไว้ให้เพิ่มแถวได้ทันที **แถวของ instance รอบที่ 2 จะเติมหลังปิดงาน** (เจ้าของงานเติมเอง) วิธีเติม: รัน `python evidence/make_billing_csv.py b` ใหม่หลังลบเครื่อง → ได้ `vast_billing.csv` / `vast_charges_raw.json` ชุดใหม่ → คัดค่า `gpu` / `disk` / `bwd` / `bwu` ของ instance ใหม่มาใส่ แล้วบวกยอดรวมใหม่ในแถวสุดท้าย

---

## 2) เวลาเริ่ม–จบ: ทำไมช่วงของ recorder สั้นกว่าชั่วโมงที่ถูกคิดเงิน

เวลาเริ่ม/จบในตารางข้อ 1 ของเครื่องหลัก **คือช่วงที่ recorder ทำงานอยู่** อ่านจากบรรทัดแรกและบรรทัดสุดท้ายของ `evidence/live/heartbeat.jsonl` ตรง ๆ

| ค่า | บรรทัดแรก (`seq: 0`) | บรรทัดสุดท้าย (`seq: 826`) |
|---|---|---|
| `ts_utc` | `2026-12-23T04:29:33.759Z` | `2026-12-23T08:03:50.485Z` |
| `phase` / `reason` | `setup` / `start` | `teardown` / `exit` |
| `instance_id` | `67456300` | `67456300` |
| `tag` · `nonce` | `hw-42b-pnb19o` · `pnb19okkrlt4` | `hw-42b-pnb19o` · `pnb19okkrlt4` |
| `gpus[].model` | NVIDIA GeForce RTX 3090 × 2 | NVIDIA GeForce RTX 3090 × 2 |

ช่วง recorder = 08:03:50.485 − 04:29:33.759 = **12,856.726 วินาที = 3 ชม. 34 นาที 16.73 วิ = 3.5713 ชั่วโมง** (heartbeat ทั้งหมด 827 บรรทัด `seq` 0–826)

### ส่วนต่างเทียบกับชั่วโมงที่ถูกคิดเงิน

| รายการ | ชั่วโมงที่ Vast คิดเงิน | ช่วงที่ recorder ทำงาน | ส่วนต่าง |
|---|---|---|---|
| GPU | 3.748 ชม. | 3.5713 ชม. | **+0.1767 ชม. = +10.60 นาที** |
| Disk | 3.748 ชม. | 3.5713 ชม. | **+0.1767 ชม. = +10.60 นาที** |

**ส่วนต่างนี้ไม่ใช่ความผิดพลาด แต่เป็นเรื่องปกติที่อธิบายได้ 4 ข้อ**

1. **นาฬิกาเริ่มเดินก่อน recorder เริ่มทำงาน** — Vast เริ่มคิดเงินตั้งแต่วินาทีที่ instance ถูกสร้างและเริ่มดึง image ส่วน recorder เขียน heartbeat บรรทัดแรก (`phase: setup`, `reason: start`) ได้ก็ต่อเมื่อ container รันแล้วและสคริปต์ถูกเรียกแล้ว ช่วง provision + pull image ตรงนี้อยู่นอกไฟล์ heartbeat แต่อยู่ในบิล
2. **นาฬิกาหยุดเดินหลัง recorder ออก** — บรรทัดสุดท้าย (`phase: teardown`, `reason: exit`) เขียนตอน recorder กำลังจะปิดตัว แต่ instance ยังมีชีวิตอยู่จนกว่าคำสั่งลบจะมีผลจริง หลักฐานคือ `evidence/live/instances_empty.txt` บันทึกไว้ว่าตรวจซ้ำตอน **2026-12-23T08:04:29Z** (หลัง heartbeat บรรทัดสุดท้าย 38.5 วินาที) แล้วจึงพบว่า "จำนวน instance ทั้งหมดในบัญชี: 0"
3. **GPU กับ disk ถูกคิดเท่ากันพอดี 3.748 ชม.** — ต่างจากแทร็ก A ที่ disk ถูกคิดนานกว่า GPU เครื่องของแทร็ก B ถูกปล่อยทั้ง GPU และ volume พร้อมกัน จึงเห็นชั่วโมงเท่ากันทั้งสองรายการ
4. **Vast ปัดเลขชั่วโมงและปริมาณข้อมูลในคำอธิบาย** — ถ้าเอาชั่วโมง × เรตมาคูณเองจะได้ค่าต่างจากยอดจริงประมาณ $0.001–0.002 (เช่น `4.1 GB × $0.003/GB = $0.0123` แต่บิลลงไว้ $0.0110) ยอดที่ยึดคือ **ช่อง `amount` ในไฟล์ดิบ** ไม่ใช่ค่าที่คำนวณย้อนกลับ

**สรุปข้อนี้:** ช่วงที่ recorder ทำงาน (3.5713 ชม.) **สั้นกว่า** ช่วงที่ถูกคิดเงิน (3.748 ชม. ทั้ง GPU และ disk) อยู่ 10.60 นาที ซึ่งคือเวลา provision ก่อนเริ่ม + เวลาปิดเครื่องหลังจบ ไม่ใช่เวลาที่เครื่องถูกใช้ทำงานจริง

---

## 3) ที่มาของตัวเลข (ทำซ้ำได้)

### ไฟล์หลักฐานและสิ่งที่อ่านจากแต่ละไฟล์

| ไฟล์ | ใช้อ่านค่าอะไร |
|---|---|
| `evidence/vast_charges_raw.json` | คำตอบดิบของ Vast API (`GET /api/v0/charges/`) — ค่า `amount` ทุกบรรทัด, `source` (instance id), `metadata.label` (ป้ายเครื่อง), `description` (ชั่วโมงและเรตต่อชั่วโมง), `start`/`end` (epoch วันที่เรียกเก็บ) |
| `evidence/vast_billing.csv` | ไฟล์เดียวกันที่คลี่เป็นตารางแบน 10 แถว — ใช้สอบทานกับ JSON |
| `evidence/live/heartbeat.jsonl` | เวลาเริ่ม/จบจริงของ recorder (`ts_utc` บรรทัดแรก/สุดท้าย), `instance_id`, `tag`, `nonce`, `gpus[].model` |
| `evidence/live/instances_empty.txt` | เวลาและผลการยืนยันว่าลบเครื่องหมดแล้ว (0 instance) |
| `evidence/live/heartbeat-run1.jsonl` | **สำเนาเก็บถาวรของ heartbeat รอบที่ 1** — ตรวจแล้วว่ามี 827 บรรทัดเท่ากัน บรรทัดแรก `seq 0 · 2026-12-23T04:29:33.759Z` และบรรทัดสุดท้าย `seq 826 · 2026-12-23T08:03:50.485Z` ตรงกับ `heartbeat.jsonl` ทุกค่า ใช้อ้างแทนได้ถ้า `heartbeat.jsonl` ถูกเขียนทับด้วยข้อมูลรอบที่ 2 |
| `evidence/make_billing_csv.py` | สคริปต์ที่สร้างสองไฟล์แรก (ยิง endpoint เดียวกับหน้า Billing ของ Vast) |
| `evidence/vast_backcheck.mp4` | วิดีโอย้อนตรวจ: หน้า Billing ที่มีแถว instance ของแทร็กนี้ + หน้า Instances ที่ว่าง + กรอบ overlay UTC/nonce/tag |

### วิธีคำนวณซ้ำ (PowerShell บรรทัดเดียวต่อข้อ)

ยอดรวมของแต่ละ instance (ต้องได้ `1.594` และ `0.149`)

```powershell
Import-Csv .\evidence\vast_billing.csv | Where-Object { $_.type -eq 'instance' } | Select-Object source, description, amount
```

ผลรวมค่าใช้จ่ายทั้งแทร็ก (ต้องได้ `1.743`)

```powershell
(Import-Csv .\evidence\vast_billing.csv | Where-Object { $_.type -eq 'instance' } | Measure-Object -Property amount -Sum).Sum
```

ยอดย่อยของเครื่องหลักต้องบวกกันได้เท่ายอดรวมของมัน (`1.499 + 0.083 + 0.011 + 0.001 = 1.594`)

```powershell
(Get-Content .\evidence\vast_charges_raw.json -Raw | ConvertFrom-Json).results[0].items | Select-Object type, description, amount
```

เวลาเริ่ม/จบของ recorder (บรรทัดแรกและบรรทัดสุดท้ายของ heartbeat)

```powershell
(Get-Content .\evidence\live\heartbeat.jsonl -TotalCount 1 | ConvertFrom-Json).ts_utc; (Get-Content .\evidence\live\heartbeat.jsonl -Tail 1 | ConvertFrom-Json).ts_utc
```

ช่วงเวลาที่ recorder ทำงาน เป็นวินาที (ต้องได้ `12856.726`)

```powershell
$a = (Get-Content .\evidence\live\heartbeat.jsonl -TotalCount 1 | ConvertFrom-Json).ts_utc; $b = (Get-Content .\evidence\live\heartbeat.jsonl -Tail 1 | ConvertFrom-Json).ts_utc; ([datetime]$b - [datetime]$a).TotalSeconds
```

รุ่น GPU จาก heartbeat บรรทัดแรก (ต้องได้ `NVIDIA GeForce RTX 3090` สองใบ)

```powershell
(Get-Content .\evidence\live\heartbeat.jsonl -TotalCount 1 | ConvertFrom-Json).gpus | Select-Object index, model, mem_total_mb
```

ดึงบิลรอบใหม่หลังคืนเครื่องรอบที่ 2 (จะเขียนทับ csv/json ใน `evidence/`)

```powershell
python .\evidence\make_billing_csv.py b
```

### ข้อควรระวังเวลาอ่านตัวเลข

- `start` และ `end` ใน csv/json เป็น **epoch ของ "วันที่เรียกเก็บ"** ไม่ใช่เวลาเปิด/ปิดเครื่อง — `1797984000` = `2026-12-23T00:00:00Z` (เครื่องหลัก) และ `1797897600` = `2026-12-22T00:00:00Z` (เครื่องที่เปิดไม่ขึ้น) เวลาเริ่ม/จบจริงต้องอ่านจาก heartbeat เท่านั้น
- `description` ว่า "Charges - 1 day" คือหน่วยการตั้งบิลของ Vast (รวบเป็นรายวัน) ไม่ได้แปลว่าเครื่องเปิดอยู่ 1 วัน
- `evidence/live/heartbeat.jsonl` **ห้ามแก้** — มี sha ผูกไว้กับ `results/` ถ้าแก้ไฟล์นี้ หลักฐานทั้งชุดถือว่าใช้ไม่ได้
- ตัวเลขทุกค่าในหน้านี้เป็นของ **instance รอบที่ 1** (`67456300`) เท่านั้น ระหว่างที่เขียนเอกสารนี้มีการเช่าเครื่องรอบที่ 2 แล้ว (พบ `evidence/live/vast_instance_start.json` และ `evidence/live/heartbeat-run1.jsonl` ถูกสร้างขึ้นเป็นสำเนาเก็บถาวร) ค่าใช้จ่ายของเครื่องรอบที่ 2 **ยังไม่รวมอยู่ในตารางข้อ 1** และจะเติมเป็นแถวที่ 3 หลังปิดงาน
