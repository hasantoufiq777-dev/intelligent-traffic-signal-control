"""User incident reports approved by the operator: blockage in SUMO, known to the TMC at once."""

from __future__ import annotations

from sim.scenarios.incident import IncidentManager
from sim.vanet.nodes import TMC


class Edge:
    def getIDList(self):
        return ["A0J0", "J0J1", ":J0_1"]

    def getLaneNumber(self, e):
        return 2

    def getToJunction(self, e):
        return "J0"


class Lane:
    def getLength(self, lane):
        return 200.0


class Vehicle:
    def __init__(self):
        self.added, self.removed = [], []

    def getIDList(self):
        return list(self.added)

    def add(self, vid, route, **kw):
        self.added.append(vid)

    def remove(self, vid):
        self.removed.append(vid)

    def getLanePosition(self, vid):
        return 100.0

    def setStop(self, *a, **kw):
        pass


class Api:
    def __init__(self):
        self.edge, self.lane, self.vehicle = Edge(), Lane(), Vehicle()
        self.route = type("R", (), {"add": staticmethod(lambda *a: None)})()
        self.vehicletype = type("T", (), {"copy": staticmethod(lambda *a: None)})()


def make():
    api = Api()
    return api, IncidentManager(api, {})


def test_a_blocked_road_report_blocks_every_lane_and_is_known_at_once():
    api, m = make()
    assert m.add_reported("7", "J0J1", "closure", 120, 50.0) is None
    assert len(api.vehicle.added) == 2  # one blocker per lane
    assert m.reported() == {"J0J1": "edge_blocked"} == m.get_true_incidents()
    assert m.pop_events()[0]["detail"].startswith("Reported incident #7 on J0J1")


def test_a_broken_down_vehicle_blocks_one_lane():
    api, m = make()
    assert m.add_reported("8", "A0J0", "stop", 60, 0.0) is None
    assert len(api.vehicle.added) == 1 and m.reported() == {"A0J0": "lane_blocked"}


def test_bad_reports_are_refused():
    _, m = make()
    assert "unknown road" in m.add_reported("1", "nowhere", "closure", 60, 0)
    assert "unknown road" in m.add_reported("1", ":J0_1", "closure", 60, 0)  # inside a junction
    assert "unknown incident type" in m.add_reported("1", "J0J1", "fire", 60, 0)
    assert m.add_reported("1", "J0J1", "closure", 60, 0) is None
    assert "already" in m.add_reported("2", "J0J1", "stop", 60, 0)


def test_the_operator_can_clear_it_and_it_ends_by_itself():
    api, m = make()
    m.add_reported("3", "J0J1", "closure", 100, 0)
    assert m.clear_reported("3", 10) and m.reported() == {} and len(api.vehicle.removed) == 2
    assert not m.clear_reported("3", 11)
    m.add_reported("4", "A0J0", "stop", 30, 20)
    m.step(51.0)
    assert m.reported() == {}
    assert any("#4" in e["detail"] and "cleared" in e["detail"] for e in m.pop_events())


def test_reports_do_not_change_the_scenario_metrics():
    _, m = make()
    m.add_reported("5", "J0J1", "closure", 60, 0)
    assert m.get_metrics() == {}


def test_tmc_operator_reports_come_and_go_without_touching_rsu_flags():
    tmc = TMC()
    tmc.incident_reports = {"A0J0": {"J0": "lane_blocked"}}
    tmc.set_operator_reports({"J0J1": "edge_blocked", "A0J0": "edge_blocked"})
    assert tmc.get_incidents() == {"A0J0": "edge_blocked", "J0J1": "edge_blocked"}
    tmc.set_operator_reports({})
    assert tmc.get_incidents() == {"A0J0": "lane_blocked"}
