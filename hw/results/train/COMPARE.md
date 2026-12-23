# COMPARE · แทร็ก B · ตัวชี้วัด `f1_damaged`

> ทุกตัวเลขในไฟล์นี้คำนวณสดจากไฟล์ผลดิบของ **การรันรอบที่ 2** ด้วย `work/make_reports.py`
> เกณฑ์ของโจทย์: `f1_damaged` ≥ **0.82** และต้องชนะ Baseline ≥ **0.05**

## 1. ตัวชี้วัดบน Validation ของเราเอง

| โมเดล | จำนวนรายการ | `f1_damaged` | ที่มา |
|---|---:|---:|---|
| Baseline | 500 | 0.666 | `train/val_predictions_baseline.jsonl` |
| ที่เทรน (trained) | 500 | 0.702 | `train/val_predictions.jsonl` |


รายละเอียดของโมเดลที่เทรนบน validation: TP=249 · FP=210 · FN=1


**ส่วนต่าง = 0.036** · เกณฑ์ต้องชนะ ≥ 0.05 → **ไม่ผ่าน** (บน validation ของเราเอง)


> ⚠️ **ค่าบนชุดวัดผลลับเราคำนวณเองไม่ได้** เพราะไม่มีเฉลย ไฟล์ `quality/predictions.jsonl` และ
> `quality/baseline_predictions.jsonl` ส่งครบ 200 รายการตาม `manifest.csv` แล้ว ค่าจริงรอผู้สอนคำนวณ

## 2. การวิเคราะห์ Overfitting (อ้างตัวเลขจากล็อกจริง)

| epoch | `train_loss` เฉลี่ย | `val_loss` | `val_metric` |
|---:|---:|---:|---:|

**ไม่มีข้อมูล `val-log.csv` มากพอ (ต้อง ≥ 2 epoch) จึงไม่สรุปเรื่อง overfitting**


## 3. รายการที่โมเดลตอบผิดบนชุดวัดผลลับ

**ไม่ระบุ** — เราไม่มีเฉลยของชุดวัดผลลับ การเดาว่าข้อไหนผิดโดยไม่มีเฉลยจะเป็นการแต่งหลักฐาน
สิ่งที่ทำแทนคือรายงานรายการที่ระบบ**ตอบไม่สำเร็จ**จริง (มีค่า `error`) ซึ่งนับเป็นตอบผิดตามกติกา:
`quality/predictions.jsonl` error = 0 รายการ ·
`quality/baseline_predictions.jsonl` error = 0 รายการ

## 4. การตั้งค่าที่ใช้เทรน

```json
{}
```

model-card:

```json
{}
```
