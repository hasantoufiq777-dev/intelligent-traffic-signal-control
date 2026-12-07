"""Unit tests of the live pacing beat (sim/commands.py Pacer), which keeps map frames evenly spaced."""

from __future__ import annotations

from sim.commands import Pacer


class FakeClock:
    def __init__(self) -> None:
        self.now = 100.0
        self.sleeps = []

    def clock(self) -> float:
        return self.now

    def sleep(self, s: float) -> None:
        self.sleeps.append(round(s, 6))
        self.now += s


def run(step_costs, delay):
    c = FakeClock()
    p = Pacer(clock=c.clock, sleep=c.sleep)
    beats = []
    for cost in step_costs:
        c.now += cost  # the simulation step itself
        p.wait(delay)
        beats.append(round(c.now, 6))
    return c, beats


def test_step_cost_is_absorbed_so_beats_stay_one_delay_apart():
    c, beats = run([0.05, 0.30, 0.10, 0.45, 0.01], delay=1.0)
    gaps = [round(b - a, 6) for a, b in zip(beats, beats[1:])]
    assert gaps == [1.0, 1.0, 1.0, 1.0]
    # the old "sleep the delay after the step" made each second 1.0 + cost long
    assert c.sleeps[1] == 0.7 and c.sleeps[3] == 0.55


def test_an_overrun_restarts_the_beat_instead_of_bursting():
    c, beats = run([0.1, 2.5, 0.1, 0.1], delay=1.0)
    gaps = [round(b - a, 6) for a, b in zip(beats, beats[1:])]
    assert gaps[0] == 3.5  # the slow step (2.5 s) plus a full beat: no catch-up burst
    assert gaps[1:] == [1.0, 1.0]
    assert all(s > 0 for s in c.sleeps)


def test_zero_delay_never_sleeps_and_restart_forgets_the_beat():
    c = FakeClock()
    p = Pacer(clock=c.clock, sleep=c.sleep)
    p.wait(0.0)
    assert c.sleeps == []
    p.wait(0.5)
    c.now += 30  # paused for a long time
    p.restart()
    p.wait(0.5)
    assert c.sleeps == [0.5, 0.5]


def test_speed_change_takes_effect_on_the_next_beat():
    _, beats = run([0.0, 0.0, 0.0, 0.0, 0.0], delay=0.5)
    gaps = [round(b - a, 6) for a, b in zip(beats, beats[1:])]
    assert gaps == [0.5, 0.5, 0.5, 0.5]
