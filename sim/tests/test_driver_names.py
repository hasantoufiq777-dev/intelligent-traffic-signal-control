"""The driven car is named after its owner's account (user1), numbered when that id is taken."""

from __future__ import annotations

from types import SimpleNamespace

from sim.driver import DriverManager


def _manager(vehicles, routes=()):
    """A DriverManager without SUMO: only the id lists that the naming looks at."""
    m = DriverManager.__new__(DriverManager)
    m._n = 3
    m.api = SimpleNamespace(vehicle=SimpleNamespace(getIDList=lambda: list(vehicles)),
                            route=SimpleNamespace(getIDList=lambda: list(routes)))
    return m


def test_uses_the_owner_name():
    assert _manager(["f_0.1", "f_0.2"])._vehicle_id("user1") == "user1"


def test_numbers_a_name_already_used_in_the_run():
    assert _manager(["user1"])._vehicle_id("user1") == "user1-2"
    # the car arrived and left SUMO, but its route id stays taken
    assert _manager([], ["user1_route", "user1-2_route"])._vehicle_id("user1") == "user1-3"


def test_unsafe_or_missing_names():
    assert _manager([])._vehicle_id("user 1;<x>") == "user1x"
    assert _manager([])._vehicle_id(None) == "drv3"
    assert _manager([])._vehicle_id("!!!") == "drv3"
