#!/usr/bin/env python3
"""failover.py - ยิงโหลดต่อเนื่องผ่าน NGINX แล้วหยุด upstream 1 ตัวกลางทาง
วัดว่าคำขอยังสำเร็จครบ (error 0) และ upstream ที่เหลือรับงานต่อ

  SEED=... python3 failover.py --track A --manifest manifest.json \\
      --stop-cmd 'kill $(pgrep -f "port 8201")' --users 16 --duration 90 --stop-after 30

--stop-cmd   คำสั่ง shell ที่หยุด upstream หนึ่งตัว (ถ้าไม่ใส่ ผู้ใช้ต้องดับเองระหว่างรัน)
--restart-cmd (ไม่บังคับ) เริ่ม upstream กลับหลังหยุด --down-for วินาที
ผลดิบ: failover_raw.jsonl (มี request_id) · สรุป: <out>.result.json · exit 1 ถ้ามีคำขอล้มเหลว
"""
import argparse, json, os, subprocess, sys, threading, time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "loadgen"))


def main():
    import loadgen
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--track", choices=["A", "B"], required=True)
    p.add_argument("--manifest", required=True)
    p.add_argument("--nonce")
    p.add_argument("--out", default="failover_raw.jsonl")
    p.add_argument("--host", default="127.0.0.1")
    p.add_argument("--port", type=int, default=8080)
    p.add_argument("--path", default=None)
    p.add_argument("--api-key", default=os.environ.get("AI_API_KEY", "hw-local-key"))
    p.add_argument("--model", default=os.environ.get("MODEL", "stormeye"))
    p.add_argument("--tag", default=None)
    p.add_argument("--timeout", type=float, default=60)
    p.add_argument("--users", type=int, default=16)
    p.add_argument("--duration", type=float, default=90)
    p.add_argument("--stop-after", type=float, default=30, help="วินาทีก่อนหยุด upstream")
    p.add_argument("--stop-cmd", default=None)
    p.add_argument("--restart-cmd", default=None)
    p.add_argument("--down-for", type=float, default=30)
    a = p.parse_args()
    seed = os.environ.get("SEED")
    if not seed:
        sys.exit("ต้องตั้ง env SEED")
    a.warmup, a.measure = 0, a.duration

    imgs = loadgen.Images(loadgen.load_manifest(a.manifest, a.nonce))
    tag = a.tag or loadgen.TAGS[a.track]
    t0 = time.time()
    ev = {}

    def chaos():
        time.sleep(a.stop_after)
        if a.stop_cmd:
            ev["stop_ts"] = time.time()
            ev["stop_rc"] = subprocess.call(a.stop_cmd, shell=True)
            print(f"[failover] หยุด upstream ที่ t={ev['stop_ts'] - t0:.1f}s rc={ev['stop_rc']}", flush=True)
            if a.restart_cmd:
                time.sleep(a.down_for)
                ev["restart_rc"] = subprocess.call(a.restart_cmd, shell=True)
        else:
            print("[failover] ไม่มี --stop-cmd: ดับ upstream เองตอนนี้", flush=True)

    threading.Thread(target=chaos, daemon=True).start()
    lock = threading.Lock()
    with open(a.out, "a", encoding="utf-8") as out:
        s = loadgen.run_step(a.track, a.users, imgs, a, out, lock, tag)
    rows = [json.loads(l) for l in open(a.out, encoding="utf-8") if l.strip()]
    rows = [r for r in rows if r["ts"] >= t0 - 1]
    fails = [r for r in rows if not r["ok"]]
    ups_before = sorted({r["upstream"] for r in rows if r["ok"] and r["upstream"] and r["ts"] < ev.get("stop_ts", 1e18)})
    ups_after = sorted({r["upstream"] for r in rows if r["ok"] and r["upstream"] and r["ts"] >= ev.get("stop_ts", 1e18)})
    res = {"seed": int(seed), "total": len(rows), "failed": len(fails), "success_rate": round(1 - len(fails) / max(1, len(rows)), 4),
           "upstreams_before": ups_before, "upstreams_after": ups_after, "events": ev, "slo": s,
           "pass": bool(rows) and not fails and len(ups_before) >= 2}
    json.dump(res, open(a.out + ".result.json", "w"), indent=1)
    print(json.dumps(res, ensure_ascii=False))
    sys.exit(0 if res["pass"] else 1)


if __name__ == "__main__":
    main()
