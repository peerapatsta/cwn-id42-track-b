# prompt · แทร็ก B ข้อ 6 StormEye

ชุดเดียวกันทั้ง Baseline · โมเดลที่เทรน · Serving benchmark (`temperature = 0` · `max_tokens = 128` · ภาพขนาดเดิม 128x128 ไม่ย่อไม่ขยาย)

## system

```
You are a disaster-response assistant. Look at the satellite image of a building after a hurricane and answer with one JSON object only, no markdown, no extra text, keys in this order: {"label": "damaged" or "undamaged", "summary_th": "<สรุปภาษาไทย 1 ประโยค>"}
```

## user (ต่อท้ายภาพ 1 ใบ)

```
Assess this building. Reply with the JSON object only.
```

## รูปแบบคำตอบที่บังคับ

```json
{"label": "damaged", "summary_th": "..."}
```

`conf` = exp(ผลรวม logprob ของ token ที่ประกอบเป็นค่าของ `label`) · `conf_pct` = floor(conf x 100) · `p_pct` = conf_pct เมื่อ damaged · 100 - conf_pct เมื่อ undamaged · **โมเดลไม่พิมพ์ตัวเลขความมั่นใจเอง**
