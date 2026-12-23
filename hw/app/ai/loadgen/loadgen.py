#!/usr/bin/env python3
"""loadgen.py - สคริปต์ฝั่งเครื่องเช่า (stdlib ล้วน): loadgen | eval | failover
ยิงผ่าน NGINX 127.0.0.1:8080 เท่านั้น

  python3 loadgen.py loadgen  --track A --manifest manifest.json --out loadgen_raw.jsonl
  python3 loadgen.py eval     --track B --manifest manifest.json --out predictions.jsonl
  python3 loadgen.py failover --track A --manifest manifest.json --out failover_raw.jsonl

manifest.json = {"nonce": "...", "images": [{"id": "...", "path": "..."} , ...]}
  (หรือเป็น list ของ {"id","path"} ตรง ๆ ก็ได้ · path สัมพัทธ์กับโฟลเดอร์ manifest)

ORDER = sorted(ids, key=sha256(f"{NONCE}:{id}")) ; ผู้ใช้ u ส่งครั้งที่ j ใช้ ORDER[(u+j) % len]

schema loadgen_raw.jsonl (1 บรรทัด/คำขอ):
  ts(epoch s ตอนเริ่มส่ง) request_id tag track phase(warmup|measure) users user j image_id
  http_status ok latency_ms ttft_ms speed_tps completion_tokens upstream error
"""
import argparse, base64, hashlib, http.client, json, math, os, sys, threading, time, uuid

LEVELS = {"A": [1, 2, 4, 8, 16, 32, 48, 64, 96, 128, 192, 256],
          "B": [1, 2, 4, 8, 16, 32, 64, 128, 256, 512]}
TAGS = {"A": "hw-42a-gakesk", "B": "hw-42b-pnb19o"}
PROMPT_B = ("Assess hurricane damage in this satellite image. Reply JSON only: "
            '{"label":"damaged|undamaged","summary_th":"<สรุปภาษาไทยสั้น ๆ>"}')


# ---------- manifest / order ----------
def load_manifest(path, nonce=None):
    m = json.load(open(path, encoding="utf-8"))
    imgs = m["images"] if isinstance(m, dict) else m
    base = os.path.dirname(os.path.abspath(path))
    for im in imgs:
        if not os.path.isabs(im["path"]):
            im["path"] = os.path.join(base, im["path"])
    nonce = nonce or (m.get("nonce") if isinstance(m, dict) else None)
    if not nonce:
        sys.exit("ต้องมี nonce (ใน manifest หรือ --nonce)")
    order = sorted(imgs, key=lambda i: hashlib.sha256(f"{nonce}:{i['id']}".encode()).hexdigest())
    return order


class Images:
    def __init__(self, order):
        self.order, self.cache, self.lock = order, {}, threading.Lock()

    def get(self, idx):
        im = self.order[idx % len(self.order)]
        with self.lock:
            if im["id"] not in self.cache:
                self.cache[im["id"]] = open(im["path"], "rb").read()
        return im, self.cache[im["id"]]


# ---------- request ----------
def build(track, im, data, args):
    rid = uuid.uuid4().hex
    hdr = {"Authorization": f"Bearer {args.api_key}", "X-Request-Id": rid}
    if track == "A":  # multipart: file=<ภาพเต็ม 1920x1080 ไม่ย่อ>
        b = "----hw" + rid[:16]
        name = os.path.basename(im["path"])
        body = (f"--{b}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\n"
                f"Content-Type: application/octet-stream\r\n\r\n").encode() + data + f"\r\n--{b}--\r\n".encode()
        hdr["Content-Type"] = f"multipart/form-data; boundary={b}"
        return rid, args.path or "/predict", hdr, body
    ext = os.path.splitext(im["path"])[1].lower().lstrip(".") or "png"
    mime = "jpeg" if ext in ("jpg", "jpeg") else ext
    payload = {"model": args.model, "temperature": 0, "max_tokens": 128, "stream": True,
               "stream_options": {"include_usage": True},
               "messages": [{"role": "user", "content": [
                   {"type": "image_url", "image_url": {"url": f"data:image/{mime};base64," + base64.b64encode(data).decode()}},
                   {"type": "text", "text": PROMPT_B}]}]}
    hdr["Content-Type"] = "application/json"
    return rid, args.path or "/v1/chat/completions", hdr, json.dumps(payload).encode()


