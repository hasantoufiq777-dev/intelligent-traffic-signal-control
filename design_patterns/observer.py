"""Observer pattern: publish / subscribe between components that must not know each other.

Two flavours are used in the project:

* ``EventBus`` (push): subscribers are called when a topic is published. The gateway uses the
  JavaScript twin (``design_patterns/js/eventBus.js``): the live channel publishes the run lifecycle,
  frames and results, and the Socket.io broadcaster and the Prometheus metrics collector subscribe.

* ``EventQueue`` (pull): components (controllers, VANET, navigation, ambulance dispatcher, driver)
  queue their events and the runner drains them once per simulated second with ``pop_events()``.
  Pull is kept on the simulation side because the order of events within one simulated second must be
  deterministic for the regression baseline.
"""

from __future__ import annotations

from collections import defaultdict
from typing import Any, Callable, DefaultDict, Dict, List

Handler = Callable[..., None]


class EventBus:
    def __init__(self) -> None:
        self._subs: DefaultDict[str, List[Handler]] = defaultdict(list)

    def subscribe(self, topic: str, handler: Handler) -> Callable[[], None]:
        """Call ``handler(*args)`` on every ``publish(topic, *args)``; returns the unsubscribe function."""
        self._subs[topic].append(handler)

        def unsubscribe() -> None:
            if handler in self._subs.get(topic, []):
                self._subs[topic].remove(handler)

        return unsubscribe

    def publish(self, topic: str, *args: Any) -> int:
        """Notify every subscriber of ``topic`` (and of ``"*"``, with the topic first); returns how many.

        A failing subscriber does not stop the others: observers are independent by design.
        """
        handlers = list(self._subs.get(topic, [])) + [lambda *a, _h=h: _h(topic, *a) for h in self._subs.get("*", [])]
        errors: List[BaseException] = []
        for h in handlers:
            try:
                h(*args)
            except Exception as e:  # noqa: BLE001 - reported after every observer ran
                errors.append(e)
        if errors:
            raise errors[0]
        return len(handlers)

    def count(self, topic: str) -> int:
        return len(self._subs.get(topic, []))


class EventQueue:
    """Pull-based event source: ``emit`` now, ``pop_events`` later in a deterministic order."""

    def __init__(self) -> None:
        self._events: List[Dict[str, Any]] = []

    def emit(self, event: Dict[str, Any]) -> None:
        self._events.append(event)

    def pop_events(self) -> List[Dict[str, Any]]:
        out, self._events = self._events, []
        return out
