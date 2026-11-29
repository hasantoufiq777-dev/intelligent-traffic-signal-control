"""Live view data for the dashboard's traffic map and "my car" panel.

- network message (once per run): junction positions and edge shapes from the SUMO net.
- vehicles message (every emitted second): one compact row per vehicle with position, heading,
  speed, flags, the next signal on its route (junction, approach, distance along the route),
  the fuel and CO2 it has used so far, and its current GLOSA advice (eco cars).

Rows are lists with a "fields" header to keep the stream small; the gateway sends only
(id, x, y, angle, flags) to every viewer and the full row to viewers following that car.
Live mode only: this costs several TraCI calls per vehicle per step.
"""

from __future__ import annotations

from collections import OrderedDict
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple, Union

from sim.car_following import LOOKAHEAD_M, follow_advice
from sim.eco_selection import compare_car
from sim.eco_speed import curves
from sim.vanet.network import resolve_lane_direction
from sim.vanet.nodes import build_edge_info, distance_along_route, is_vehicle_equipped
from sim.vehicles import CATALOG, VehicleTypeFactory, is_driven_type, type_category

VEHICLE_FIELDS = ["id", "x", "y", "angle", "speed", "flags", "tls", "approach", "dist", "co2_g", "fuel_ml",
                  "advice", "adv_speed", "green_in", "road", "to",
                  # vehicle category (sim/vehicles.py), lane index, speed limit for this vehicle here (m/s)
                  "kind", "lane", "limit",
                  # car following (sim/car_following.py): acceleration (m/s2), the vehicle ahead in the lane
                  # and the gap to it (m), the advice for following it, its target speed (m/s), time to collision (s)
                  "acc", "leader", "gap", "follow", "follow_speed", "ttc"]
FLAG_ECO, FLAG_EMERGENCY, FLAG_NAV, FLAG_ADVISED, FLAG_EQUIPPED, FLAG_DRIVER = 1, 2, 4, 8, 16, 32
LANE_CLASSES = ("passenger", "motorcycle", "bus", "truck", "emergency")  # lane permissions shown on the map
PETROL_MG_PER_ML = 745.0
DRIVER_VTYPE = "driven"  # the car a dashboard viewer drives (sim/driver.py)
MAX_FINISHED = 2000  # finished trips kept for the driver's trip comparison
STOP_SPEED, MOVING_SPEED = 0.1, 1.0  # m/s: a stop = from moving to below STOP_SPEED


def build_network_message(net_path: Union[str, Path], tls_ids: List[str], run_id: str) -> Dict[str, Any]:
    """Road geometry for the map (normal edges only)."""
    import sumolib

    net = sumolib.net.readNet(str(net_path))
    tls = set(tls_ids)
    junctions = [
        {"id": n.getID(), "x": round(n.getCoord()[0], 1), "y": round(n.getCoord()[1], 1), "tls": n.getID() in tls,
         # the junction's area as SUMO computed it (drawn as is on non-grid maps and in the 3D view)
         "shape": [[round(p[0], 1), round(p[1], 1)] for p in (n.getShape() or [])]}
        for n in net.getNodes()
    ]
    edges = []
    for e in net.getEdges():
        if e.getID().startswith(":"):
            continue
        lane_info = []
        for ln in e.getLanes():
            allowed = [vc for vc in LANE_CLASSES if ln.allows(vc)]
            lane_info.append({
                "w": round(ln.getWidth(), 2),
                # vehicle classes allowed on this lane; null = every class (no restriction)
                "allow": None if len(allowed) == len(LANE_CLASSES) else allowed,
                "shape": [[round(p[0], 1), round(p[1], 1)] for p in ln.getShape()],
            })
        edges.append({
            "id": e.getID(),
            "from": e.getFromNode().getID(),
            "to": e.getToNode().getID(),
            "lanes": e.getLaneNumber(),
            "speed": round(e.getSpeed(), 2),  # speed limit (m/s), for the congestion colouring
            "length": round(e.getLength(), 1),
            "shape": [[round(p[0], 1), round(p[1], 1)] for p in e.getShape()],
            "type": e.getType() or "grid",  # road type: grid, arterial, bus_arterial, residential
            "lane_info": lane_info,
        })
    (xmin, ymin), (xmax, ymax) = net.getBBoxXY()
    return {"type": "network", "run_id": run_id, "junctions": junctions, "edges": edges,
            "bounds": [round(xmin, 1), round(ymin, 1), round(xmax, 1), round(ymax, 1)],
            # what each vehicle category is (size, speeds, class), so map and driver view match SUMO
            "vehicle_types": VehicleTypeFactory().summary(CATALOG.keys())}


