#!/usr/bin/env python3
"""train.py - เทรนบนเครื่องเช่า (SEED อ่านจาก env เสมอ)

  SEED=1405513316 python3 train.py --track A --data results/train/data.yaml --out results
  SEED=1623605759 python3 train.py --track B --out results

แทร็ก A: Ultralytics YOLO11s fine-tune 3 คลาส >= 10 epoch · ไม่ใส่พารามิเตอร์จำกัดเวลา
         (ไม่งั้นไม่หยุดตาม epochs) · คัดลอก checkpoint จบ epoch 3 -> baseline.pt
         หลัง Ultralytics เขียนไฟล์ของ epoch นั้นแล้ว (callback on_model_save)
แทร็ก B: Qwen/Qwen3-VL-2B-Instruct + LoRA · ห้ามตั้ง HF_HUB_OFFLINE=1 ตอนเทรน
         ใช้ warmup_steps (ไม่ใช้ warmup_ratio เพราะ transformers v5 ถอดออก)
"""
import argparse, json, os, random, shutil, sys

BASELINE_EPOCH = 3

SUMMARY_TH = {
    "damaged": ["พบความเสียหายจากพายุชัดเจน อาคารและพื้นที่โดยรอบได้รับผลกระทบ",
                "ภาพแสดงร่องรอยน้ำท่วมและโครงสร้างเสียหาย ควรส่งทีมตรวจสอบ",
                "พื้นที่นี้เสียหายจากพายุเฮอริเคน พบเศษซากและน้ำท่วมขัง",
                "อาคารได้รับความเสียหายรุนแรง ต้องเร่งสำรวจพื้นที่"],
    "undamaged": ["ไม่พบความเสียหายที่ชัดเจน โครงสร้างและพื้นที่ปกติ",
                  "พื้นที่ดูปกติ ไม่มีร่องรอยน้ำท่วมหรืออาคารพัง",
                  "ภาพนี้ไม่แสดงความเสียหายจากพายุ",
                  "อาคารและบริเวณโดยรอบอยู่ในสภาพดี"],
}
PROMPT_B = ("Assess hurricane damage in this satellite image. Reply JSON only: "
            '{"label":"damaged|undamaged","summary_th":"<สรุปภาษาไทยสั้น ๆ>"}')


def get_seed():
    v = os.environ.get("SEED")
    if not v:
        sys.exit("ต้องตั้ง env SEED (แทร็ก A=1405513316 · แทร็ก B=1623605759 ตาม BRIEF)")
    return int(v)


def set_seed(seed):
    random.seed(seed)
    try:
        import numpy as np
        np.random.seed(seed % (2 ** 32))
    except ImportError:
        pass
    try:
        import torch
        torch.manual_seed(seed)
        torch.cuda.manual_seed_all(seed)
    except ImportError:
        pass


# ---------------- แทร็ก A ----------------
def train_a(a, seed):
    from ultralytics import YOLO
    if a.epochs < 10:
        sys.exit("แทร็ก A ต้อง >= 10 epoch")
    out = os.path.abspath(a.out)
    os.makedirs(out, exist_ok=True)
    state = {"done": False}

    def on_model_save(trainer):
        # trainer.epoch เริ่มที่ 0 -> epoch ที่ 3 = index 2 · ไฟล์ last.pt เพิ่งถูกเขียนแล้ว
        if state["done"] or trainer.epoch + 1 != BASELINE_EPOCH:
            return
        src = trainer.last
        if not os.path.exists(src):
            raise RuntimeError(f"ไม่พบ {src} หลัง epoch {BASELINE_EPOCH}")
        shutil.copy2(src, os.path.join(out, "baseline.pt"))
        state["done"] = True
        print(f"[train] baseline.pt <- {src} (จบ epoch {BASELINE_EPOCH})", flush=True)

    model = YOLO(a.model)
    model.add_callback("on_model_save", on_model_save)
    # ห้ามใส่พารามิเตอร์จำกัดเวลาเทรน: จะทำให้ไม่หยุดตาม epochs
    model.train(data=a.data, epochs=a.epochs, imgsz=a.imgsz, batch=a.batch, seed=seed,
                deterministic=True, project=out, name="yolo", exist_ok=True, device=a.device,
                save=True, save_period=-1, patience=a.epochs)
    best = os.path.join(out, "yolo", "weights", "best.pt")
    if os.path.exists(best):
        shutil.copy2(best, os.path.join(out, "best.pt"))
    if not state["done"]:
        sys.exit("ไม่ได้ baseline.pt (เทรนจบก่อน epoch 3?)")
    print("[train] เสร็จ: best.pt + baseline.pt ที่", out)


# ---------------- แทร็ก B ----------------
def split_indices(labels):
    """แยกตาม label ตามลำดับในไฟล์ · ลำดับ 1-based: train 401-2400 · val 2401-2650"""
    per = {0: [], 1: []}
    for i, l in enumerate(labels):
        per[int(l)].append(i)
    tr, va = [], []
    for l in (0, 1):
        tr += per[l][400:2400]
        va += per[l][2400:2650]
    return tr, va


