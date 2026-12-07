"""Strategy pattern: interchangeable algorithms behind one interface.

Two strategy families exist; this module names their interfaces and lists the concrete strategies,
so the whole family is visible in one place. Import it lazily (it pulls in the simulation modules).

1. Signal control (one strategy object per junction). Interface: ``BaseController``
   (``step(t)``, current phase, SPaT, queues; the safe yellow / all-red changeover lives in the base).
   The runner steps every junction the same way whatever the method.

2. Route planning (navigation, route explorer, ambulance routing). Interface: ``RoutePlanner``
   (``plan(start, goal, speed_map, closed, vclass) -> PlanResult``).

The strategies are chosen by name through the factories (``design_patterns/factory.py`` registries).
``PreemptionController`` additionally wraps another controller (Decorator-like): it runs the inner
strategy until an ambulance approaches.
"""

from __future__ import annotations

from typing import Dict, Type


def signal_strategies() -> Dict[str, Type]:
    """Controller name -> strategy class (the Signal-control family)."""
    from sim.controllers.factory import CONTROLLERS

    return dict(CONTROLLERS.items())


def routing_strategies() -> Dict[str, object]:
    """Navigation mode -> planner builder (the Route-planning family)."""
    from sim.navigation.planners import PLANNERS

    return dict(PLANNERS.items())


def interfaces():
    """The two strategy interfaces: (BaseController, RoutePlanner)."""
    from sim.controllers.base import BaseController
    from sim.navigation.planners import RoutePlanner

    return BaseController, RoutePlanner