class LiveVehicleTracker:
    """Accumulates per-vehicle fuel/CO2, distance and stops each step and builds the vehicles message.

    Trips of vehicles that left the network are kept in `finished` (for the driver's trip report).
    """

    def __init__(self, sumo_api: Any, tls_ids: List[str], penetration: float, seed: int,
                 eco_mgr: Optional[Any] = None, navigator: Optional[Any] = None) -> None:
        self.api = sumo_api
        self.tls_ids = list(tls_ids)
        self.tls_set: Set[str] = set(tls_ids)
        self.penetration = float(penetration)
        self.seed = int(seed)
        self.eco_mgr = eco_mgr
        self.navigator = navigator
        self.edge_info = build_edge_info(sumo_api)
        self.vtype: Dict[str, str] = {}
        self.co2_mg: Dict[str, float] = {}
        self.fuel_mg: Dict[str, float] = {}
        self.odo_m: Dict[str, float] = {}
        self.stops: Dict[str, int] = {}
        self.moving: Dict[str, bool] = {}
        self.moving_s: Dict[str, float] = {}  # seconds above MOVING_SPEED (average speed for the eco score)
        self.idle_s: Dict[str, float] = {}  # seconds stopped
        self._eco_done: List[Dict[str, Any]] = []  # finished cars not yet sent in an eco_cars message
        self.depart_t: Dict[str, float] = {}
        self.od: Dict[str, Tuple[str, str]] = {}  # origin and destination edge
        self.finished: "OrderedDict[str, Dict[str, Any]]" = OrderedDict()
        self._dir_cache: Dict[Tuple[str, str], str] = {}
        self._lane_limit: Dict[str, float] = {}

    def _type(self, vid: str) -> str:
        if vid not in self.vtype:
            try:
                self.vtype[vid] = str(self.api.vehicle.getTypeID(vid))
            except Exception:
                self.vtype[vid] = "car"
        return self.vtype[vid]

    def _direction(self, edge: str, tls_id: str) -> str:
        key = (edge, tls_id)
        if key not in self._dir_cache:
            self._dir_cache[key] = resolve_lane_direction(f"{edge}_0", tls_id, self.api)
        return self._dir_cache[key]

    def trip(self, vid: str) -> Optional[Dict[str, Any]]:
        """Distance (m), CO2 (g), fuel (ml) and stops so far, or of the finished trip."""
        if vid in self.co2_mg:
            return {"dist_m": self.odo_m.get(vid, 0.0), "co2_g": self.co2_mg[vid] / 1000.0,
                    "fuel_ml": self.fuel_mg.get(vid, 0.0) / PETROL_MG_PER_ML, "stops": self.stops.get(vid, 0)}
        return self.finished.get(vid)

    def eco_score(self, vid: str, category: str) -> Optional[Dict[str, Any]]:
        """Measured fuel of a car against its HBEFA4 reference (live or finished), or None."""
        if vid in self.co2_mg:
            acc = {"dist_m": self.odo_m.get(vid, 0.0), "moving_s": self.moving_s.get(vid, 0.0),
                   "fuel_mg": self.fuel_mg.get(vid, 0.0), "co2_mg": self.co2_mg[vid]}
        else:
            acc = self.finished.get(vid)
        return compare_car(category, acc) if acc else None

    def step(self, vehicle_ids: List[str], t: Optional[float] = None) -> None:
        """Integrate emissions, distance and stops over the last 1 s step; close departed trips."""
        alive = set(vehicle_ids)
        for vid in list(self.co2_mg):
            if vid not in alive:
                if t is not None and vid in self.depart_t:
                    origin, dest = self.od.get(vid, ("", ""))
                    self._eco_done.append(self._eco_row(vid, float(t) - self.depart_t[vid], True))
                    self.finished[vid] = {
                        "vtype": self.vtype.get(vid, "car"), "origin": origin, "destination": dest,
                        "travel_s": float(t) - self.depart_t[vid], "dist_m": self.odo_m.get(vid, 0.0),
                        "co2_g": self.co2_mg[vid] / 1000.0, "fuel_ml": self.fuel_mg.get(vid, 0.0) / PETROL_MG_PER_ML,
                        "stops": self.stops.get(vid, 0),
                        # For the eco score of a finished trip (driver reports)
                        "moving_s": self.moving_s.get(vid, 0.0), "fuel_mg": self.fuel_mg.get(vid, 0.0),
                        "co2_mg": self.co2_mg[vid],
                    }
                    while len(self.finished) > MAX_FINISHED:
                        self.finished.popitem(last=False)
                for d in (self.co2_mg, self.fuel_mg, self.odo_m, self.stops, self.moving, self.moving_s, self.idle_s,
                          self.depart_t, self.od):
                    d.pop(vid, None)
        for vid in vehicle_ids:
            if vid.startswith("incblk_"):
                continue
            try:
                self.co2_mg[vid] = self.co2_mg.get(vid, 0.0) + float(self.api.vehicle.getCO2Emission(vid))
                self.fuel_mg[vid] = self.fuel_mg.get(vid, 0.0) + float(self.api.vehicle.getFuelConsumption(vid))
                if t is None:
                    continue
                self.odo_m[vid] = float(self.api.vehicle.getDistance(vid))
                speed = float(self.api.vehicle.getSpeed(vid))
            except Exception:
                continue
            if vid not in self.depart_t:
                self.depart_t[vid] = float(t)
                try:
                    route = self.api.vehicle.getRoute(vid)
                    self.od[vid] = (str(route[0]), str(route[-1])) if route else ("", "")
                except Exception:
                    self.od[vid] = ("", "")
                self._type(vid)
            if speed >= MOVING_SPEED:
                self.moving_s[vid] = self.moving_s.get(vid, 0.0) + 1.0
            elif speed < STOP_SPEED:
                self.idle_s[vid] = self.idle_s.get(vid, 0.0) + 1.0
            if speed >= MOVING_SPEED:
                self.moving[vid] = True
            elif speed < STOP_SPEED and self.moving.get(vid):
                self.moving[vid] = False
                self.stops[vid] = self.stops.get(vid, 0) + 1

    # One car's row in the per-car Eco % table: measured values against its HBEFA4 reference.
    def _eco_row(self, vid: str, travel_s: float, finished: bool) -> Dict[str, Any]:
        """One car's measured fuel and CO2 against its HBEFA4 reference (sim/eco_selection.py)."""
        vtype = self._type(vid)
        kind = type_category(vtype)
        row: Dict[str, Any] = {
            "id": vid, "kind": kind, "finished": finished, "travel_s": int(travel_s),
            "connected": is_vehicle_equipped(vid, vtype=vtype, penetration=self.penetration, seed=self.seed),
            "eco_car": bool(self.eco_mgr is not None and vid in self.eco_mgr.ever_eco),
            "emission_class": (curves().get(kind) or curves()["car"])["emission_class"],
            "dist_m": round(self.odo_m.get(vid, 0.0), 0), "stops": self.stops.get(vid, 0),
            "idle_s": int(self.idle_s.get(vid, 0.0)),
            "eco_reason": self._eco_reason(vid, vtype),
        }
        cmp = compare_car(kind, {"dist_m": self.odo_m.get(vid, 0.0), "moving_s": self.moving_s.get(vid, 0.0),
                                 "fuel_mg": self.fuel_mg.get(vid, 0.0), "co2_mg": self.co2_mg.get(vid, 0.0),
                                 "stops": self.stops.get(vid, 0), "idle_s": self.idle_s.get(vid, 0.0)})
        if cmp is not None:
            row.update({k: cmp[k] for k in ("avg_kmh", "best_kmh", "fuel_l_100km", "model_fuel_l_100km", "co2_g_km",
                                            "model_co2_g_km", "excess_pct", "eco_pct", "rating")})
        return row

    # Why this car is an eco car, for its detail card; None for a regular car.
    def _eco_reason(self, vid: str, vtype: str) -> Optional[str]:
        mgr = self.eco_mgr
        if mgr is None or vid not in mgr.ever_eco:
            return None
        if vtype == "eco_car":
            return "eco car type (always follows signal advice)"
        selector = getattr(mgr, "selector", None)
        return (selector.reasons.get(vid) if selector is not None else None) or "chosen at random (eco fraction)"

    # Message for the Eco driving page: all cars on the road and the cars that just finished.
    def build_eco_cars(self, vehicle_ids: List[str], run_id: str, t: float) -> Dict[str, Any]:
        """Every car on the road, plus the cars that finished since the last message."""
        rows = [self._eco_row(v, float(t) - self.depart_t[v], False) for v in vehicle_ids
                if not v.startswith("incblk_") and v in self.depart_t]
        rows += self._eco_done
        self._eco_done = []
        return {"type": "eco_cars", "run_id": run_id, "t": int(t), "rows": rows}

    def build(self, vehicle_ids: List[str], run_id: str, t: float) -> Dict[str, Any]:
        rows: List[List[Any]] = []
        api = self.api
        for vid in vehicle_ids:
            if vid.startswith("incblk_"):
                continue
            try:
                x, y = api.vehicle.getPosition(vid)
                angle = float(api.vehicle.getAngle(vid))
                speed = float(api.vehicle.getSpeed(vid))
                route = list(api.vehicle.getRoute(vid))
                idx = int(api.vehicle.getRouteIndex(vid))
                road = str(api.vehicle.getRoadID(vid))
                lane_pos = float(api.vehicle.getLanePosition(vid))
                lane_idx = int(api.vehicle.getLaneIndex(vid))
                lane_id = str(api.vehicle.getLaneID(vid))
                if lane_id not in self._lane_limit:
                    self._lane_limit[lane_id] = float(api.lane.getMaxSpeed(lane_id))
                limit = self._lane_limit[lane_id]  # posted speed limit of the lane
            except Exception:
                continue
            try:
                acc = float(api.vehicle.getAcceleration(vid))
                lead = api.vehicle.getLeader(vid, LOOKAHEAD_M)
                near = bool(lead and lead[0]) and float(lead[1]) <= LOOKAHEAD_M  # SUMO may return one further away
                leader, gap = (str(lead[0]), max(0.0, float(lead[1]))) if near else (None, None)
            except Exception:
                acc, leader, gap = 0.0, None, None
            vtype = self._type(vid)
            flags = 0
            if vtype == "emergency":
                flags |= FLAG_EMERGENCY
            if is_driven_type(vtype):
                flags |= FLAG_DRIVER
            if is_vehicle_equipped(vid, vtype=vtype, penetration=self.penetration, seed=self.seed):
                flags |= FLAG_EQUIPPED
            if self.navigator is not None and self.navigator.is_nav_vehicle.get(vid):
                flags |= FLAG_NAV
            advice: Dict[str, Any] = {}
            if self.eco_mgr is not None and self.eco_mgr.is_eco(vid):
                flags |= FLAG_ECO
                advice = self.eco_mgr.advice.get(vid, {}) or {}
                if vid in self.eco_mgr.controlled:
                    flags |= FLAG_ADVISED

            tls = approach = None
            dist = None
            for tid in self.tls_ids:
                along = distance_along_route(tid, route, idx, road, lane_pos, self.edge_info, self.tls_set)
                if along is not None and along[2] == 0:
                    tls, dist, approach = tid, round(along[0], 1), self._direction(along[1], tid)
                    break

            rows.append([
                vid, round(x, 1), round(y, 1), int(round(angle)), round(speed, 1), flags, tls, approach, dist,
                round(self.co2_mg.get(vid, 0.0) / 1000.0, 1),
                round(self.fuel_mg.get(vid, 0.0) / PETROL_MG_PER_ML, 1),
                advice.get("advice"), advice.get("speed"), advice.get("green_in"),
                road, route[-1] if route else None,
                type_category(vtype), lane_idx, round(limit, 2),
                round(acc, 2), leader, None if gap is None else round(gap, 1),
            ])
        add_follow_advice(rows)
        return {"type": "vehicles", "run_id": run_id, "t": int(t), "fields": VEHICLE_FIELDS, "rows": rows}


