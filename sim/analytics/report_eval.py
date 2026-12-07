"""Experiments behind the final report: one script, the current code, matched seeds.

Every comparison runs the same scenario, network and seeds (same vehicles, same departure times),
so a difference comes from the setting being compared. Outputs go to results/report/:
raw.csv (one row per run) and summary.json (mean and standard deviation over the seeds).

    python sim/analytics/report_eval.py               # all four experiment groups
    python sim/analytics/report_eval.py --groups nav  # one group

Groups
  signals      fixed-time, threshold adaptive, queue levelling with full information and with partial
               VANET sensing (50 % connected cars); normal and congested demand; seeds 1-10
  penetration  partial VANET levelling at 10-90 % connected cars; seeds 1-5
  nav          route guidance (off, A*, ACO, GA-tuned ACO) for 30 % of connected cars; seeds 1-10
  eco          speed advice for connected cars (0, 50, 100 %) with and without an announced
               green end (8 s); seeds 1-10
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import statistics
import sys
import tempfile
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any, Dict, List

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

METRICS = [
    "avg_waiting_time", "avg_travel_time", "avg_time_loss", "stops_per_vehicle", "idle_s_per_vehicle",
    "throughput_veh_per_hr", "trips_completed", "avg_queue", "max_queue", "queue_veh_h",
    "co2_g_per_km", "fuel_l_per_100km", "co2_total_kg", "fuel_total_l", "queue_estimate_mae", "pdr",
    "nav_avg_travel_time", "nonnav_avg_travel_time", "edge_load_cv", "max_edge_load", "route_search_ms",
    "route_search_expansions", "reroute_count", "co2_g_per_km_eco", "co2_g_per_km_non",
    "stops_per_vehicle_eco", "stops_per_vehicle_non", "collisions",
]
KEYS = ["group", "scenario", "controller", "seed", "penetration", "nav", "eco_fraction", "eco_commit"]


def jobs_for(group: str) -> List[Dict[str, Any]]:
    base = {"group": group, "network": "grid2x2", "penetration": 0.5, "nav": "none", "eco_fraction": 0.0,
            "eco_commit": 0.0}
    out: List[Dict[str, Any]] = []
    if group == "signals":
        for scen in ("normal", "congested"):
            for ctrl in ("fixed", "adaptive", "level", "level_vanet"):
                for seed in range(1, 11):
                    out.append({**base, "scenario": scen, "controller": ctrl, "seed": seed})
    elif group == "penetration":
        for scen in ("normal", "congested"):
            for pen in (0.1, 0.3, 0.5, 0.7, 0.9):
                for seed in range(1, 6):
                    out.append({**base, "scenario": scen, "controller": "level_vanet", "seed": seed,
                                "penetration": pen})
    elif group == "nav":
        for nav in ("none", "astar", "aco", "aco_tuned"):
            for seed in range(1, 11):
                out.append({**base, "scenario": "congested", "controller": "level_vanet", "seed": seed,
                            "nav": nav})
    elif group == "eco":
        for frac, commit in ((0.0, 0.0), (0.5, 0.0), (1.0, 0.0), (0.5, 8.0), (1.0, 8.0)):
            for seed in range(1, 11):
                out.append({**base, "scenario": "normal", "controller": "level_vanet", "seed": seed,
                            "eco_fraction": frac, "eco_commit": commit})
    return out


def run_job(job: Dict[str, Any]) -> Dict[str, Any]:
    from sim.runner import run_simulation

    t0 = time.time()
    row: Dict[str, Any] = {k: job[k] for k in KEYS}
    with tempfile.TemporaryDirectory(prefix="rep_") as tmp:
        try:
            res = run_simulation(
                scenario=job["scenario"], controller=job["controller"], seed=int(job["seed"]),
                params={"network": job["network"]},
                run_id=f"rep_{os.getpid()}_{job['controller']}_{job['seed']}",
                max_steps=1000, metrics_csv_path=Path(tmp) / "m.csv", output_dir=Path(tmp),
                penetration=float(job["penetration"]), nav=job["nav"],
                eco_fraction=float(job["eco_fraction"]),
                eco_commit=float(job["eco_commit"]) or None, emergency_enabled=False,
            )
            row.update({k: res.get(k) for k in METRICS})
        except Exception as e:  # keep going; the row records the failure
            row["error"] = repr(e)[:300]
    row["wall_s"] = round(time.time() - t0, 1)
    return row


def summarise(rows: List[Dict[str, Any]]) -> Dict[str, Any]:
    groups: Dict[str, List[Dict[str, Any]]] = {}
    for r in rows:
        if r.get("error"):
            continue
        key = "|".join(str(r[k]) for k in KEYS if k != "seed")
        groups.setdefault(key, []).append(r)
    out: Dict[str, Any] = {}
    for key, rs in groups.items():
        entry: Dict[str, Any] = {k: rs[0][k] for k in KEYS if k != "seed"}
        entry["n"] = len(rs)
        for m in METRICS:
            vals = [float(r[m]) for r in rs if isinstance(r.get(m), (int, float))]
            if vals:
                entry[m] = {"mean": round(statistics.fmean(vals), 4),
                            "sd": round(statistics.stdev(vals), 4) if len(vals) > 1 else 0.0}
        out[key] = entry
    return out


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--groups", nargs="+", default=["signals", "penetration", "nav", "eco"])
    ap.add_argument("--workers", type=int, default=max(1, min(6, (os.cpu_count() or 2) - 1)))
    ap.add_argument("--out", default="results/report")
    args = ap.parse_args()

    out = ROOT / args.out
    out.mkdir(parents=True, exist_ok=True)
    jobs = [j for g in args.groups for j in jobs_for(g)]
    print(f"{len(jobs)} runs on {args.workers} workers", flush=True)
    rows: List[Dict[str, Any]] = []
    with ProcessPoolExecutor(max_workers=args.workers) as pool:
        for i, row in enumerate(pool.map(run_job, jobs), 1):
            rows.append(row)
            if i % 10 == 0 or row.get("error"):
                print(f"{i}/{len(jobs)} {row['group']} {row['controller']} {row.get('error', '')}", flush=True)

    raw = out / "raw.csv"
    old = []
    if raw.exists():  # keep earlier groups when only some are re-run
        with raw.open(newline="", encoding="utf-8") as f:
            old = [r for r in csv.DictReader(f) if r["group"] not in args.groups]
        for r in old:
            for k in list(r):
                try:
                    r[k] = float(r[k]) if k not in ("group", "scenario", "controller", "nav") and r[k] != "" else r[k]
                except ValueError:
                    pass
    rows = old + rows
    fields = KEYS + METRICS + ["error", "wall_s"]
    with raw.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    summary = {"meta": {"network": "grid2x2", "max_steps": 1000,
                        "generated_at": time.strftime("%Y-%m-%dT%H:%M:%S")},
               "results": summarise(rows)}
    (out / "summary.json").write_text(json.dumps(summary, indent=1), encoding="utf-8")
    errors = sum(1 for r in rows if r.get("error"))
    print(f"done: {len(rows)} rows, {errors} errors -> {raw}", flush=True)
    return 1 if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