def train_b(a, seed):
    if os.environ.get("HF_HUB_OFFLINE") == "1":
        sys.exit("ห้ามตั้ง HF_HUB_OFFLINE=1 ตอนเทรน (ต้องดาวน์โหลดโมเดล/ข้อมูล)")
    import torch
    from datasets import load_dataset
    from peft import LoraConfig, get_peft_model
    from transformers import AutoModelForImageTextToText, AutoProcessor, Trainer, TrainingArguments

    out = os.path.abspath(a.out)
    os.makedirs(os.path.join(out, "train"), exist_ok=True)
    ds = load_dataset("jonathan-roberts1/Satellite-Images-of-Hurricane-Damage", split="train")
    tr_idx, va_idx = split_indices(ds["label"])
    with open(os.path.join(out, "train", "split.json"), "w") as f:
        json.dump({"seed": seed, "rule": "แยกตาม label ตามลำดับในไฟล์ (1-based): train 401-2400 · val 2401-2650",
                   "train": tr_idx, "val": va_idx}, f)
    with open(os.path.join(out, "train", "prompt.md"), "w") as f:
        f.write(PROMPT_B + "\n")
    rng = random.Random(seed)
    names = {0: "damaged", 1: "undamaged"}

    proc = AutoProcessor.from_pretrained(a.model)
    model = AutoModelForImageTextToText.from_pretrained(a.model, torch_dtype=torch.bfloat16)
    model = get_peft_model(model, LoraConfig(
        r=a.lora_r, lora_alpha=2 * a.lora_r, lora_dropout=0.05, task_type="CAUSAL_LM",
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"]))

    def make(i):
        lab = names[int(ds[i]["label"])]
        ans = json.dumps({"label": lab, "summary_th": rng.choice(SUMMARY_TH[lab])}, ensure_ascii=False)
        msgs = [{"role": "user", "content": [{"type": "image"}, {"type": "text", "text": PROMPT_B}]}]
        prompt = proc.apply_chat_template(msgs, add_generation_prompt=True, tokenize=False)
        return ds[i]["image"].convert("RGB"), prompt, ans

    class Data(torch.utils.data.Dataset):
        def __init__(self, idx): self.idx = idx
        def __len__(self): return len(self.idx)
        def __getitem__(self, k): return make(self.idx[k])

    def collate(batch):
        imgs, prompts, answers = zip(*batch)
        enc = proc(text=[p + x + "<|im_end|>" for p, x in zip(prompts, answers)], images=list(imgs),
                   return_tensors="pt", padding=True)
        labels = enc["input_ids"].clone()
        labels[enc["attention_mask"] == 0] = -100
        for r, (p, im) in enumerate(zip(prompts, imgs)):  # คำนวณเฉพาะส่วนคำตอบ
            n = proc(text=[p], images=[im], return_tensors="pt")["input_ids"].shape[1]
            labels[r, :n] = -100
        enc["labels"] = labels
        return enc

    args = TrainingArguments(
        output_dir=os.path.join(out, "lora"), num_train_epochs=a.epochs, per_device_train_batch_size=a.batch,
        gradient_accumulation_steps=a.grad_accum, learning_rate=a.lr, warmup_steps=a.warmup_steps,
        lr_scheduler_type="cosine", bf16=True, logging_steps=10, eval_strategy="epoch", save_strategy="epoch",
        seed=seed, data_seed=seed, remove_unused_columns=False, report_to=[], save_total_limit=2)
    Trainer(model=model, args=args, train_dataset=Data(tr_idx), eval_dataset=Data(va_idx),
            data_collator=collate).train()
    model.save_pretrained(os.path.join(out, "adapter"))
    shutil.make_archive(os.path.join(out, "adapter"), "gztar", os.path.join(out, "adapter"))
    print("[train] เสร็จ: adapter.tar.gz ที่", out)


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--track", choices=["A", "B"], required=True)
    p.add_argument("--out", default="results")
    p.add_argument("--model", default=None, help="A: yolo11s.pt · B: Qwen/Qwen3-VL-2B-Instruct")
    p.add_argument("--data", default="results/train/data.yaml", help="แทร็ก A: data.yaml")
    p.add_argument("--epochs", type=int, default=None, help="A: >=10 (ค่าเริ่มต้น 12) · B: 2")
    p.add_argument("--imgsz", type=int, default=640)
    p.add_argument("--batch", type=int, default=None)
    p.add_argument("--device", default="0,1")
    p.add_argument("--lr", type=float, default=2e-4)
    p.add_argument("--lora-r", type=int, default=16)
    p.add_argument("--grad-accum", type=int, default=4)
    p.add_argument("--warmup-steps", type=int, default=20)
    a = p.parse_args()
    seed = get_seed()
    set_seed(seed)
    if a.track == "A":
        a.model = a.model or "yolo11s.pt"
        a.epochs = a.epochs or 12
        a.batch = a.batch or 32
        train_a(a, seed)
    else:
        a.model = a.model or "Qwen/Qwen3-VL-2B-Instruct"
        a.epochs = a.epochs or 2
        a.batch = a.batch or 4
        train_b(a, seed)


if __name__ == "__main__":
    main()