def add_follow_advice(rows: List[List[Any]]) -> None:
    """Append (follow, follow_speed, ttc) to each row (fields as VEHICLE_FIELDS up to "gap").

    The leader's speed and acceleration come from its own row. Both vehicles equipped = cooperative
    (the leader's acceleration arrives by V2V beacon); otherwise the follower only measures its speed.
    """
    ix = {k: VEHICLE_FIELDS.index(k) for k in ("id", "speed", "flags", "limit", "acc", "leader", "gap")}
    by_id = {r[ix["id"]]: r for r in rows}
    for r in rows:
        lid = r[ix["leader"]]
        if not lid or r[ix["gap"]] is None or (lid not in by_id and not str(lid).startswith("incblk_")):
            r.extend([None, None, None])
            continue
        lead = by_id.get(lid)
        if lead is None:  # the stopped vehicle of an incident (not shown on the map)
            l_speed, l_acc, coop = 0.0, 0.0, False
        else:
            l_speed, l_acc = lead[ix["speed"]], lead[ix["acc"]]
            coop = bool(r[ix["flags"]] & FLAG_EQUIPPED and lead[ix["flags"]] & FLAG_EQUIPPED)
        adv = follow_advice(r[ix["speed"]], r[ix["limit"]], l_speed, l_acc, r[ix["gap"]], cooperative=coop)
        r.extend([adv["state"], adv["speed"], adv["ttc"]])
