"""Design patterns used by the VANET traffic signal system (Python side).

This package holds the reusable implementation of each pattern. The concrete participants (the signal
controllers, route planners, state providers, ...) live in their domain modules under ``sim/`` and are
wired through these classes. See ``design_patterns/README.md`` for the full catalogue.

    factory.py        Registry: name -> implementation, used by the controller and planner factories
    strategy.py       The strategy interfaces (signal control, route planning) and their families
    adapter.py        The StateProvider target interface and its two adapters (SUMO, VANET)
    state.py          StateMachine: named states with an explicit table of allowed transitions
    observer.py       EventBus: publish / subscribe, plus the pull-based EventQueue the runner drains
    singleton.py      lazy_singleton: one lazily built, thread-safe instance per process
"""

from design_patterns.factory import Registry
from design_patterns.observer import EventBus, EventQueue
from design_patterns.singleton import lazy_singleton
from design_patterns.state import InvalidTransition, StateMachine

__all__ = ["Registry", "EventBus", "EventQueue", "lazy_singleton", "StateMachine", "InvalidTransition"]
