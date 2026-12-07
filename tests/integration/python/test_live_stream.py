"""Integration: the simulation processes as the gateway runs them (``--live`` JSON lines on stdout).

Checks the protocol order (status, network, then state + vehicles every simulated second, result at the
end) and the wall-clock beat that keeps the dashboard's cars moving evenly: frames must arrive one
``--step-delay`` apart whatever each step costs (sim/commands.py Pacer).
"""

from __future__ import annotations

import json
import os
import shutil
import statistics
import subprocess
import sys
import time
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]


def _sumo_available() -> bool:
    home = os.environ.get("SUMO_HOME")
    if home and (Path(home) / "bin").exists():
        return True
    return shutil.which("sumo") is not None


def stream(args, timeout=180):
    """Run a simulation and return [(arrival_s, message)] for every JSON line."""
    proc = subprocess.Popen([sys.executable, *args], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                            stdin=subprocess.DEVNULL, text=True, bufsize=1)
    out = []
    t0 = time.monotonic()
    try:
        for line in proc.stdout:  # type: ignore[union-attr]
            line = line.strip()
            if not line.startswith("{"):
                continue
            out.append((time.monotonic() - t0, json.loads(line)))
            if time.monotonic() - t0 > timeout:
                break
    finally:
        proc.kill()
        proc.wait(10)
    return out


def check_protocol(msgs, run_id):
    types = [m["type"] for _, m in msgs]
    assert types[0] == "status" and msgs[0][1]["status"] == "started"
    assert "network" in types and types.index("network") < types.index("vehicles")
    assert types[-1] == "result" or "result" in types
    vehicles = [m for _, m in msgs if m["type"] == "vehicles"]
    states = [m for _, m in msgs if m["type"] == "state"]
    assert all(m["run_id"] == run_id for m in vehicles + states)
    ts = [m["t"] for m in vehicles]
    assert ts == sorted(ts) and len(set(ts)) == len(ts), "one map frame per simulated second, in order"
    assert all(b - a == 1 for a, b in zip(ts, ts[1:]))
    fields = vehicles[0]["fields"]
    assert fields[:4] == ["id", "x", "y", "angle"]
    return vehicles


def beat(msgs):
    arrivals = [at for at, m in msgs if m["type"] == "vehicles"]
    gaps = [b - a for a, b in zip(arrivals, arrivals[1:])][2:]  # skip start-up
    return statistics.mean(gaps), statistics.pstdev(gaps), gaps


def test_mock_simulation_streams_the_protocol_on_an_even_beat():
    msgs = stream(["sim/mock_sim.py", "--live", "--scenario", "normal", "--controller", "fixed", "--network", "grid2x2",
                   "--max-steps", "16", "--step-delay", "0.15", "--run-id", "int-mock"])
    check_protocol(msgs, "int-mock")
    mean, sd, gaps = beat(msgs)
    assert mean == pytest.approx(0.15, abs=0.03)
    assert sd < 0.04, f"uneven frames: {gaps}"


@pytest.mark.skipif(not _sumo_available(), reason="SUMO is not installed (SUMO_HOME)")
def test_real_simulation_streams_the_protocol_on_an_even_beat():
    msgs = stream(["sim/main.py", "--live", "--scenario", "normal", "--controller", "level_vanet", "--network", "grid2x2",
                   "--max-steps", "25", "--step-delay", "0.25", "--seed", "3", "--run-id", "int-sumo"])
    vehicles = check_protocol(msgs, "int-sumo")
    mean, sd, gaps = beat(msgs)
    # Each SUMO step costs real time; the pacer absorbs it, so frames stay one step-delay apart
    assert mean == pytest.approx(0.25, abs=0.04), gaps
    assert sd < 0.06, f"uneven frames: {gaps}"
    # Cars really move: some vehicle covers ground between consecutive frames
    first = {r[0]: r for r in vehicles[5]["rows"]}
    later = {r[0]: r for r in vehicles[6]["rows"]}
    moved = [abs(later[i][1] - first[i][1]) + abs(later[i][2] - first[i][2]) for i in first if i in later]
    assert moved and max(moved) > 1.0
    result = [m for _, m in msgs if m["type"] == "result"]
    assert result and result[0]["metrics"].get("collisions", 0) == 0