def do_request(track, im, data, args):
    """คืน dict ผล 1 คำขอ (ไม่ throw)"""
    rid, path, hdr, body = build(track, im, data, args)
    r = {"request_id": rid, "image_id": im["id"], "http_status": 0, "ok": False, "ttft_ms": None,
         "speed_tps": None, "completion_tokens": None, "upstream": None, "error": None, "text": ""}
    t0 = time.perf_counter()
    conn = None
    try:
        conn = http.client.HTTPConnection(args.host, args.port, timeout=args.timeout)
        conn.request("POST", path, body=body, headers=hdr)
        resp = conn.getresponse()
        r["http_status"] = resp.status
        r["upstream"] = resp.getheader("X-Upstream")
        if resp.status != 200:
            resp.read()
            r["error"] = f"http_{resp.status}"
        elif track == "A":
            r["text"] = resp.read().decode("utf-8", "replace")
            r["ok"] = True
        else:
            tfirst = tlast = None
            usage = None
            parts = []
            while True:
                line = resp.readline()
                if not line:
                    break
                line = line.strip()
                if not line.startswith(b"data:"):
                    continue
                s = line[5:].strip()
                if s == b"[DONE]":
                    break
                try:
                    ev = json.loads(s)
                except ValueError:
                    continue
                if ev.get("usage"):
                    usage = ev["usage"]
                for ch in ev.get("choices") or []:
                    c = (ch.get("delta") or {}).get("content")
                    if c:
                        now = time.perf_counter()
                        tfirst = tfirst or now
                        tlast = now
                        parts.append(c)
            r["text"] = "".join(parts)
            if tfirst is None:
                r["error"] = "no_token"
            else:
                r["ok"] = True
                r["ttft_ms"] = round((tfirst - t0) * 1000, 1)
                n = (usage or {}).get("completion_tokens") or len(parts)
                r["completion_tokens"] = n
                if tlast > tfirst and n > 1:
                    r["speed_tps"] = round((n - 1) / (tlast - tfirst), 2)
    except Exception as e:  # timeout / connection reset
        r["error"] = type(e).__name__
    finally:
        if conn:
            conn.close()
    r["latency_ms"] = round((time.perf_counter() - t0) * 1000, 1)
    return r


# ---------- SLO ----------
def pct(vals, p):
    if not vals:
        return None
    v = sorted(vals)
    k = max(0, min(len(v) - 1, math.ceil(p / 100 * len(v)) - 1))
    return v[k]


def slo(track, rows):
    n = len(rows)
    err = sum(1 for r in rows if not r["ok"])
    s = {"n": n, "error_rate": round(err / n, 4) if n else 1.0}
    if track == "A":
        s["p95_latency_ms"] = pct([r["latency_ms"] for r in rows if r["ok"]], 95)
        passed = n > 0 and s["p95_latency_ms"] is not None and s["p95_latency_ms"] <= 1000
    else:
        s["p95_ttft_ms"] = pct([r["ttft_ms"] for r in rows if r["ok"] and r["ttft_ms"] is not None], 95)
        s["p5_speed_tps"] = pct([r["speed_tps"] for r in rows if r["ok"] and r["speed_tps"] is not None], 5)
        passed = (n > 0 and s["p95_ttft_ms"] is not None and s["p95_ttft_ms"] <= 2000
                  and s["p5_speed_tps"] is not None and s["p5_speed_tps"] >= 15.0)
    s["pass"] = bool(passed and n > 0 and err / n < 0.01)
    return s


# ---------- loadgen ----------
def run_step(track, users, imgs, args, out, lock, tag):
    t_start = time.time()
    t_meas = t_start + args.warmup
    t_end = t_meas + args.measure
    rows, rlock = [], threading.Lock()

    def worker(u):
        j = 0
        while time.time() < t_end:
            im, data = imgs.get(u + j)
            ts = time.time()
            r = do_request(track, im, data, args)
            phase = "warmup" if ts < t_meas else "measure"
            rec = {"ts": round(ts, 3), "request_id": r["request_id"], "tag": tag, "track": track,
                   "phase": phase, "users": users, "user": u, "j": j, "image_id": r["image_id"],
                   "http_status": r["http_status"], "ok": r["ok"], "latency_ms": r["latency_ms"],
                   "ttft_ms": r["ttft_ms"], "speed_tps": r["speed_tps"],
                   "completion_tokens": r["completion_tokens"], "upstream": r["upstream"], "error": r["error"]}
            with lock:
                out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                out.flush()
            if phase == "measure":
                with rlock:
                    rows.append(rec)
            j += 1

    ths = [threading.Thread(target=worker, args=(u,), daemon=True) for u in range(users)]
    for t in ths:
        t.start()
    for t in ths:
        t.join(args.measure + args.warmup + args.timeout + 5)
    return slo(track, rows)


def cmd_loadgen(args):
    track = args.track
    imgs = Images(load_manifest(args.manifest, args.nonce))
    tag = args.tag or TAGS[track]
    levels = [int(x) for x in args.levels.split(",")] if args.levels else LEVELS[track]
    lock = threading.Lock()
    fails, summary = 0, []
    with open(args.out, "a", encoding="utf-8") as out:
        for users in levels:
            s = run_step(track, users, imgs, args, out, lock, tag)
            s["users"] = users
            summary.append(s)
            print(json.dumps(s, ensure_ascii=False), flush=True)
            fails = 0 if s["pass"] else fails + 1
            if fails >= 2:  # ตก SLO 2 ขั้นติด → หยุด
                print(f"STOP: ตก SLO 2 ขั้นติดที่ users={users}", flush=True)
                break
    ok_levels = [s["users"] for s in summary if s["pass"]]
    with open(args.out + ".summary.json", "w") as f:
        json.dump({"track": track, "steps": summary, "max_users_pass": max(ok_levels) if ok_levels else 0}, f, indent=1)


# ---------- eval ----------
def cmd_eval(args):
    track = args.track
    order = load_manifest(args.manifest, args.nonce)
    imgs = Images(order)
    tag = args.tag or TAGS[track]
    lock = threading.Lock()
    idx = iter(range(len(order)))
    with open(args.out, "w", encoding="utf-8") as out:
        def worker():
            while True:
                with lock:
                    i = next(idx, None)
                if i is None:
                    return
                im, data = imgs.get(i)
                r = do_request(track, im, data, args)
                rec = {"image_id": im["id"], "request_id": r["request_id"], "tag": tag, "track": track,
                       "http_status": r["http_status"], "ok": r["ok"], "latency_ms": r["latency_ms"],
                       "upstream": r["upstream"], "error": r["error"], "raw": r["text"]}
                if im.get("label") is not None:
                    rec["truth"] = im["label"]
                with lock:
                    out.write(json.dumps(rec, ensure_ascii=False) + "\n")
                    out.flush()
        ths = [threading.Thread(target=worker) for _ in range(args.concurrency)]
        [t.start() for t in ths]
        [t.join() for t in ths]
    n = sum(1 for _ in open(args.out))
    if n != len(order):
        sys.exit(f"predictions ไม่ครบ: {n}/{len(order)}")
    print(f"predictions.jsonl ครบ {n}/{len(order)}")


# ---------- failover ----------
def cmd_failover(args):
    """ยิงต่อเนื่อง args.duration วินาที ที่ args.users ผู้ใช้ ระหว่างนั้นผู้ใช้ดับ upstream เอง (เช่น kill GPU 1)
    แล้วดูใน raw ว่า error ช่วงล่มกี่รายการ และ upstream ที่เหลือรับงานต่อ"""
    track = args.track
    imgs = Images(load_manifest(args.manifest, args.nonce))
    args.warmup, args.measure = 0, args.duration
    lock = threading.Lock()
    with open(args.out, "a", encoding="utf-8") as out:
        s = run_step(track, args.users, imgs, args, out, lock, args.tag or TAGS[track])
    print(json.dumps(s, ensure_ascii=False))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cmd", choices=["loadgen", "eval", "failover"])
    p.add_argument("--track", choices=["A", "B"], required=True)
    p.add_argument("--manifest", required=True)
    p.add_argument("--nonce")
    p.add_argument("--out", default=None)
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--path", default=None)
    p.add_argument("--api-key", default=os.environ.get("AI_API_KEY", "hw-local-key"))
    p.add_argument("--model", default=os.environ.get("MODEL", "stormeye"))
    p.add_argument("--tag", default=None)
    p.add_argument("--timeout", type=float, default=60)
    p.add_argument("--warmup", type=float, default=10)
    p.add_argument("--measure", type=float, default=60)
    p.add_argument("--levels", default=None, help="เช่น 1,2,4")
    p.add_argument("--concurrency", type=int, default=8, help="eval")
    p.add_argument("--users", type=int, default=16, help="failover")
    p.add_argument("--duration", type=float, default=120, help="failover")
    a = p.parse_args()
    a.out = a.out or {"loadgen": "loadgen_raw.jsonl", "eval": "predictions.jsonl", "failover": "failover_raw.jsonl"}[a.cmd]
    {"loadgen": cmd_loadgen, "eval": cmd_eval, "failover": cmd_failover}[a.cmd](a)


if __name__ == "__main__":
    main()
